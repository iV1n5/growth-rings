"""
Inputs for the Wealth Projection page.

The projection itself (compounding, contributions, the Monte Carlo band) runs
in the browser so every assumption can be edited live. This view only
supplies the facts it starts from, one entry per asset class:

  current_value        what the class is worth today, in EUR, before tax on
                       unrealized gains. Market classes: held quantity ×
                       current price. Savings: principal + net interest accrued
                       so far. Bonds: net cost base + the share of the net
                       buy-and-hold profit (bond_math) accrued so far.
  cost_basis           money still invested in the class (market classes:
                       bought − sold of the positions still held, as in
                       PortfolioView). Tax on gains is computed against it.
  historical_return    market classes: money-weighted annual return (XIRR) of
                       every real movement of the class, valued at today's
                       prices, dividends net of tax. Savings/bonds: their
                       contractual net yield, weighted by amount.
  volatility           annualized standard deviation of the class's daily
                       returns, with the current holdings weighted by value
                       (market classes, from StockPriceHistory; local-currency
                       prices, FX moves not included).
  saving_plan_monthly  sum of the StockTemplate amounts of the class.

plus the monthly net flows per class and the correlation of daily returns
between market classes. Flows are what went in and came out of each class:
buys − sells, savings opened (+amount) and matured (−amount − net interest),
bonds bought (+cash paid) and redeemed (−redemption value). Matured savings
moved into ETFs therefore net out instead of counting as new money.

Virtual movements, savings and bond purchases are always excluded: the
projection starts from what is real, and what-ifs are made by editing the
assumptions on the page.
"""

import math
from datetime import date

from dateutil.relativedelta import relativedelta
from django.db.models import Sum
from rest_framework.response import Response
from rest_framework.views import APIView

from ..bond_math import project_bond_purchase
from ..models import (
    BondPurchase,
    Movement,
    SavingsAccount,
    Stock,
    StockPriceHistory,
    StockTemplate,
)
from .common import (
    StockHistoryView,
    _filter_by_users,
    _parse_platform_ids,
    _parse_user_ids,
)

MARKET_TYPES = ["ETF", "STOCK", "CRYPTO", "ETC"]
CLASS_ORDER = MARKET_TYPES + ["BOND", "SAVINGS"]

# Below these many daily observations volatility / correlation are not
# reported (the page falls back to its long-term reference values).
MIN_RETURN_OBSERVATIONS = 60


def _xirr(flows):
    """Annual money-weighted return of dated cash flows, as a fraction
    (0.08 = 8 %). `flows` is a list of (date, amount): money put in is
    negative, money taken out (and the final value) positive. Returns None
    when the flows don't change sign or no rate in (−99 %, +1000 %) solves
    them. Bisection: slower than Newton but cannot diverge."""
    flows = [(d, float(a)) for d, a in flows if a]
    if not any(a < 0 for _, a in flows) or not any(a > 0 for _, a in flows):
        return None
    t0 = min(d for d, _ in flows)
    points = [((d - t0).days / 365.25, a) for d, a in flows]

    def npv(rate):
        return sum(a / (1 + rate) ** t for t, a in points)

    lo, hi = -0.99, 10.0
    f_lo, f_hi = npv(lo), npv(hi)
    if f_lo * f_hi > 0:
        return None
    mid = (lo + hi) / 2
    for _ in range(200):
        mid = (lo + hi) / 2
        f_mid = npv(mid)
        if abs(f_mid) < 1e-7 or hi - lo < 1e-10:
            break
        if f_lo * f_mid < 0:
            hi = mid
        else:
            lo, f_lo = mid, f_mid
    return mid


