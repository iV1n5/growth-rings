"""Bond screener API: market bonds ranked by our buy-and-hold net yield, the
sync that refreshes them, adding one to the Bond catalog, and the per-user
preferences store (the screener's remembered filters)."""

from decimal import Decimal, InvalidOperation

from dateutil.relativedelta import relativedelta
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from ..bond_market import (
    catalog_payload,
    country_region,
    coupon_type,
    details_url,
    issuer_country,
    project_market_bond,
    sync_market_bonds,
)
from ..models import Bond, MarketBond, MarketBondSync, UserPreference
from ..serializers import BondSerializer


# Bonds this close to maturity are hidden from the screener: annualising a
# tiny gain over a few weeks gives misleadingly high yields.
MIN_MONTHS_TO_MATURITY = 6


def _f(value):
    return float(value) if value is not None else None


def _sync_info(sync):
    if sync is None:
        return None
    return {
        "started_at": sync.started_at,
        "finished_at": sync.finished_at,
        "success": sync.success,
        "reference_date": sync.reference_date,
        "bonds_count": sync.bonds_count,
        "source": sync.source,
        "message": sync.message,
    }


def _row(mb, proj, in_catalog):
    """One screener row (list + base of the detail payload)."""
    country = issuer_country(mb)
    return {
        "isin": mb.isin,
        "name": mb.description,
        "currency": mb.currency,
        "maturity_date": mb.maturity_date,
        "years_to_maturity": proj["years"] if proj else None,
        "issuer_name": mb.issuer_name,
        "issuer_code": mb.issuer_code,
        "issuer_type": mb.issuer_type,
        "country": country,
        "region": country_region(country),
        "seniority": mb.seniority,
        "min_lot": _f(mb.min_lot),
        "markets": [m for m in mb.markets.split(",") if m],
        "volume_rating": mb.volume_rating,
        "price": _f(mb.price),
        "price_type": mb.price_type,
        "coupon_rate": _f(mb.coupon_rate),
        "coupon_frequency": mb.coupon_frequency,
        "coupon_type": coupon_type(mb),
        "tax_rate": _f(mb.tax_rate),
        "settlement_date": mb.settlement_date,
        "net_yield": proj["yearly_return_net"] if proj else None,
        "net_total_pct": _f(proj["interest_pct_net"]) if proj else None,
        "details_url": details_url(mb),
        "in_catalog": in_catalog,
    }


