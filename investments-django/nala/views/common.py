from django.db.models import Sum, Min, F, Q, Value, DecimalField
from django.db.models.functions import Coalesce
from django.utils import timezone
from dateutil.relativedelta import relativedelta
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status
from decimal import Decimal
import yfinance as yf
from datetime import date, timedelta
from ..models import (
    Movement,
    Stock,
    SavingsAccount,
    StockTemplate,
    TradingPlatform,
    ETFCountryAllocation,
    ETFSectorAllocation,
    StockPriceHistory,
    DataQualityLog,
    User,
    BondPurchase,
)
from ..serializers import MovementSerializer


def _parse_user_ids(request):
    """Parse user_ids from query params. Returns None if not specified (= all users)."""
    raw = request.query_params.get("user_ids", "")
    if not raw:
        return None
    try:
        return [int(x) for x in raw.split(",") if x.strip()]
    except ValueError:
        return None


def _filter_by_users(queryset, user_ids):
    """Filter a queryset by user_ids if provided."""
    if user_ids is not None:
        return queryset.filter(user_id__in=user_ids)
    return queryset


def _parse_platform_ids(request):
    """Parse platform_ids from query params. Returns None if not specified (= all platforms)."""
    raw = request.query_params.get("platform_ids", "")
    if not raw:
        return None
    try:
        return [int(x) for x in raw.split(",") if x.strip()]
    except ValueError:
        return None


class PerformanceView(APIView):
    def get(self, request):
        # Get the by_platform parameter (defaults to True)
        by_platform = request.query_params.get("by_platform", "true").lower() == "true"
        include_virtual = (
            request.query_params.get("include_virtual", "false").lower() == "true"
        )

        user_ids = _parse_user_ids(request)
        base_movements = _filter_by_users(Movement.objects.all(), user_ids)
        if not include_virtual:
            base_movements = base_movements.filter(virtual=False)

        # Get all stocks that have movements
        if by_platform:
            stocks_with_movements = base_movements.values(
                "stock", "trading_platform"
            ).distinct()
        else:
            stocks_with_movements = base_movements.values("stock").distinct()

        performance_data = []

        for item in stocks_with_movements:
            stock_id = item["stock"]
            platform_id = item.get("trading_platform") if by_platform else None

            # Get stock instance
            try:
                stock = Stock.objects.get(id=stock_id)
            except Stock.DoesNotExist:
                continue

            # Filter movements for this stock (and platform if applicable)
            if by_platform:
                movements = base_movements.filter(
                    stock_id=stock_id, trading_platform_id=platform_id
                )
            else:
                movements = base_movements.filter(stock_id=stock_id)

            # Calculate sum_bought (sum of quantity * unit_value where action=BUY)
            buy_movements = movements.filter(action="BUY")
            sum_bought = buy_movements.aggregate(
                total=Coalesce(
                    Sum(F("quantity") * F("unit_value")),
                    Value(0, output_field=DecimalField()),
                )
            )["total"]

            # Calculate sum_sold (sum of quantity * unit_value where action=SELL)
            sell_movements = movements.filter(action="SELL")
            sum_sold = sell_movements.aggregate(
                total=Coalesce(
                    Sum(F("quantity") * F("unit_value")),
                    Value(0, output_field=DecimalField()),
                )
            )["total"]

            sum_fees = movements.aggregate(
                total=Coalesce(
                    Sum("fee"),
                    Value(0, output_field=DecimalField()),
                )
            )["total"]

            # Calculate sum_dividends (sum of quantity * unit_value where action=DIVIDEND)
            dividend_movements = movements.filter(action="DIVIDEND")
            sum_dividends = dividend_movements.aggregate(
                total=Coalesce(
                    Sum(F("quantity") * F("unit_value")),
                    Value(0, output_field=DecimalField()),
                )
            )["total"]

            # Get first date
            first_date = movements.filter(action="BUY").aggregate(first=Min("date"))[
                "first"
            ]

            if not first_date:
                continue

            # Calculate duration in days
            today = timezone.now().date()
            delta = relativedelta(today, first_date)
            duration = f"{delta.years}y {delta.months}m {delta.days}d"

            # Calculate remaining quantity
            quantity_bought = buy_movements.aggregate(
                total=Coalesce(Sum("quantity"), Value(0, output_field=DecimalField()))
            )["total"]

            quantity_sold = sell_movements.aggregate(
                total=Coalesce(Sum("quantity"), Value(0, output_field=DecimalField()))
            )["total"]

            remaining_quantity = quantity_bought - quantity_sold

            # Skip if no remaining quantity
            if remaining_quantity <= 0:
                continue

            # Current unit value (constant for now)
            current_unit_value = stock.current_value

            # Calculate average unit value
            average_unit_value = (
                sum_bought / quantity_bought if quantity_bought > 0 else Decimal("0")
            )

            # Current value gross
            current_value_gross = Decimal(remaining_quantity) * Decimal(
                current_unit_value
            )

            # Interest value gross
            net_investment = sum_bought - sum_sold
            interest_value_gross = current_value_gross - net_investment

            # Interest percentage gross
            interest_percentage_gross = (
                (interest_value_gross / net_investment * 100)
                if net_investment > 0
                else Decimal("0")
            )

            # Tax calculations
            tax_percentage = Decimal(str(stock.tax_percentage))
            tax_value = (
                interest_value_gross * tax_percentage
                if interest_value_gross > 0
                else Decimal("0")
            )

            # Dividend tax calculations
            tax_dividend = (
                sum_dividends * tax_percentage if sum_dividends > 0 else Decimal("0")
            )
            net_dividends = sum_dividends - tax_dividend

            # Net interest (only tax on interest, no fees)
            interest_value_neat = interest_value_gross - tax_value
            interest_percentage_neat = (
                (interest_value_neat / net_investment * 100)
                if net_investment > 0
                else Decimal("0")
            )
            current_value_neat = (
                current_value_gross - tax_value - sum_fees + net_dividends
            )

            # Total calculations (interest + dividends, including fees)
            total_value_gross = interest_value_gross + sum_dividends
            total_percentage_gross = (
                (total_value_gross / net_investment * 100)
                if net_investment > 0
                else Decimal("0")
            )
            total_value_neat = interest_value_neat + net_dividends - sum_fees
            total_percentage_neat = (
                (total_value_neat / net_investment * 100)
                if net_investment > 0
                else Decimal("0")
            )

            # Get platform name(s)
            if by_platform:
                platform_name = (
                    movements.first().trading_platform.name if movements.first() else ""
                )
            else:
                platform_names = (
                    movements.values_list("trading_platform__name", flat=True)
                    .distinct()
                    .order_by("trading_platform__name")
                )
                platform_name = ", ".join([n for n in platform_names if n])

            performance_data.append(
                {
                    "stock_type": stock.stock_type,
                    "stock_name": stock.name or stock.ticker,
                    "stock_ticker": stock.ticker,
                    "platform_name": platform_name,
                    "sum_bought": float(sum_bought),
                    "sum_sold": float(sum_sold),
                    "sum_fees": float(sum_fees),
                    "first_date": first_date,
                    "duration": duration,
                    "current_unit_value": float(current_unit_value),
                    "average_unit_value": float(average_unit_value),
                    "remaining_quantity": float(remaining_quantity),
                    "interest_percentage_gross": float(interest_percentage_gross),
                    "interest_value_gross": float(interest_value_gross),
                    "current_value_gross": float(current_value_gross),
                    "sum_dividends": float(sum_dividends),
                    "tax_dividend": float(tax_dividend),
                    "net_dividends": float(net_dividends),
                    "tax_percentage": float(tax_percentage * 100),
                    "tax_value": float(tax_value),
                    "interest_percentage_neat": float(interest_percentage_neat),
                    "interest_value_neat": float(interest_value_neat),
                    "total_percentage_gross": float(total_percentage_gross),
                    "total_value_gross": float(total_value_gross),
                    "total_percentage_neat": float(total_percentage_neat),
                    "total_value_neat": float(total_value_neat),
                    "current_value_neat": float(current_value_neat),
                }
            )

        # Add sparkline data from StockPriceHistory
        tickers = set(
            d.get("stock_ticker") for d in performance_data if d.get("stock_ticker")
        )
        if tickers:
            sparkline_map = {}
            for ticker in tickers:
                prices = list(
                    StockPriceHistory.objects.filter(stock__ticker=ticker)
                    .order_by("date")
                    .values_list("close_price", flat=True)
                )
                if len(prices) > 60:
                    step = len(prices) / 60
                    prices = [prices[int(i * step)] for i in range(60)] + [prices[-1]]
                sparkline_map[ticker] = [float(p) for p in prices]

            for d in performance_data:
                d["sparkline"] = sparkline_map.get(d.get("stock_ticker"), [])

        return Response(performance_data, status=status.HTTP_200_OK)


