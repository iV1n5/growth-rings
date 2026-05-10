from rest_framework import routers
from nala.viewsets import (
    UserViewSet,
    RegisterViewSet,
    LoginViewSet,
    RefreshViewSet,
    TradingPlatformViewSet,
    StockViewSet,
    SavingsAccountViewSet,
    StockTemplateViewSet,
    MovementViewSet,
    ETFCountryAllocationViewSet,
    ETFSectorAllocationViewSet,
    DataQualityLogViewSet,
    WorldEventViewSet,
    BondViewSet,
    BondPurchaseViewSet,
)

router = routers.SimpleRouter()
# router.register(
#     r"excel_import_download", ExcelBoxImportDetailsViewSet, basename="excel_import"
# )

router.register(r"user", UserViewSet, basename="user")
router.register(r"auth/register", RegisterViewSet, basename="auth-register")
router.register(r"auth/login", LoginViewSet, basename="auth-login")
router.register(r"auth/refresh", RefreshViewSet, basename="auth-refresh")

router.register(r"trading-platforms", TradingPlatformViewSet)
router.register(r"stocks", StockViewSet)
router.register(r"savings-accounts", SavingsAccountViewSet)
router.register(r"stock-templates", StockTemplateViewSet)
router.register(r"movements", MovementViewSet)
router.register(r"etf-country-allocations", ETFCountryAllocationViewSet)
router.register(r"etf-sector-allocations", ETFSectorAllocationViewSet)
router.register(r"data-quality-logs", DataQualityLogViewSet)
router.register(r"world-events", WorldEventViewSet)
router.register(r"bonds", BondViewSet)
router.register(r"bond-purchases", BondPurchaseViewSet)
