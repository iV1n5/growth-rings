from django.urls import path, include
from .views import PerformanceView, SavingsPerformanceView, BondPerformanceView, PortfolioView, BulkInvestView, ETFAllocationView, ETFAllocationScaleView, SyncETFAllocationsView, StockHistoryView, PortfolioReturnHistoryView, PortfolioGrossHistoryView, UsersListView, WidgetPortfolioReturnView, BondMarketView, BondMarketDetailView, BondMarketSyncView, BondMarketAddToCatalogView, UserPreferenceView, WealthProjectionView

from .routers import router

app_name = "nala"

urlpatterns = [
    path("api/", include(router.urls)),
    path("api/performance/", PerformanceView.as_view(), name="performance"),
    path("api/savings-performance/", SavingsPerformanceView.as_view(), name="savings-performance"),
    path("api/bond-performance/", BondPerformanceView.as_view(), name="bond-performance"),
    path("api/portfolio/", PortfolioView.as_view(), name="portfolio"),
    path("api/bulk-invest/", BulkInvestView.as_view(), name="bulk-invest"),
    path("api/etf-allocation/", ETFAllocationView.as_view(), name="etf-allocation"),
    path("api/etf-allocation-scale/", ETFAllocationScaleView.as_view(), name="etf-allocation-scale"),
    path("api/sync-etf-allocations/", SyncETFAllocationsView.as_view(), name="sync-etf-allocations"),
    path("api/stock-history/", StockHistoryView.as_view(), name="stock-history"),
    path("api/portfolio-return-history/", PortfolioReturnHistoryView.as_view(), name="portfolio-return-history"),
    path("api/portfolio-gross-history/", PortfolioGrossHistoryView.as_view(), name="portfolio-gross-history"),
    path("api/wealth-projection/", WealthProjectionView.as_view(), name="wealth-projection"),
    path("api/users-list/", UsersListView.as_view(), name="users-list"),
    path("api/widget/portfolio-return/", WidgetPortfolioReturnView.as_view(), name="widget-portfolio-return"),
    path("api/bond-market/", BondMarketView.as_view(), name="bond-market"),
    path("api/bond-market/sync/", BondMarketSyncView.as_view(), name="bond-market-sync"),
    path("api/bond-market/<str:isin>/", BondMarketDetailView.as_view(), name="bond-market-detail"),
    path("api/bond-market/<str:isin>/add-to-catalog/", BondMarketAddToCatalogView.as_view(), name="bond-market-add-to-catalog"),
    path("api/preferences/<slug:key>/", UserPreferenceView.as_view(), name="user-preference"),
]