class SavingsPerformanceView(APIView):
    def get(self, request):
        user_ids = _parse_user_ids(request)
        include_virtual = (
            request.query_params.get("include_virtual", "false").lower() == "true"
        )
        savings_accounts = SavingsAccount.objects.select_related(
            "trading_platform"
        ).all()
        if user_ids is not None:
            savings_accounts = savings_accounts.filter(user_id__in=user_ids)
        if not include_virtual:
            savings_accounts = savings_accounts.filter(virtual=False)
        today = timezone.now().date()

        performance_data = []

        for sa in savings_accounts:
            amount = sa.amount
            if not amount or amount <= 0:
                continue

            # Dates
            start_date = sa.start_date
            end_date = start_date + relativedelta(months=sa.duration_months)

            # Skip matured investments
            if end_date < today:
                continue

            actual_date = min(today, end_date)

            # Duration elapsed
            delta = relativedelta(actual_date, start_date)
            duration_display = f"{delta.years}y {delta.months}m {delta.days}d"

            # Interest over full term: I = P × r × t
            yearly_rate = sa.yearly_interest_percentage
            duration_years = Decimal(str(sa.duration_months)) / Decimal("12")
            interest_value_gross = amount * yearly_rate * duration_years

            # Interest percentage relative to amount
            interest_percentage_gross = (
                (interest_value_gross / amount * 100) if amount > 0 else Decimal("0")
            )

            # Total gross
            total_value_gross = amount + interest_value_gross

            # Tax
            tax_percentage = Decimal(str(sa.tax_percentage))
            tax_value = (
                interest_value_gross * tax_percentage
                if interest_value_gross > 0
                else Decimal("0")
            )

            # Net calculations
            interest_value_net = interest_value_gross - tax_value
            interest_percentage_net = (
                (interest_value_net / amount * 100) if amount > 0 else Decimal("0")
            )
            total_value_net = amount + interest_value_net

            # CAGR — annualized return on the principal, assuming no
            # reinvestment of interest. For a savings account with simple
            # interest accrual, this is just (1 + total_return)^(1/years) − 1
            # where years = duration_months / 12.
            years_total = float(duration_years) if duration_years else 0.0
            yearly_return_gross = 0.0
            yearly_return_net = 0.0
            if years_total > 0 and amount > 0:
                ratio_g = 1 + float(interest_value_gross) / float(amount)
                ratio_n = 1 + float(interest_value_net) / float(amount)
                if ratio_g > 0:
                    yearly_return_gross = (ratio_g ** (1 / years_total) - 1) * 100
                if ratio_n > 0:
                    yearly_return_net = (ratio_n ** (1 / years_total) - 1) * 100

            platform_name = sa.trading_platform.name if sa.trading_platform else ""

            performance_data.append(
                {
                    "savings_account_name": sa.name,
                    "platform_name": platform_name,
                    "start_date": start_date,
                    "end_date": end_date,
                    "duration_months": sa.duration_months,
                    "duration_display": duration_display,
                    "progress_percentage": round(
                        (actual_date - start_date).days
                        / max((end_date - start_date).days, 1)
                        * 100,
                        1,
                    ),
                    "amount": float(amount),
                    "yearly_interest_percentage": float(yearly_rate * 100),
                    "interest_percentage_gross": float(interest_percentage_gross),
                    "yearly_return_gross": yearly_return_gross,
                    "yearly_return_net": yearly_return_net,
                    "interest_value_gross": float(interest_value_gross),
                    "total_value_gross": float(total_value_gross),
                    "tax_percentage": float(tax_percentage * 100),
                    "tax_value": float(tax_value),
                    "interest_percentage_net": float(interest_percentage_net),
                    "interest_value_net": float(interest_value_net),
                    "total_value_net": float(total_value_net),
                }
            )

        return Response(performance_data, status=status.HTTP_200_OK)


