from rest_framework import viewsets
from rest_framework.filters import SearchFilter

from nala.models import TradingPlatform, Stock, SavingsAccount, Movement, ETFCountryAllocation, ETFSectorAllocation
from nala.serializers import (
    TradingPlatformSerializer,
    StockSerializer,
    SavingsAccountSerializer,
    MovementSerializer,
    ETFCountryAllocationSerializer,
    ETFSectorAllocationSerializer,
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
    search_fields = ["ticker", "isin", "name"]


class SavingsAccountViewSet(viewsets.ModelViewSet):
    queryset = SavingsAccount.objects.all()
    serializer_class = SavingsAccountSerializer
    filter_backends = [SearchFilter]
    search_fields = ["name"]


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
    filter_backends = [SearchFilter]
    search_fields = ["stock__ticker", "stock__isin", "trading_platform__name"]
