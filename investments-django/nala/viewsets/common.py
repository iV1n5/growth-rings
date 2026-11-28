from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.filters import SearchFilter
from rest_framework.response import Response
from django.db.models import Q
from django.db.models.functions import Cast
from django.db.models import CharField

from nala.models import TradingPlatform, Stock, SavingsAccount, StockTemplate, Movement, ETFCountryAllocation, ETFSectorAllocation, DataQualityLog, WorldEvent, Bond, BondPurchase


class DateSearchFilter(SearchFilter):
    """SearchFilter that also searches date fields by casting them to text."""

    date_search_fields = []

    def filter_queryset(self, request, queryset, view):
        date_fields = getattr(view, "date_search_fields", [])
        if not date_fields:
            return super().filter_queryset(request, queryset, view)

        search_terms = self.get_search_terms(request)
        if not search_terms:
            return super().filter_queryset(request, queryset, view)

        # First apply the normal search filter
        base_qs = super().filter_queryset(request, queryset, view)

        # Then build OR query for date fields
        date_q = Q()
        annotations = {}
        for field in date_fields:
            ann_name = f"{field.replace('__', '_')}_str"
            annotations[ann_name] = Cast(field, output_field=CharField())
            for term in search_terms:
                date_q |= Q(**{f"{ann_name}__icontains": term})

        date_qs = queryset.annotate(**annotations).filter(date_q)

        # Union: rows matching normal search OR date search
        return (base_qs | date_qs).distinct()
from nala.serializers import (
    TradingPlatformSerializer,
    StockSerializer,
    SavingsAccountSerializer,
    StockTemplateSerializer,
    MovementSerializer,
    ETFCountryAllocationSerializer,
    ETFSectorAllocationSerializer,
    DataQualityLogSerializer,
    WorldEventSerializer,
    BondSerializer,
    BondPurchaseSerializer,
)


class TradingPlatformViewSet(viewsets.ModelViewSet):
    queryset = TradingPlatform.objects.all()
    serializer_class = TradingPlatformSerializer

    filter_backends = [SearchFilter]
    search_fields = ["name"]


class StockViewSet(viewsets.ModelViewSet):
    queryset = Stock.objects.all()
    serializer_class = StockSerializer

    filter_backends = [SearchFilter]
    search_fields = ["ticker", "isin", "name", "country", "sector"]

    @action(detail=True, methods=["get"], url_path="yahoo-check")
    def yahoo_check(self, request, pk=None):
        """Whether the asset's ticker works with Yahoo Finance (live price +
        daily history). Its own endpoint, not a serializer field, so the stock
        list — also used by other pages' selects — doesn't wait on it."""
        refresh = request.query_params.get("refresh", "false").lower() == "true"
        return Response(self.get_object().check_yahoo_availability(refresh=refresh))


class SavingsAccountViewSet(viewsets.ModelViewSet):
    queryset = SavingsAccount.objects.select_related("trading_platform", "user").all()
    serializer_class = SavingsAccountSerializer
    filter_backends = [DateSearchFilter]
    search_fields = ["name", "trading_platform__name", "user__first_name"]
    date_search_fields = ["start_date"]

    def get_queryset(self):
        qs = super().get_queryset()
        # List-scoping filters only — see BondPurchaseViewSet: applying the
        # virtual filter to detail ops would 404 a virtual account on
        # delete/edit, since the frontend's DELETE/PATCH carry no query params.
        if self.action != "list":
            return qs
        raw = self.request.query_params.get("user_ids", "")
        if raw:
            try:
                user_ids = [int(x) for x in raw.split(",") if x.strip()]
                qs = qs.filter(user_id__in=user_ids)
            except ValueError:
                pass
        include_virtual = (
            self.request.query_params.get("include_virtual", "false").lower()
            == "true"
        )
        if not include_virtual:
            qs = qs.filter(virtual=False)
        return qs