class BondPerformanceView(APIView):
    """
    Per-purchase buy-and-hold performance for bonds. Mirrors
    SavingsPerformanceView's column layout so the two pages can use the same
    EditableTable shape.

    Numbers are projections to maturity:
      amount                 = total cash you put in at purchase (clean +
                               accrued + commission)
      interest_value_gross   = (sum of remaining coupons gross) +
                               (redemption value − cash_paid_clean) −
                               accrued − commission
                             = pre-tax profit you'd realize at maturity
      tax_value              = tax_rate × max(0, sum_coupons − accrued) +
                               tax_rate × max(0, capital_gain)
      interest_value_net     = interest_value_gross − tax_value
      total_value_*          = amount + interest_value_*

    Matured purchases are skipped (same as savings accounts that already
    completed).
    """

    def get(self, request):
        user_ids = _parse_user_ids(request)
        include_virtual = (
            request.query_params.get("include_virtual", "false").lower() == "true"
        )
        purchases = BondPurchase.objects.select_related(
            "bond", "trading_platform", "user"
        ).all()
        if user_ids is not None:
            purchases = purchases.filter(user_id__in=user_ids)
        if not include_virtual:
            purchases = purchases.filter(virtual=False)
        today = timezone.now().date()

        results = []
        for p in purchases:
            bond = p.bond
            start = p.purchase_date
            end = bond.maturity_date

            if end < today:
                continue  # already matured — skip

            actual = min(today, end)

            delta = relativedelta(actual, start)
            duration_display = f"{delta.years}y {delta.months}m {delta.days}d"
            total_months = (end.year - start.year) * 12 + (end.month - start.month)

            cash_paid_clean = p.cash_paid_clean
            accrued = p.accrued_interest_paid or Decimal("0")
            commission = p.commission or Decimal("0")
            total_invested = cash_paid_clean + accrued + commission
            redemption_value = p.redemption_value
            capital_gain = redemption_value - cash_paid_clean

            # Future coupon projection (handles fixed, zero, and step-up bonds)
            # — single source of truth on the model.
            coupons_remaining, coupons_gross = p.remaining_coupons()

            tax_rate = bond.tax_rate
            # Italian fiscal model: accrued offsets the first coupon's
            # taxable amount.
            taxable_coupons = max(Decimal("0"), coupons_gross - accrued)
            tax_on_coupons = taxable_coupons * tax_rate

            # Italian fiscal split for the gain on the principal:
            #   "disaggio di emissione" (= redemption_price − issue_price)
            #   accrues linearly issue_date → maturity_date and is taxed as
            #   coupon-like income for the buyer over their holding period.
            #   The residual gain = fiscal_value_at_purchase − purchase_price
            #   is the "pure" capital gain (or loss, if negative — losses
            #   produce no tax).
            # If issue_date is missing or issue_price == redemption_price we
            # fall back to the simple model (all gain treated as capital).
            buyer_disaggio = Decimal("0")
            full_disaggio = Decimal("0")  # total issue discount over the life
            pure_capital_gain = capital_gain
            if (
                bond.issue_date is not None
                and bond.issue_price != bond.redemption_price
            ):
                full_disaggio = (
                    (bond.redemption_price - bond.issue_price)
                    * p.nominal_amount
                    / Decimal("100")
                )
                total_days = (bond.maturity_date - bond.issue_date).days
                buyer_days = (bond.maturity_date - start).days
                if total_days > 0 and buyer_days > 0:
                    fiscal_value = bond.issue_price + (
                        bond.redemption_price - bond.issue_price
                    ) * Decimal(total_days - buyer_days) / Decimal(total_days)
                    buyer_disaggio = (
                        (bond.redemption_price - fiscal_value)
                        * p.nominal_amount
                        / Decimal("100")
                    )
                    pure_capital_gain = (
                        (fiscal_value - p.purchase_price)
                        * p.nominal_amount
                        / Decimal("100")
                    )

            tax_on_disaggio = max(Decimal("0"), buyer_disaggio) * tax_rate
            tax_on_capital = max(Decimal("0"), pure_capital_gain) * tax_rate
            tax_value = tax_on_coupons + tax_on_disaggio + tax_on_capital

            # The issue discount ("disaggio di emissione") is taxed as interest:
            # the whole discount's tax is debited at maturity ("addebito"), while
            # the slice that accrued before purchase is credited at purchase
            # ("credito"). They net to tax_on_disaggio.
            disaggio_debit = max(Decimal("0"), full_disaggio) * tax_rate
            disaggio_credit = disaggio_debit - tax_on_disaggio

            # Display decomposition of the taxes:
            #   tax_interest_gross = full coupon tax (pre-accrued-offset) +
            #                        capital-gain tax. The disaggio is shown via
            #                        its own debit/credit columns, not here.
            #   accrued_tax_credit = coupon accrued rebate ("storno rateo").
            # Net tax: tax_value == tax_interest_gross + disaggio_debit
            #                       − accrued_tax_credit − disaggio_credit.
            gross_coupon_tax = coupons_gross * tax_rate
            accrued_tax_credit = gross_coupon_tax - tax_on_coupons
            tax_interest_gross = gross_coupon_tax + tax_on_capital

            # Net cash profit at maturity (vs. total_invested).
            interest_value_gross = (
                coupons_gross + redemption_value - total_invested
            )
            interest_value_net = interest_value_gross - tax_value
            total_value_gross = total_invested + interest_value_gross

            # Net measures use the cash actually withdrawn at purchase, net of
            # the accrued tax rebate: invested + accrued − credit (the Italian
            # "controvalore di regolamento"). Net € (final value) is that base
            # grown by the net profit — identically nominal + coupons − gross
            # tax − fee.
            net_cost_base = cash_paid_clean + accrued - accrued_tax_credit
            total_value_net = net_cost_base + interest_value_net

            interest_pct_gross = (
                (interest_value_gross / total_invested * 100)
                if total_invested > 0
                else Decimal("0")
            )
            interest_pct_net = (
                (interest_value_net / net_cost_base * 100)
                if net_cost_base > 0
                else Decimal("0")
            )

            total_days = (end - start).days
            elapsed_days = (actual - start).days
            progress = (
                round(elapsed_days / total_days * 100, 1) if total_days > 0 else 0.0
            )

            # CAGR — annualized return assuming no reinvestment of coupons.
            # Formula: (final_value / initial)^(1/years) − 1.
            years = total_days / 365.25 if total_days > 0 else 0.0
            yearly_return_gross = 0.0
            yearly_return_net = 0.0
            if years > 0 and total_invested > 0 and net_cost_base > 0:
                ratio_g = 1 + float(interest_value_gross) / float(total_invested)
                ratio_n = 1 + float(interest_value_net) / float(net_cost_base)
                if ratio_g > 0:
                    yearly_return_gross = (ratio_g ** (1 / years) - 1) * 100
                if ratio_n > 0:
                    yearly_return_net = (ratio_n ** (1 / years) - 1) * 100

            # User-facing gross block: pure coupon income (nominal × rate ×
            # periods), par value plus that income, the coupon yield over
            # nominal, and the premium/discount paid vs. par at purchase.
            gross_interest_euro = coupons_gross
            gross_value = p.nominal_amount + gross_interest_euro
            gross_interest_pct = (
                (gross_interest_euro / p.nominal_amount * 100)
                if p.nominal_amount > 0
                else Decimal("0")
            )
            market_value_delta = cash_paid_clean - p.nominal_amount

            results.append(
                {
                    "bond_name": bond.name,
                    "bond_isin": bond.isin,
                    "platform_name": (
                        p.trading_platform.name if p.trading_platform else ""
                    ),
                    "purchase_date": start,
                    "maturity_date": end,
                    "duration_months": total_months,
                    "duration_display": duration_display,
                    "progress_percentage": progress,
                    "amount": float(total_invested),
                    "nominal_amount": float(p.nominal_amount),
                    "cash_paid_clean": float(cash_paid_clean),
                    "accrued_interest_paid": float(accrued),
                    "commission": float(commission),
                    "yearly_interest_percentage": float(bond.coupon_rate),
                    "coupon_frequency": bond.coupon_frequency,
                    "coupons_remaining": coupons_remaining,
                    "interest_percentage_gross": float(interest_pct_gross),
                    "yearly_return_gross": yearly_return_gross,
                    "yearly_return_net": yearly_return_net,
                    "interest_value_gross": float(interest_value_gross),
                    "total_value_gross": float(total_value_gross),
                    "gross_interest_euro": float(gross_interest_euro),
                    "gross_value": float(gross_value),
                    "gross_interest_pct": float(gross_interest_pct),
                    "market_value_delta": float(market_value_delta),
                    "tax_percentage": float(tax_rate * 100),
                    "tax_value": float(tax_value),
                    "tax_interest_gross": float(tax_interest_gross),
                    "accrued_tax_credit": float(accrued_tax_credit),
                    "tax_on_coupons": float(tax_on_coupons),
                    "tax_on_disaggio": float(tax_on_disaggio),
                    "tax_on_capital_gain": float(tax_on_capital),
                    "disaggio_debit": float(disaggio_debit),
                    "disaggio_credit": float(disaggio_credit),
                    "buyer_disaggio": float(buyer_disaggio),
                    "pure_capital_gain": float(pure_capital_gain),
                    "net_cost_base": float(net_cost_base),
                    "interest_percentage_net": float(interest_pct_net),
                    "interest_value_net": float(interest_value_net),
                    "total_value_net": float(total_value_net),
                }
            )

        return Response(results, status=status.HTTP_200_OK)