def _class_daily_returns(held_values):
    """Daily returns per class of the positions held today.

    `held_values` is {class: {stock_id: value_eur}}. Each class's return on a
    day is the value-weighted average of its stocks' returns, over the stocks
    that already have a price by then. Prices are forward-filled across the
    shared calendar (a stock closed on a day counts as a 0 % move).
    Returns {class: {date: return}}."""
    stock_ids = [sid for by_stock in held_values.values() for sid in by_stock]
    prices = {}
    for sid, d, close in (
        StockPriceHistory.objects.filter(stock_id__in=stock_ids)
        .order_by("date")
        .values_list("stock_id", "date", "close_price")
    ):
        prices.setdefault(sid, {})[d] = float(close)
    calendar = sorted({d for series in prices.values() for d in series})

    stock_returns = {}
    for sid, series in prices.items():
        returns = {}
        last = None
        for d in calendar:
            price = series.get(d)
            if price is None:
                if last is not None:
                    returns[d] = 0.0
                continue
            if last:
                returns[d] = price / last - 1
            last = price
        stock_returns[sid] = returns

    result = {}
    for cls, by_stock in held_values.items():
        class_returns = {}
        for d in calendar:
            weighted = weight = 0.0
            for sid, value in by_stock.items():
                r = stock_returns.get(sid, {}).get(d)
                if r is not None and value > 0:
                    weighted += value * r
                    weight += value
            if weight > 0:
                class_returns[d] = weighted / weight
        result[cls] = class_returns
    return result


def _annualized_volatility(returns_by_date):
    """Annualized std. dev. (%) of a {date: return} series, or None if it is
    too short. Observations per year are measured, not assumed to be 252,
    since the calendar is the union of several exchanges'."""
    if len(returns_by_date) < MIN_RETURN_OBSERVATIONS:
        return None
    dates = sorted(returns_by_date)
    span_years = (dates[-1] - dates[0]).days / 365.25
    if span_years <= 0:
        return None
    values = list(returns_by_date.values())
    mean = sum(values) / len(values)
    variance = sum((v - mean) ** 2 for v in values) / (len(values) - 1)
    per_year = len(values) / span_years
    return math.sqrt(variance * per_year) * 100


def _correlation(a, b):
    """Pearson correlation of two {date: return} series over their common
    dates, or None if they overlap too little."""
    common = sorted(set(a) & set(b))
    if len(common) < MIN_RETURN_OBSERVATIONS:
        return None
    xs = [a[d] for d in common]
    ys = [b[d] for d in common]
    mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
    cov = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    vx = sum((x - mx) ** 2 for x in xs)
    vy = sum((y - my) ** 2 for y in ys)
    if vx <= 0 or vy <= 0:
        return None
    return cov / math.sqrt(vx * vy)


def _month(d):
    return f"{d.year:04d}-{d.month:02d}"