class StockTemplateViewSet(viewsets.ModelViewSet):
    queryset = StockTemplate.objects.select_related("stock", "user", "trading_platform").all()
    serializer_class = StockTemplateSerializer
    filter_backends = [SearchFilter]
    search_fields = ["stock__name", "stock__ticker", "user__first_name", "trading_platform__name"]

    def get_queryset(self):
        qs = super().get_queryset()
        raw = self.request.query_params.get("user_ids", "")
        if raw:
            try:
                user_ids = [int(x) for x in raw.split(",") if x.strip()]
                qs = qs.filter(user_id__in=user_ids)
            except ValueError:
                pass
        raw_platform = self.request.query_params.get("platform_ids", "")
        if raw_platform:
            try:
                platform_ids = [int(x) for x in raw_platform.split(",") if x.strip()]
                qs = qs.filter(trading_platform_id__in=platform_ids)
            except ValueError:
                pass
        return qs


class ETFCountryAllocationViewSet(viewsets.ModelViewSet):
    queryset = ETFCountryAllocation.objects.all()
    serializer_class = ETFCountryAllocationSerializer
    filter_backends = [SearchFilter]
    search_fields = ["stock__name", "country"]


class ETFSectorAllocationViewSet(viewsets.ModelViewSet):
    queryset = ETFSectorAllocation.objects.all()
    serializer_class = ETFSectorAllocationSerializer
    filter_backends = [SearchFilter]
    search_fields = ["stock__name", "sector"]


class MovementViewSet(viewsets.ModelViewSet):
    queryset = Movement.objects.all().order_by("-date")
    serializer_class = MovementSerializer
    filter_backends = [DateSearchFilter]
    search_fields = ["stock__ticker", "stock__isin", "stock__name", "trading_platform__name", "action", "user__first_name"]
    date_search_fields = ["date"]

    def get_queryset(self):
        qs = super().get_queryset()
        raw = self.request.query_params.get("user_ids", "")
        if raw:
            try:
                user_ids = [int(x) for x in raw.split(",") if x.strip()]
                qs = qs.filter(user_id__in=user_ids)
            except ValueError:
                pass
        virtual = self.request.query_params.get("virtual", "").lower()
        if virtual in ("true", "false"):
            qs = qs.filter(virtual=virtual == "true")
        return qs


class DataQualityLogViewSet(viewsets.ModelViewSet):
    queryset = DataQualityLog.objects.select_related("stock").all()
    serializer_class = DataQualityLogSerializer
    filter_backends = [DateSearchFilter]
    search_fields = ["source", "stock__name", "stock__ticker", "severity", "message"]
    date_search_fields = ["date", "timestamp"]


class WorldEventViewSet(viewsets.ModelViewSet):
    queryset = WorldEvent.objects.all()
    serializer_class = WorldEventSerializer
    filter_backends = [DateSearchFilter]
    search_fields = ["description"]
    date_search_fields = ["date"]


class BondViewSet(viewsets.ModelViewSet):
    queryset = Bond.objects.prefetch_related("coupon_steps").all()
    serializer_class = BondSerializer
    filter_backends = [DateSearchFilter]
    search_fields = ["name", "isin"]
    date_search_fields = ["issue_date", "maturity_date"]


class BondPurchaseViewSet(viewsets.ModelViewSet):
    queryset = BondPurchase.objects.select_related(
        "bond", "trading_platform", "user"
    ).all()
    serializer_class = BondPurchaseSerializer
    filter_backends = [DateSearchFilter]
    search_fields = [
        "bond__name",
        "bond__isin",
        "trading_platform__name",
        "user__first_name",
    ]
    date_search_fields = ["purchase_date", "bond__maturity_date"]

    def get_queryset(self):
        qs = super().get_queryset()
        # These are list-scoping filters only. Applying them to detail
        # operations (retrieve/update/destroy) would 404 any row the filter
        # excludes — e.g. a virtual purchase deleted without include_virtual,
        # since the frontend's DELETE/PATCH carry no query params.
        if self.action != "list":
            return qs
        raw = self.request.query_params.get("user_ids", "")
        if raw:
            try:
                user_ids = [int(x) for x in raw.split(",") if x.strip()]
                qs = qs.filter(user_id__in=user_ids)
            except ValueError:
                pass
        raw_platform = self.request.query_params.get("platform_ids", "")
        if raw_platform:
            try:
                platform_ids = [int(x) for x in raw_platform.split(",") if x.strip()]
                qs = qs.filter(trading_platform_id__in=platform_ids)
            except ValueError:
                pass
        include_virtual = (
            self.request.query_params.get("include_virtual", "false").lower()
            == "true"
        )
        if not include_virtual:
            qs = qs.filter(virtual=False)
        return qs