class PortfolioView(APIView):
    def get(self, request):
        include_virtual = (
            request.query_params.get("include_virtual", "false").lower() == "true"
        )

        user_ids = _parse_user_ids(request)
        platform_ids = _parse_platform_ids(request)
        base_movements = _filter_by_users(Movement.objects.all(), user_ids)
        if platform_ids is not None:
            base_movements = base_movements.filter(trading_platform_id__in=platform_ids)
        if not include_virtual:
            base_movements = base_movements.filter(virtual=False)

        portfolio_data = []
        today = timezone.now().date()

        # --- Stocks (aggregated across platforms) ---
        stocks_with_movements = base_movements.values("stock").distinct()

        for item in stocks_with_movements:
            stock_id = item["stock"]
            try:
                stock = Stock.objects.get(id=stock_id)
            except Stock.DoesNotExist:
                continue

            movements = base_movements.filter(stock_id=stock_id)

            first_buy_date = (
                movements.filter(action="BUY")
                .order_by("date")
                .values_list("date", flat=True)
                .first()
            )

            buy_movements = movements.filter(action="BUY")
            sell_movements = movements.filter(action="SELL")

            sum_bought = buy_movements.aggregate(
                total=Coalesce(
                    Sum(F("quantity") * F("unit_value")),
                    Value(0, output_field=DecimalField()),
                )
            )["total"]

            sum_sold = sell_movements.aggregate(
                total=Coalesce(
                    Sum(F("quantity") * F("unit_value")),
                    Value(0, output_field=DecimalField()),
                )
            )["total"]

            sum_fees = movements.aggregate(
                total=Coalesce(Sum("fee"), Value(0, output_field=DecimalField()))
            )["total"]

            # Calculate sum_dividends
            dividend_movements = movements.filter(action="DIVIDEND")
            sum_dividends = dividend_movements.aggregate(
                total=Coalesce(
                    Sum(F("quantity") * F("unit_value")),
                    Value(0, output_field=DecimalField()),
                )
            )["total"]

            quantity_bought = buy_movements.aggregate(
                total=Coalesce(Sum("quantity"), Value(0, output_field=DecimalField()))
            )["total"]
            quantity_sold = sell_movements.aggregate(
                total=Coalesce(Sum("quantity"), Value(0, output_field=DecimalField()))
            )["total"]

            remaining_quantity = quantity_bought - quantity_sold
            if remaining_quantity <= 0:
                continue

            current_unit_value = stock.current_value
            if not current_unit_value:
                continue

            net_investment = sum_bought - sum_sold
            current_value_gross = remaining_quantity * current_unit_value
            interest_value_gross = current_value_gross - net_investment

            tax_percentage = Decimal(str(stock.tax_percentage))
            tax_value = (
                interest_value_gross * tax_percentage
                if interest_value_gross > 0
                else Decimal("0")
            )

            # Dividend tax
            tax_dividend = (
                sum_dividends * tax_percentage if sum_dividends > 0 else Decimal("0")
            )
            net_dividends = sum_dividends - tax_dividend

            # Total interest = interest + dividends (net of taxes and fees)
            interest_value_net = (
                interest_value_gross - tax_value - sum_fees + net_dividends
            )
            interest_percentage_gross = (
                (interest_value_gross / net_investment * 100)
                if net_investment > 0
                else Decimal("0")
            )
            interest_percentage_net = (
                (interest_value_net / net_investment * 100)
                if net_investment > 0
                else Decimal("0")
            )
            current_value_net = (
                current_value_gross - tax_value - sum_fees + net_dividends
            )

            # Duration and CAGR
            duration_years = None
            annualized_return = None
            if first_buy_date:
                days_held = (today - first_buy_date).days
                duration_years = round(days_held / 365.25, 2)
                if duration_years > 0 and net_investment > 0 and current_value_net > 0:
                    ratio = float(current_value_net / net_investment)
                    annualized_return = round(
                        (ratio ** (1 / duration_years) - 1) * 100, 2
                    )

            portfolio_data.append(
                {
                    "type": stock.stock_type,
                    "name": stock.name or stock.ticker,
                    "invested": float(net_investment),
                    "interest_percentage_gross": float(interest_percentage_gross),
                    "interest_percentage_net": float(interest_percentage_net),
                    "interest_value_net": float(interest_value_net),
                    "current_value": float(current_value_net),
                    "duration_years": duration_years,
                    "annualized_return": annualized_return,
                }
            )

        # --- Savings accounts (active only) ---
        savings_accounts = SavingsAccount.objects.select_related(
            "trading_platform"
        ).all()
        if user_ids is not None:
            savings_accounts = savings_accounts.filter(user_id__in=user_ids)
        if platform_ids is not None:
            savings_accounts = savings_accounts.filter(
                trading_platform_id__in=platform_ids
            )
        if not include_virtual:
            savings_accounts = savings_accounts.filter(virtual=False)

        for sa in savings_accounts:
            amount = sa.amount
            if not amount or amount <= 0:
                continue

            end_date = sa.start_date + relativedelta(months=sa.duration_months)
            if end_date < today:
                continue

            yearly_rate = sa.yearly_interest_percentage
            duration_years = Decimal(str(sa.duration_months)) / Decimal("12")
            interest_value_gross = amount * yearly_rate * duration_years

            tax_percentage = Decimal(str(sa.tax_percentage))
            tax_value = (
                interest_value_gross * tax_percentage
                if interest_value_gross > 0
                else Decimal("0")
            )

            interest_value_net = interest_value_gross - tax_value
            interest_percentage_gross = (
                (interest_value_gross / amount * 100) if amount > 0 else Decimal("0")
            )
            interest_percentage_net = (
                (interest_value_net / amount * 100) if amount > 0 else Decimal("0")
            )
            total_value_net = amount + interest_value_net

            # Duration and annualized return for savings
            sa_duration_years = round(float(duration_years), 2)
            sa_annualized_return = round(
                float(yearly_rate * (1 - tax_percentage) * 100), 2
            )

            portfolio_data.append(
                {
                    "type": "SAVINGS",
                    "name": sa.name,
                    "invested": float(amount),
                    "interest_percentage_gross": float(interest_percentage_gross),
                    "interest_percentage_net": float(interest_percentage_net),
                    "interest_value_net": float(interest_value_net),
                    "current_value": float(total_value_net),
                    "duration_years": sa_duration_years,
                    "annualized_return": sa_annualized_return,
                }
            )

        # --- Bond purchases (active only — same buy-and-hold model as
        # BondPerformanceView, projecting cash flows to maturity).
        bond_purchases = BondPurchase.objects.select_related(
            "bond", "trading_platform"
        ).all()
        if user_ids is not None:
            bond_purchases = bond_purchases.filter(user_id__in=user_ids)
        if platform_ids is not None:
            bond_purchases = bond_purchases.filter(
                trading_platform_id__in=platform_ids
            )
        if not include_virtual:
            bond_purchases = bond_purchases.filter(virtual=False)

        for p in bond_purchases:
            bond = p.bond
            start = p.purchase_date
            end = bond.maturity_date
            if end < today:
                continue

            cash_paid_clean = p.cash_paid_clean
            accrued = p.accrued_interest_paid or Decimal("0")
            commission = p.commission or Decimal("0")
            total_invested = cash_paid_clean + accrued + commission
            redemption_value = p.redemption_value
            capital_gain = redemption_value - cash_paid_clean

            # Future coupon projection (handles fixed, zero, and step-up bonds)
            # — single source of truth on the model.
            _, coupons_gross = p.remaining_coupons()

            tax_rate = bond.tax_rate
            taxable_coupons = max(Decimal("0"), coupons_gross - accrued)
            tax_on_coupons = taxable_coupons * tax_rate
            buyer_disaggio = Decimal("0")
            pure_capital_gain = capital_gain
            if (
                bond.issue_date is not None
                and bond.issue_price != bond.redemption_price
            ):
                total_days_b = (bond.maturity_date - bond.issue_date).days
                buyer_days = (bond.maturity_date - start).days
                if total_days_b > 0 and buyer_days > 0:
                    fiscal_value = bond.issue_price + (
                        bond.redemption_price - bond.issue_price
                    ) * Decimal(total_days_b - buyer_days) / Decimal(total_days_b)
                    buyer_disaggio = (
                        (bond.redemption_price - fiscal_value)
                        * p.nominal_amount
                        / Decimal("100")
                    )
                    pure_capital_gain = (
                        (fiscal_value - p.purchase_price)
                        * p.nominal_amount
                        / Decimal("100")
                    )
            tax_on_disaggio = max(Decimal("0"), buyer_disaggio) * tax_rate
            tax_on_capital = max(Decimal("0"), pure_capital_gain) * tax_rate
            tax_value = tax_on_coupons + tax_on_disaggio + tax_on_capital

            interest_value_gross = (
                coupons_gross + redemption_value - total_invested
            )
            interest_value_net = interest_value_gross - tax_value
            total_value_net = total_invested + interest_value_net

            interest_pct_gross = (
                (interest_value_gross / total_invested * 100)
                if total_invested > 0
                else Decimal("0")
            )
            interest_pct_net = (
                (interest_value_net / total_invested * 100)
                if total_invested > 0
                else Decimal("0")
            )

            total_days = (end - start).days
            duration_years_b = (
                round(total_days / 365.25, 2) if total_days > 0 else 0.0
            )
            annualized_return_b = None
            if duration_years_b > 0 and total_invested > 0:
                ratio_n = 1 + float(interest_value_net) / float(total_invested)
                if ratio_n > 0:
                    annualized_return_b = round(
                        (ratio_n ** (1 / duration_years_b) - 1) * 100, 2
                    )

            portfolio_data.append(
                {
                    "type": "BOND",
                    "name": bond.name,
                    "invested": float(total_invested),
                    "interest_percentage_gross": float(interest_pct_gross),
                    "interest_percentage_net": float(interest_pct_net),
                    "interest_value_net": float(interest_value_net),
                    "current_value": float(total_value_net),
                    "duration_years": duration_years_b,
                    "annualized_return": annualized_return_b,
                }
            )

        return Response(portfolio_data, status=status.HTTP_200_OK)