class WealthProjectionView(APIView):
    """Facts the wealth projection starts from — see the module docstring.
    Filters: ?user_ids=1,2 and ?platform_ids=1,2 (CSV)."""

    def get(self, request):
        user_ids = _parse_user_ids(request)
        platform_ids = _parse_platform_ids(request)
        today = date.today()

        classes = {
            t: {
                "type": t,
                "kind": "market" if t in MARKET_TYPES else t.lower(),
                "current_value": 0.0,
                "cost_basis": 0.0,
                "first_date": None,
                "history_years": None,
                "historical_return": None,
                "volatility": None,
                "saving_plan_monthly": 0.0,
                "tax_on_gains": 0.0,
            }
            for t in CLASS_ORDER
        }
        flows = {t: {} for t in CLASS_ORDER}

        def add_flow(cls, d, amount):
            key = _month(d)
            flows[cls][key] = flows[cls].get(key, 0.0) + float(amount)

        # --- Market classes (movements) -------------------------------------
        movements = _filter_by_users(Movement.objects.filter(virtual=False), user_ids)
        if platform_ids is not None:
            movements = movements.filter(trading_platform_id__in=platform_ids)
        rows = movements.order_by("date").values(
            "stock_id", "stock__stock_type", "date", "action", "quantity",
            "unit_value", "fee",
        )

        per_stock = {}  # stock_id -> running totals
        cash_flows = {t: [] for t in MARKET_TYPES}  # for XIRR
        tax_rate = float(Stock.tax_percentage)
        for m in rows:
            cls = m["stock__stock_type"]
            if cls not in MARKET_TYPES:
                continue
            amount = float(m["quantity"]) * float(m["unit_value"])
            fee = float(m["fee"] or 0)
            s = per_stock.setdefault(
                m["stock_id"],
                {"type": cls, "qty": 0.0, "bought": 0.0, "sold": 0.0, "movements": []},
            )
            if m["action"] == "BUY":
                s["qty"] += float(m["quantity"])
                s["bought"] += amount
                s["movements"].append(m)
                cash_flows[cls].append((m["date"], -(amount + fee)))
                add_flow(cls, m["date"], amount)
                c = classes[cls]
                if c["first_date"] is None or m["date"] < c["first_date"]:
                    c["first_date"] = m["date"]
            elif m["action"] == "SELL":
                s["qty"] -= float(m["quantity"])
                s["sold"] += amount
                s["movements"].append(m)
                cash_flows[cls].append((m["date"], amount - fee))
                add_flow(cls, m["date"], -amount)
            elif m["action"] == "DIVIDEND":
                cash_flows[cls].append((m["date"], amount * (1 - tax_rate)))

        held_ids = [sid for sid, s in per_stock.items() if s["qty"] > 1e-9]
        held_values = {}  # class -> {stock_id: value}
        for stock in Stock.objects.filter(id__in=held_ids):
            s = per_stock[stock.id]
            price = stock.current_value
            if price is None:
                continue
            value = s["qty"] * float(price)
            c = classes[s["type"]]
            c["current_value"] += value
            c["cost_basis"] += s["bought"] - s["sold"]
            held_values.setdefault(s["type"], {})[stock.id] = value

        for cls in MARKET_TYPES:
            c = classes[cls]
            c["tax_on_gains"] = tax_rate * 100
            if c["first_date"]:
                c["history_years"] = round((today - c["first_date"]).days / 365.25, 2)
            if cash_flows[cls]:
                rate = _xirr(cash_flows[cls] + [(today, c["current_value"])])
                if rate is not None:
                    c["historical_return"] = round(rate * 100, 2)

        # Volatility and correlations of what is held today. Keep the price
        # history current the same way the history views do.
        held_stocks = Stock.objects.filter(id__in=held_ids, ticker__isnull=False).exclude(ticker="")
        StockHistoryView()._refresh_price_history(
            held_stocks,
            {sid: per_stock[sid]["movements"] for sid in held_ids},
            today - relativedelta(days=1),
        )
        daily = _class_daily_returns(held_values)
        for cls, returns in daily.items():
            vol = _annualized_volatility(returns)
            classes[cls]["volatility"] = round(vol, 2) if vol is not None else None
        corr_types = [t for t in MARKET_TYPES if classes[t]["volatility"] is not None]
        corr_matrix = [
            [
                1.0 if a == b else round(_correlation(daily[a], daily[b]) or 0.0, 3)
                for b in corr_types
            ]
            for a in corr_types
        ]

        # --- Savings accounts -----------------------------------------------
        savings = _filter_by_users(SavingsAccount.objects.filter(virtual=False), user_ids)
        if platform_ids is not None:
            savings = savings.filter(trading_platform_id__in=platform_ids)
        sav = classes["SAVINGS"]
        weighted_yield = 0.0
        for sa in savings:
            amount = float(sa.amount or 0)
            if amount <= 0 or not sa.duration_months:
                continue
            end = sa.start_date + relativedelta(months=sa.duration_months)
            term_years = sa.duration_months / 12
            rate_net = float(sa.yearly_interest_percentage) * (1 - float(sa.tax_percentage))
            interest_net = amount * rate_net * term_years
            add_flow("SAVINGS", sa.start_date, amount)
            if end < today:
                add_flow("SAVINGS", end, -(amount + interest_net))
                continue
            elapsed = max(0.0, (today - sa.start_date).days / 365.25)
            sav["current_value"] += amount + amount * rate_net * min(elapsed, term_years)
            sav["cost_basis"] += amount
            # Simple interest paid at maturity → its compound annual
            # equivalent, as in SavingsPerformanceView.
            weighted_yield += amount * ((1 + rate_net * term_years) ** (1 / term_years) - 1)
        if sav["cost_basis"] > 0:
            sav["historical_return"] = round(weighted_yield / sav["cost_basis"] * 100, 2)

        # --- Bonds (buy and hold, bond_math) --------------------------------
        purchases = _filter_by_users(
            BondPurchase.objects.select_related("bond").filter(virtual=False), user_ids
        )
        if platform_ids is not None:
            purchases = purchases.filter(trading_platform_id__in=platform_ids)
        bonds = classes["BOND"]
        weighted_yield = 0.0
        for p in purchases:
            bond = p.bond
            add_flow("BOND", p.purchase_date, p.total_invested)
            if bond.maturity_date < today:
                add_flow("BOND", bond.maturity_date, -p.redemption_value)
                continue
            _, coupons_gross = p.remaining_coupons()
            proj = project_bond_purchase(
                purchase_date=p.purchase_date,
                maturity_date=bond.maturity_date,
                purchase_price=p.purchase_price,
                nominal=p.nominal_amount,
                accrued=p.accrued_interest_paid,
                commission=p.commission,
                coupons_gross=coupons_gross,
                tax_rate=bond.tax_rate,
                issue_date=bond.issue_date,
                issue_price=bond.issue_price,
                redemption_price=bond.redemption_price,
            )
            base = float(proj["net_cost_base"])
            hold_days = (bond.maturity_date - p.purchase_date).days
            accrued_share = (
                min(1.0, max(0.0, (today - p.purchase_date).days / hold_days))
                if hold_days > 0
                else 1.0
            )
            bonds["current_value"] += base + float(proj["interest_value_net"]) * accrued_share
            bonds["cost_basis"] += base
            weighted_yield += base * proj["yearly_return_net"]
        if bonds["cost_basis"] > 0:
            bonds["historical_return"] = round(weighted_yield / bonds["cost_basis"], 2)

        # --- Saving plan ----------------------------------------------------
        templates = StockTemplate.objects.all()
        if user_ids is not None:
            templates = templates.filter(user_id__in=user_ids)
        if platform_ids is not None:
            templates = templates.filter(trading_platform_id__in=platform_ids)
        for row in templates.values("stock__stock_type").annotate(total=Sum("value")):
            cls = row["stock__stock_type"]
            if cls in classes:
                classes[cls]["saving_plan_monthly"] = float(row["total"] or 0)

        # --- Monthly flows on a dense month axis ----------------------------
        all_months = [m for by_month in flows.values() for m in by_month]
        months = []
        if all_months:
            cursor = date.fromisoformat(min(all_months) + "-01")
            while _month(cursor) <= _month(today):
                months.append(_month(cursor))
                cursor += relativedelta(months=1)

        result = []
        for cls in CLASS_ORDER:
            c = classes[cls]
            if not (c["current_value"] or c["saving_plan_monthly"] or flows[cls]):
                continue
            c["current_value"] = round(c["current_value"], 2)
            c["cost_basis"] = round(c["cost_basis"], 2)
            c["first_date"] = c["first_date"].isoformat() if c["first_date"] else None
            result.append(c)
        shown = [c["type"] for c in result]

        return Response(
            {
                "as_of": today.isoformat(),
                "classes": result,
                "correlations": {"types": corr_types, "matrix": corr_matrix},
                "monthly_flows": {
                    "months": months,
                    "series": {
                        cls: [round(flows[cls].get(m, 0.0), 2) for m in months]
                        for cls in shown
                    },
                },
            }
        )