class BondMarketView(APIView):
    """GET → {last_sync, last_attempt, bonds}. Each bond carries `net_yield`:
    the BondPerformance "Net Yearly %" of buying it today and holding it to
    maturity (coupons not reinvested). Filtering is client-side."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        catalog_isins = set(Bond.objects.values_list("isin", flat=True))
        cutoff = timezone.now().date() + relativedelta(months=MIN_MONTHS_TO_MATURITY)
        bonds = [
            _row(mb, project_market_bond(mb), mb.isin in catalog_isins)
            for mb in MarketBond.objects.filter(maturity_date__gte=cutoff)
        ]
        return Response(
            {
                "last_sync": _sync_info(
                    MarketBondSync.objects.filter(success=True).first()
                ),
                "last_attempt": _sync_info(MarketBondSync.objects.first()),
                "min_months_to_maturity": MIN_MONTHS_TO_MATURITY,
                "bonds": bonds,
            }
        )


def _query_decimal(request, name, upper):
    """Optional positive query parameter (dot decimals), or ValueError."""
    raw = request.query_params.get(name)
    if raw in (None, ""):
        return None
    try:
        value = Decimal(raw)
    except InvalidOperation:
        raise ValueError(f"{name} must be a number")
    if not value.is_finite() or value <= 0 or value > upper:
        raise ValueError(f"{name} must be between 0 and {upper}")
    return value


def _size_purchase(mb, amount, price):
    """How much nominal `amount` buys at `price`: whole minimum lots, each
    costing its clean price plus the accrued interest (rateo). At least one
    lot, flagged when the amount doesn't cover it."""
    lot = mb.min_lot or Decimal("1000")
    accrued_per_nominal = (mb.cf_accrued or 0) / MarketBond.CASHFLOW_NOMINAL
    lot_cost = lot * (price / 100 + accrued_per_nominal)
    lots = int(amount // lot_cost)
    return {
        "amount": float(amount),
        "price": float(price),
        "min_lot": float(lot),
        "lot_cost": float(round(lot_cost, 2)),
        "lots": max(lots, 1),
        "nominal": float(lot * max(lots, 1)),
        "below_min_lot": lots == 0,
    }


class BondMarketDetailView(APIView):
    """GET → one bond for the detail modal: the list row (at the market price)
    plus ratings, issue data and the buy-and-hold projection (same fields as
    BondPerformance).

    ?amount=&price= size the projection: whole minimum lots that `amount`
    buys at `price` (default the market price). Without an amount it's
    CASHFLOW_NOMINAL."""

    permission_classes = [IsAuthenticated]

    def get(self, request, isin):
        mb = get_object_or_404(MarketBond, isin=isin)
        try:
            amount = _query_decimal(request, "amount", Decimal("1e9"))
            price = _query_decimal(request, "price", Decimal("1000"))
        except ValueError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        price = price or mb.price or mb.cf_purchase_price
        sizing = _size_purchase(mb, amount, price) if amount and price else None
        nominal = (
            Decimal(str(sizing["nominal"])) if sizing else MarketBond.CASHFLOW_NOMINAL
        )
        proj = project_market_bond(mb, purchase_price=price, nominal=nominal)
        data = _row(mb, project_market_bond(mb), Bond.objects.filter(isin=isin).exists())
        data.update(
            {
                "rating_sp": mb.rating_sp,
                "rating_moodys": mb.rating_moodys,
                "rating_fitch": mb.rating_fitch,
                "volume": _f(mb.volume),
                "issue_date": mb.issue_date,
                "issue_price": _f(mb.issue_price),
                "redemption_price": _f(mb.redemption_price),
                "reference_date": mb.reference_date,
                "purchase": sizing,
                "purchase_price": _f(price),
                "nominal": float(nominal),
                "coupons_gross": _f(
                    mb.cf_coupons_gross * nominal / MarketBond.CASHFLOW_NOMINAL
                )
                if mb.cf_coupons_gross is not None
                else None,
                "projection": (
                    {k: _f(v) for k, v in proj.items()} if proj else None
                ),
            }
        )
        return Response(data)


class BondMarketSyncView(APIView):
    """POST → download fresh data (a few seconds). 502 with the error message
    if the source can't be read; the previous data is kept."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        sync = sync_market_bonds(user=request.user)
        return Response(
            _sync_info(sync),
            status=status.HTTP_200_OK if sync.success else status.HTTP_502_BAD_GATEWAY,
        )


class BondMarketAddToCatalogView(APIView):
    """POST → create the Bond catalog entry for a market bond (fixed, zero or
    step-up, with the coupon steps derived from the projected coupons)."""

    permission_classes = [IsAuthenticated]

    def post(self, request, isin):
        mb = get_object_or_404(MarketBond, isin=isin)
        existing = Bond.objects.filter(isin=isin).first()
        if existing:
            return Response(
                {
                    "detail": f"{isin} is already in the catalog.",
                    "bond": BondSerializer(existing).data,
                },
                status=status.HTTP_409_CONFLICT,
            )
        try:
            payload = catalog_payload(mb)
        except ValueError as e:
            return Response(
                {"detail": str(e)}, status=status.HTTP_422_UNPROCESSABLE_ENTITY
            )
        serializer = BondSerializer(data=payload)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            serializer.save()
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class UserPreferenceView(APIView):
    """GET/PUT nala/api/preferences/<key>/ — {"key", "value"}; value is any
    JSON the frontend wants to remember for the current user."""

    permission_classes = [IsAuthenticated]

    def get(self, request, key):
        pref = UserPreference.objects.filter(user=request.user, key=key).first()
        return Response({"key": key, "value": pref.value if pref else None})

    def put(self, request, key):
        pref, _ = UserPreference.objects.update_or_create(
            user=request.user, key=key, defaults={"value": request.data.get("value")}
        )
        return Response({"key": key, "value": pref.value})