class BulkInvestView(APIView):
    def post(self, request):
        investments = request.data.get("investments", [])
        if not investments:
            return Response(
                {"error": "No investments provided"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user_id = request.data.get("user_id")
        platform_id = request.data.get("platform_id")

        if not platform_id:
            return Response(
                {"error": "platform_id is required"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            platform = TradingPlatform.objects.get(id=platform_id)
        except TradingPlatform.DoesNotExist:
            return Response(
                {"error": f"Trading platform {platform_id} not found"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user = None
        if user_id:
            try:
                user = User.objects.get(id=user_id)
            except User.DoesNotExist:
                return Response(
                    {"error": f"User {user_id} not found"},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        elif request.user.is_authenticated:
            user = request.user

        date_str = request.data.get("date")
        if date_str:
            from datetime import datetime

            invest_date = datetime.strptime(date_str, "%Y-%m-%d").date()
        else:
            invest_date = timezone.now().date()

        created_movements = []
        errors = []

        for item in investments:
            template_id = item.get("template_id")
            unit_value = item.get("unit_value")

            if not template_id or not unit_value:
                errors.append(f"Missing template_id or unit_value in item: {item}")
                continue

            try:
                template = StockTemplate.objects.select_related("stock").get(
                    id=template_id
                )
            except StockTemplate.DoesNotExist:
                errors.append(f"StockTemplate {template_id} not found")
                continue

            unit_value_decimal = Decimal(str(unit_value))
            quantity = (template.value / unit_value_decimal).quantize(
                Decimal("0.000001")
            )

            movement = Movement.objects.create(
                date=invest_date,
                action="BUY",
                stock=template.stock,
                trading_platform=platform,
                user=user,
                quantity=quantity,
                unit_value=unit_value_decimal,
                fee=Decimal("0"),
            )
            created_movements.append(movement)

        serializer = MovementSerializer(created_movements, many=True)

        response_data = {
            "created": serializer.data,
            "count": len(created_movements),
        }
        if errors:
            response_data["errors"] = errors

        return Response(response_data, status=status.HTTP_201_CREATED)


def _compute_allocation(exclude_virtual=True, user_ids=None):
    """Compute weighted country/sector/continent allocation across portfolio.

    Returns (countries, sectors, continents, assets) where `assets` is the
    per-holding value/weight the allocation is weighted by.
    """
    from nala.country_data import get_country_code, get_continent

    all_stocks = Stock.objects.filter(stock_type__in=["ETF", "STOCK"])
    stock_values = {}  # stock_id -> (stock, net_value)

    for stock in all_stocks:
        movements = _filter_by_users(Movement.objects.filter(stock=stock), user_ids)
        if exclude_virtual:
            movements = movements.filter(virtual=False)

        buy_movements = movements.filter(action="BUY")
        sell_movements = movements.filter(action="SELL")

        quantity_bought = buy_movements.aggregate(
            total=Coalesce(Sum("quantity"), Value(0, output_field=DecimalField()))
        )["total"]
        quantity_sold = sell_movements.aggregate(
            total=Coalesce(Sum("quantity"), Value(0, output_field=DecimalField()))
        )["total"]

        remaining_quantity = quantity_bought - quantity_sold
        if remaining_quantity <= 0:
            continue

        current_unit_value = stock.current_value
        if not current_unit_value:
            continue

        current_value = remaining_quantity * current_unit_value
        stock_values[stock.id] = (stock, float(current_value))

    total_value = sum(v for _, v in stock_values.values())
    if total_value <= 0:
        return [], [], [], []

    assets = sorted(
        [
            {
                "id": stock.id,
                "name": stock.name or stock.ticker,
                "stock_type": stock.stock_type,
                "value": round(value, 2),
                "percentage": round(value / total_value * 100, 2),
            }
            for stock, value in stock_values.values()
        ],
        key=lambda a: a["value"],
        reverse=True,
    )

    country_weighted = {}
    country_stocks = {}  # country -> [{name, value, percentage}]
    sector_weighted = {}
    sector_stocks = {}  # sector -> [{name, value, percentage}]

    for stock_id, (stock, net_value) in stock_values.items():
        weight = net_value / total_value
        stock_name = stock.name or stock.ticker

        if stock.stock_type == "ETF":
            for alloc in stock.country_allocations.all():
                pct = float(alloc.percentage) * weight
                country_weighted[alloc.country] = (
                    country_weighted.get(alloc.country, 0) + pct
                )
                country_stocks.setdefault(alloc.country, []).append(
                    {
                        "name": stock_name,
                        "value": round(net_value, 2),
                        "percentage": round(float(alloc.percentage), 2),
                        "weight": round(weight * 100, 2),
                    }
                )
            for alloc in stock.sector_allocations.all():
                sector_weighted[alloc.sector] = (
                    sector_weighted.get(alloc.sector, 0)
                    + float(alloc.percentage) * weight
                )
                sector_stocks.setdefault(alloc.sector, []).append(
                    {
                        "name": stock_name,
                        "value": round(net_value, 2),
                        "percentage": round(float(alloc.percentage), 2),
                        "weight": round(weight * 100, 2),
                    }
                )
        else:
            if not stock.country or not stock.sector:
                stock.fetch_country_sector()

            if stock.country:
                country_weighted[stock.country] = (
                    country_weighted.get(stock.country, 0) + 100.0 * weight
                )
                country_stocks.setdefault(stock.country, []).append(
                    {
                        "name": stock_name,
                        "value": round(net_value, 2),
                        "percentage": 100.0,
                        "weight": round(weight * 100, 2),
                    }
                )
            if stock.sector:
                sector_weighted[stock.sector] = (
                    sector_weighted.get(stock.sector, 0) + 100.0 * weight
                )
                sector_stocks.setdefault(stock.sector, []).append(
                    {
                        "name": stock_name,
                        "value": round(net_value, 2),
                        "percentage": 100.0,
                        "weight": round(weight * 100, 2),
                    }
                )

    countries = sorted(
        [
            {
                "country": k,
                "percentage": round(v, 2),
                "code": get_country_code(k),
                "stocks": sorted(
                    country_stocks.get(k, []),
                    key=lambda s: s["percentage"],
                    reverse=True,
                ),
            }
            for k, v in country_weighted.items()
        ],
        key=lambda x: x["percentage"],
        reverse=True,
    )
    sectors = sorted(
        [
            {
                "sector": k,
                "percentage": round(v, 2),
                "stocks": sorted(
                    sector_stocks.get(k, []),
                    key=lambda s: s["percentage"],
                    reverse=True,
                ),
            }
            for k, v in sector_weighted.items()
        ],
        key=lambda x: x["percentage"],
        reverse=True,
    )

    continent_weighted = {}
    continent_countries = {}  # continent -> [{country, percentage}]
    for k, v in country_weighted.items():
        continent = get_continent(k) or "Other"
        continent_weighted[continent] = continent_weighted.get(continent, 0) + v
        continent_countries.setdefault(continent, []).append(
            {
                "name": k,
                "percentage": round(v, 2),
            }
        )
    continents = sorted(
        [
            {
                "continent": k,
                "percentage": round(v, 2),
                "countries": sorted(
                    continent_countries.get(k, []),
                    key=lambda c: c["percentage"],
                    reverse=True,
                ),
            }
            for k, v in continent_weighted.items()
        ],
        key=lambda x: x["percentage"],
        reverse=True,
    )

    return countries, sectors, continents, assets


class ETFAllocationView(APIView):
    def get(self, request):
        user_ids = _parse_user_ids(request)
        countries, sectors, continents, assets = _compute_allocation(
            exclude_virtual=True, user_ids=user_ids
        )

        last_sync = (
            Stock.objects.filter(
                stock_type__in=["ETF", "STOCK"], last_etf_sync__isnull=False
            )
            .order_by("-last_etf_sync")
            .values_list("last_etf_sync", flat=True)
            .first()
        )

        result = {
            "countries": countries,
            "sectors": sectors,
            "continents": continents,
            "assets": assets,
            "last_sync": last_sync,
        }

        # Include simulation data only when virtual movements exist
        has_virtual = _filter_by_users(
            Movement.objects.filter(virtual=True), user_ids
        ).exists()
        if has_virtual:
            sim_countries, sim_sectors, sim_continents, sim_assets = (
                _compute_allocation(exclude_virtual=False, user_ids=user_ids)
            )
            result["sim_countries"] = sim_countries
            result["sim_sectors"] = sim_sectors
            result["sim_continents"] = sim_continents
            result["sim_assets"] = sim_assets
            result["has_virtual"] = True

        return Response(result, status=status.HTTP_200_OK)


class SyncETFAllocationsView(APIView):
    def get(self, request):
        """Return available scraper sources."""
        from ..scrapers import SCRAPERS

        sources = [
            {"value": key, "label": cfg["label"]} for key, cfg in SCRAPERS.items()
        ]
        return Response(sources)

    def post(self, request):
        from ..scrapers import SCRAPERS

        stock_id = request.data.get("stock_id")
        source = request.data.get("source", "justetf")

        scraper_cfg = SCRAPERS.get(source)
        if not scraper_cfg:
            return Response(
                {
                    "error": f"Unknown source: {source}. Available: {list(SCRAPERS.keys())}"
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        scrape_fn = scraper_cfg["fn"]

        if stock_id:
            etf_stocks = Stock.objects.filter(id=stock_id, stock_type="ETF")
        else:
            etf_stocks = (
                Stock.objects.filter(stock_type="ETF")
                .exclude(isin__isnull=True)
                .exclude(isin="")
            )

        results = []
        errors = []

        for stock in etf_stocks:
            if not stock.isin:
                errors.append(f"{stock.name}: no ISIN")
                continue

            try:
                data = scrape_fn(stock.isin)

                # Sync countries
                stock.country_allocations.all().delete()
                for country in data.get("countries", []):
                    ETFCountryAllocation.objects.create(
                        stock=stock,
                        country=country["name"],
                        percentage=Decimal(str(country["percentage"])),
                    )

                # Sync sectors
                stock.sector_allocations.all().delete()
                for sector in data.get("sectors", []):
                    ETFSectorAllocation.objects.create(
                        stock=stock,
                        sector=sector["name"],
                        percentage=Decimal(str(sector["percentage"])),
                    )

                stock.last_etf_sync = timezone.now()
                stock.save(update_fields=["last_etf_sync"])

                results.append(
                    {
                        "stock": stock.name,
                        "countries": len(data.get("countries", [])),
                        "sectors": len(data.get("sectors", [])),
                    }
                )
            except Exception as e:
                errors.append(f"{stock.name}: {str(e)}")

        return Response(
            {"synced": results, "errors": errors},
            status=status.HTTP_200_OK,
        )


class StockHistoryView(APIView):
    """
    Returns a stacked-area-chart-ready time series of portfolio value per stock.
    Historical prices are persisted in StockPriceHistory (fetched once, kept forever).
    Only missing dates (up to yesterday) are fetched from Yahoo Finance on each request.
    """

    def get(self, request):
        today = date.today()
        yesterday = today - timedelta(days=1)
        user_ids = _parse_user_ids(request)
        platform_ids_param = request.GET.getlist("platform_ids")
        platform_ids = [int(p) for p in platform_ids_param if p.isdigit()] or None

        # Always return all platforms for the dropdown (unfiltered)
        all_platform_qs = (
            _filter_by_users(Movement.objects.filter(virtual=False), user_ids)
            .values("trading_platform_id", "trading_platform__name")
            .distinct()
        )
        platforms = [
            {"id": row["trading_platform_id"], "name": row["trading_platform__name"]}
            for row in all_platform_qs
        ]

        # All stocks that have at least one non-virtual movement (filtered by platform)
        base_movements = _filter_by_users(
            Movement.objects.filter(virtual=False), user_ids
        )
        if platform_ids:
            base_movements = base_movements.filter(trading_platform_id__in=platform_ids)
        stock_ids = base_movements.values_list("stock_id", flat=True).distinct()
        stocks = Stock.objects.filter(id__in=stock_ids, ticker__isnull=False).exclude(
            ticker=""
        )

        # Pre-load all non-virtual movements grouped by stock (filtered by platform)
        mov_qs = _filter_by_users(
            Movement.objects.filter(
                stock__in=stocks, action__in=["BUY", "SELL"], virtual=False
            ),
            user_ids,
        )
        if platform_ids:
            mov_qs = mov_qs.filter(trading_platform_id__in=platform_ids)
        all_movements = mov_qs.order_by("date").values(
            "stock_id", "date", "action", "quantity"
        )
        movements_by_stock = {}
        for m in all_movements:
            movements_by_stock.setdefault(m["stock_id"], []).append(m)

        # Ensure price history is up to date for each stock
        quality_logs = self._refresh_price_history(
            stocks, movements_by_stock, yesterday
        )

        # Determine the global date range (first movement → today)
        first_date = Movement.objects.filter(stock__in=stocks, virtual=False).aggregate(
            Min("date")
        )["date__min"]
        if not first_date:
            return Response({"dates": [], "series": []})

        # Build the full date list (only trading-day gaps filled via ffill below)
        all_prices = (
            StockPriceHistory.objects.filter(stock__in=stocks, date__gte=first_date)
            .values("stock_id", "date", "close_price", "currency")
            .order_by("date")
        )

        # Group prices by stock
        prices_by_stock = {}
        for p in all_prices:
            prices_by_stock.setdefault(p["stock_id"], {})[p["date"]] = (
                float(p["close_price"]),
                p["currency"],
            )

        # Collect all unique dates across all stocks
        all_dates = sorted(
            set(d for prices in prices_by_stock.values() for d in prices.keys())
        )

        if not all_dates:
            return Response({"dates": [], "series": []})

        series = []
        for stock in stocks:
            sid = stock.id
            stock_movements = movements_by_stock.get(sid, [])
            prices = prices_by_stock.get(sid, {})
            if not prices:
                continue

            # Get exchange rate once per stock (current rate — good enough for a chart)
            sample_currency = next(iter(prices.values()))[1]
            if sample_currency == "EUR":
                fx = 1.0
            else:
                rate = stock.get_exchange_rate_to_eur(sample_currency)
                fx = float(rate) if rate else 1.0

            # Build running share count
            mov_iter = iter(stock_movements)
            current_mov = next(mov_iter, None)
            shares = 0.0
            last_price = None
            data = []

            for d in all_dates:
                # Apply all movements up to and including d
                while current_mov and current_mov["date"] <= d:
                    qty = float(current_mov["quantity"])
                    if current_mov["action"] == "BUY":
                        shares += qty
                    else:
                        shares -= qty
                    current_mov = next(mov_iter, None)

                # Forward-fill price (last known price on non-trading days)
                if d in prices:
                    last_price = prices[d][0]

                if shares > 0 and last_price is not None:
                    data.append(round(shares * last_price * fx, 2))
                else:
                    data.append(None)

            series.append(
                {
                    "id": sid,
                    "name": stock.name or stock.ticker,
                    "stock_type": stock.stock_type,
                    "data": data,
                }
            )

        response_data = {
            "dates": [d.isoformat() for d in all_dates],
            "series": series,
            "platforms": platforms,
        }
        if quality_logs:
            response_data["data_quality_warnings"] = [
                {
                    "stock": log.stock.name or log.stock.ticker,
                    "date": log.date.isoformat() if log.date else None,
                    "severity": log.severity,
                    "message": log.message,
                }
                for log in quality_logs
            ]
        return Response(response_data)

    def _refresh_price_history(self, stocks, movements_by_stock, yesterday):
        """Fetch and persist any missing price history for each stock.
        Returns a list of DataQualityLog entries created during this refresh."""
        quality_logs = []
        for stock in stocks:
            sid = stock.id
            stock_movements = movements_by_stock.get(sid, [])
            if not stock_movements:
                continue

            first_mov_date = stock_movements[0]["date"]

            # Use last_price_fetch if available, otherwise fall back to latest cached date
            latest = stock.last_price_fetch
            if not latest:
                latest = (
                    StockPriceHistory.objects.filter(stock=stock)
                    .order_by("-date")
                    .values_list("date", flat=True)
                    .first()
                )

            if latest and latest >= yesterday:
                continue  # Already up to date

            fetch_from = (latest + timedelta(days=1)) if latest else first_mov_date

            if fetch_from > yesterday:
                continue

            try:
                ticker = yf.Ticker(stock.ticker)
                hist = ticker.history(
                    start=fetch_from.isoformat(),
                    end=(yesterday + timedelta(days=1)).isoformat(),
                )
                currency = ticker.info.get("currency", "EUR")

                rows = []
                for ts, row in hist.iterrows():
                    row_date = ts.date()
                    volume = int(row.get("Volume", 0))
                    if volume == 0:
                        log = DataQualityLog.objects.create(
                            source="yahoo_finance",
                            stock=stock,
                            date=row_date,
                            severity=DataQualityLog.Severity.WARNING,
                            message=f"Skipped price for {stock.ticker}: volume=0",
                            details={
                                "close": round(float(row["Close"]), 4),
                                "open": round(float(row.get("Open", 0)), 4),
                                "high": round(float(row.get("High", 0)), 4),
                                "low": round(float(row.get("Low", 0)), 4),
                                "volume": volume,
                                "currency": currency,
                            },
                        )
                        quality_logs.append(log)
                        continue
                    rows.append(
                        StockPriceHistory(
                            stock=stock,
                            date=row_date,
                            close_price=round(float(row["Close"]), 4),
                            currency=currency,
                        )
                    )

                if rows:
                    StockPriceHistory.objects.bulk_create(rows, ignore_conflicts=True)

                # Mark fetch as complete up to yesterday, even if some rows were skipped
                stock.last_price_fetch = yesterday
                stock.save(update_fields=["last_price_fetch"])
            except Exception as e:
                log = DataQualityLog.objects.create(
                    source="yahoo_finance",
                    stock=stock,
                    date=None,
                    severity=DataQualityLog.Severity.ERROR,
                    message=f"Failed to fetch prices for {stock.ticker}: {e}",
                )
                quality_logs.append(log)
        return quality_logs


def _compute_portfolio_history(stocks, user_ids=None, platform_ids=None):
    """
    Shared logic for computing daily market_value and net_investment across a set of stocks.
    Tracks movements per (stock, platform) so that per-platform aggregates are also correct.
    Returns (all_dates, market_values, net_investments, stock_series, platform_series).
    """
    today = date.today()
    yesterday = today - timedelta(days=1)

    movements_qs = _filter_by_users(
        Movement.objects.filter(
            stock__in=stocks, action__in=["BUY", "SELL"], virtual=False
        ),
        user_ids,
    )
    if platform_ids:
        movements_qs = movements_qs.filter(trading_platform_id__in=platform_ids)

    # Fetch movements including platform id
    all_movements = movements_qs.order_by("date").values(
        "stock_id", "trading_platform_id", "date", "action", "quantity", "unit_value"
    )

    # Build per-(stock, platform) and per-stock movement lists
    movements_by_stock = {}  # for price-history refresh
    sp_movements = {}  # (stock_id, platform_id) -> [movements]
    platform_names_needed = set()  # platform ids seen in movements

    for m in all_movements:
        sid, pid = m["stock_id"], m["trading_platform_id"]
        movements_by_stock.setdefault(sid, []).append(m)
        sp_movements.setdefault((sid, pid), []).append(m)
        platform_names_needed.add(pid)

    StockHistoryView()._refresh_price_history(stocks, movements_by_stock, yesterday)

    first_mov_qs = Movement.objects.filter(stock__in=stocks, virtual=False)
    if platform_ids:
        first_mov_qs = first_mov_qs.filter(trading_platform_id__in=platform_ids)
    first_date = first_mov_qs.aggregate(Min("date"))["date__min"]
    if not first_date:
        return [], [], [], [], [], []

    all_prices = (
        StockPriceHistory.objects.filter(stock__in=stocks, date__gte=first_date)
        .values("stock_id", "date", "close_price", "currency")
        .order_by("date")
    )
    prices_by_stock = {}
    for p in all_prices:
        prices_by_stock.setdefault(p["stock_id"], {})[p["date"]] = (
            float(p["close_price"]),
            p["currency"],
        )

    all_dates = sorted(
        set(d for prices in prices_by_stock.values() for d in prices.keys())
    )
    if not all_dates:
        return [], [], [], [], [], []

    fx_by_stock = {}
    for stock in stocks:
        prices = prices_by_stock.get(stock.id, {})
        if not prices:
            fx_by_stock[stock.id] = 1.0
            continue
        sample_currency = next(iter(prices.values()))[1]
        if sample_currency == "EUR":
            fx_by_stock[stock.id] = 1.0
        else:
            rate = stock.get_exchange_rate_to_eur(sample_currency)
            fx_by_stock[stock.id] = float(rate) if rate else 1.0

    # Per-(stock, platform) movement states
    sp_states = {}
    for key, movs in sp_movements.items():
        it = iter(movs)
        sp_states[key] = {
            "mov_iter": it,
            "current_mov": next(it, None),
            "shares": 0.0,
            "total_bought": 0.0,
            "total_sold": 0.0,
        }

    # Last price per stock (price is stock-level, not platform-level)
    stock_last_price = {stock.id: None for stock in stocks}

    current_values = {}
    for stock in stocks:
        cv = stock.current_value
        if cv is not None:
            current_values[stock.id] = float(cv)

    per_stock_mv = {stock.id: [] for stock in stocks}
    per_stock_ni = {stock.id: [] for stock in stocks}
    per_platform_mv = {pid: [] for pid in platform_names_needed}
    per_platform_ni = {pid: [] for pid in platform_names_needed}
    per_sp_mv = {key: [] for key in sp_movements}
    per_sp_ni = {key: [] for key in sp_movements}

    market_values = []
    net_investments = []
    last_date = all_dates[-1] if all_dates else None

    for d in all_dates:
        is_last = d == last_date

        # Update last known price per stock
        for stock in stocks:
            prices = prices_by_stock.get(stock.id, {})
            if d in prices:
                stock_last_price[stock.id] = prices[d][0]

        stock_totals = {stock.id: [0.0, 0.0] for stock in stocks}  # [mv, ni]
        platform_totals = {pid: [0.0, 0.0] for pid in platform_names_needed}

        for (sid, pid), state in sp_states.items():
            fx = fx_by_stock[sid]

            while state["current_mov"] and state["current_mov"]["date"] <= d:
                m = state["current_mov"]
                qty = float(m["quantity"])
                cost = float(m["unit_value"]) * qty
                if m["action"] == "BUY":
                    state["shares"] += qty
                    state["total_bought"] += cost
                else:
                    state["shares"] -= qty
                    state["total_sold"] += cost
                state["current_mov"] = next(state["mov_iter"], None)

            sp_mv = 0.0
            sp_ni = 0.0
            if state["shares"] > 0:
                if is_last and sid in current_values:
                    sp_mv = state["shares"] * current_values[sid]
                elif stock_last_price[sid] is not None:
                    sp_mv = state["shares"] * stock_last_price[sid] * fx
                else:
                    sp_mv = state["total_bought"] - state["total_sold"]
                sp_ni = state["total_bought"] - state["total_sold"]

            stock_totals[sid][0] += sp_mv
            stock_totals[sid][1] += sp_ni
            platform_totals[pid][0] += sp_mv
            platform_totals[pid][1] += sp_ni
            per_sp_mv[(sid, pid)].append(sp_mv)
            per_sp_ni[(sid, pid)].append(sp_ni)

        total_mv = sum(v[0] for v in stock_totals.values())
        total_ni = sum(v[1] for v in stock_totals.values())
        market_values.append(total_mv)
        net_investments.append(total_ni)

        for sid, (smv, sni) in stock_totals.items():
            per_stock_mv[sid].append(smv)
            per_stock_ni[sid].append(sni)
        for pid, (pmv, pni) in platform_totals.items():
            per_platform_mv[pid].append(pmv)
            per_platform_ni[pid].append(pni)

    stock_series = [
        {
            "id": sid,
            "name": stock.name or stock.ticker,
            "stock_type": stock.stock_type,
            "market_values": per_stock_mv[sid],
            "net_investments": per_stock_ni[sid],
        }
        for stock in stocks
        for sid in [stock.id]
    ]

    # Fetch platform names
    platform_name_map = dict(
        TradingPlatform.objects.filter(id__in=platform_names_needed).values_list(
            "id", "name"
        )
    )
    platform_series = [
        {
            "id": pid,
            "name": platform_name_map.get(pid, str(pid)),
            "market_values": per_platform_mv[pid],
            "net_investments": per_platform_ni[pid],
        }
        for pid in platform_names_needed
    ]

    stock_name_map = {stock.id: (stock.name or stock.ticker) for stock in stocks}
    stock_platform_series = [
        {
            "stock_id": sid,
            "platform_id": pid,
            "name": f"{stock_name_map.get(sid, str(sid))} @ {platform_name_map.get(pid, str(pid))}",
            "market_values": per_sp_mv[(sid, pid)],
            "net_investments": per_sp_ni[(sid, pid)],
        }
        for (sid, pid) in sp_movements
    ]

    return (
        all_dates,
        market_values,
        net_investments,
        stock_series,
        platform_series,
        stock_platform_series,
    )


class PortfolioReturnHistoryView(APIView):
    """
    Returns the overall portfolio gross interest percentage over time as a single line.
    Formula: ((total_market_value - total_net_investment) / total_net_investment) * 100
    """

    def get(self, request):
        user_ids = _parse_user_ids(request)
        platform_ids_param = request.GET.getlist("platform_ids")
        platform_ids = [int(p) for p in platform_ids_param if p.isdigit()] or None

        # Always return all platforms for the dropdown (unfiltered)
        all_platform_qs = (
            _filter_by_users(Movement.objects.filter(virtual=False), user_ids)
            .values("trading_platform_id", "trading_platform__name")
            .distinct()
        )
        platforms = [
            {"id": row["trading_platform_id"], "name": row["trading_platform__name"]}
            for row in all_platform_qs
        ]

        # Filter stocks to those with movements on the selected platforms
        base_movements = _filter_by_users(
            Movement.objects.filter(virtual=False), user_ids
        )
        if platform_ids:
            base_movements = base_movements.filter(trading_platform_id__in=platform_ids)
        stock_ids = base_movements.values_list("stock_id", flat=True).distinct()
        stocks = Stock.objects.filter(id__in=stock_ids, ticker__isnull=False).exclude(
            ticker=""
        )

        (
            all_dates,
            market_values,
            net_investments,
            stock_series,
            platform_series,
            stock_platform_series,
        ) = _compute_portfolio_history(
            stocks, user_ids=user_ids, platform_ids=platform_ids
        )
        if not all_dates:
            return Response(
                {
                    "dates": [],
                    "returns": [],
                    "stocks": [],
                    "platform_series": [],
                    "stock_platform_series": [],
                    "platforms": platforms,
                }
            )

        # Enrich stock_series with all platform_ids for each stock
        platform_qs = (
            _filter_by_users(
                Movement.objects.filter(stock__in=stocks, virtual=False), user_ids
            )
            .values("stock_id", "trading_platform_id")
            .distinct()
        )
        stock_platform_map = {}
        for row in platform_qs:
            stock_platform_map.setdefault(row["stock_id"], set()).add(
                row["trading_platform_id"]
            )

        for s in stock_series:
            s["platform_ids"] = list(stock_platform_map.get(s["id"], []))

        returns = []
        for mv, ni in zip(market_values, net_investments):
            if ni > 0:
                pct = ((mv - ni) / ni) * 100
                returns.append(round(pct, 2))
            else:
                returns.append(0.0)

        return Response(
            {
                "dates": [d.isoformat() for d in all_dates],
                "returns": returns,
                "stocks": stock_series,
                "platform_series": platform_series,
                "stock_platform_series": stock_platform_series,
                "platforms": platforms,
            }
        )


class PortfolioGrossHistoryView(APIView):
    """
    Returns the overall portfolio gross interest value (EUR) over time as a single line.
    Formula: total_market_value - total_net_investment
    """

    def get(self, request):
        user_ids = _parse_user_ids(request)
        platform_ids_param = request.GET.getlist("platform_ids")
        platform_ids = [int(p) for p in platform_ids_param if p.isdigit()] or None

        # Always return all platforms for the dropdown (unfiltered)
        all_platform_qs = (
            _filter_by_users(Movement.objects.filter(virtual=False), user_ids)
            .values("trading_platform_id", "trading_platform__name")
            .distinct()
        )
        platforms = [
            {"id": row["trading_platform_id"], "name": row["trading_platform__name"]}
            for row in all_platform_qs
        ]

        base_movements = _filter_by_users(
            Movement.objects.filter(virtual=False), user_ids
        )
        if platform_ids:
            base_movements = base_movements.filter(trading_platform_id__in=platform_ids)
        stock_ids = base_movements.values_list("stock_id", flat=True).distinct()
        stocks = Stock.objects.filter(id__in=stock_ids, ticker__isnull=False).exclude(
            ticker=""
        )

        (
            all_dates,
            market_values,
            net_investments,
            stock_series,
            platform_series,
            stock_platform_series,
        ) = _compute_portfolio_history(
            stocks, user_ids=user_ids, platform_ids=platform_ids
        )
        if not all_dates:
            return Response(
                {
                    "dates": [],
                    "values": [],
                    "stocks": [],
                    "platform_series": [],
                    "stock_platform_series": [],
                    "platforms": platforms,
                }
            )

        # Enrich stock_series with all platform_ids for each stock
        platform_qs = (
            _filter_by_users(
                Movement.objects.filter(stock__in=stocks, virtual=False), user_ids
            )
            .values("stock_id", "trading_platform_id")
            .distinct()
        )
        stock_platform_map = {}
        for row in platform_qs:
            stock_platform_map.setdefault(row["stock_id"], set()).add(
                row["trading_platform_id"]
            )
        for s in stock_series:
            s["platform_ids"] = list(stock_platform_map.get(s["id"], []))

        values = [round(mv - ni, 2) for mv, ni in zip(market_values, net_investments)]

        return Response(
            {
                "dates": [d.isoformat() for d in all_dates],
                "values": values,
                "stocks": stock_series,
                "platform_series": platform_series,
                "stock_platform_series": stock_platform_series,
                "platforms": platforms,
            }
        )


class WidgetPortfolioReturnView(APIView):
    """
    Slim endpoint for the iOS Scriptable widget. Returns the aggregated
    portfolio return % as a single time series, trimmed to the last N months.
    Numbers match PortfolioReturnHistoryView (same _compute_portfolio_history).
    Query params:
      user_ids — CSV (e.g. "1") or omitted for all users
      months — int, default 12; non-positive or non-numeric for full history
      normalize — "true"/"false" (default false). When true, every day's
        (mv − ni) is divided by the LAST day's net investment instead of
        that day's, matching the "Normalized" toggle on PortfolioReturn.jsx.
    """

    def get(self, request):
        user_ids = _parse_user_ids(request)
        months_param = request.query_params.get("months", "12")
        normalize = request.query_params.get("normalize", "false").lower() == "true"

        base_movements = _filter_by_users(
            Movement.objects.filter(virtual=False), user_ids
        )
        stock_ids = base_movements.values_list("stock_id", flat=True).distinct()
        stocks = Stock.objects.filter(id__in=stock_ids, ticker__isnull=False).exclude(
            ticker=""
        )

        all_dates, market_values, net_investments, _, _, _ = _compute_portfolio_history(
            stocks, user_ids=user_ids
        )

        if not all_dates:
            return Response(
                {"dates": [], "returns": [], "all_time_return": None, "as_of": None}
            )

        try:
            months = int(months_param)
        except (TypeError, ValueError):
            months = None

        if months and months > 0:
            cutoff = all_dates[-1] - relativedelta(months=months)
            start_idx = next(
                (i for i, d in enumerate(all_dates) if d >= cutoff), 0
            )
        else:
            start_idx = 0

        dates = all_dates[start_idx:]
        mvs = market_values[start_idx:]
        nis = net_investments[start_idx:]

        # In normalized mode the denominator is the last day's net investment
        # for every point, so the line shows gain/loss expressed against the
        # current portfolio size (avoids spiky early-day swings on small
        # initial investments).
        last_ni_full = net_investments[-1] if net_investments else 0
        denom = last_ni_full if normalize else None

        returns = []
        for mv, ni in zip(mvs, nis):
            d = denom if normalize else ni
            if d and d > 0:
                returns.append(round(((mv - ni) / d) * 100, 2))
            else:
                returns.append(0.0)

        # All-time return: computed from the full untrimmed history so it stays
        # the same regardless of the chart's `months` window.
        last_mv = market_values[-1]
        last_ni = net_investments[-1]
        all_time_return = (
            round(((last_mv - last_ni) / last_ni) * 100, 2) if last_ni > 0 else 0.0
        )

        return Response(
            {
                "dates": [d.isoformat() for d in dates],
                "returns": returns,
                "all_time_return": all_time_return,
                "as_of": dates[-1].isoformat() if dates else None,
            }
        )


class UsersListView(APIView):
    """Simple list of users with integer IDs for filtering."""

    def get(self, request):
        current_user_id = request.user.id if request.user.is_authenticated else None
        users = User.objects.filter(is_active=True).order_by("first_name")
        return Response(
            {
                "users": [{"id": u.id, "name": u.first_name} for u in users],
                "current_user_id": current_user_id,
            }
        )
