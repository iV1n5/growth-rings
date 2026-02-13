from django.urls import path, include
from .views import PerformanceView, SavingsPerformanceView, PortfolioView, BulkInvestView

from .routers import router

app_name = "nala"

urlpatterns = [
    path("api/", include(router.urls)),
    path("api/performance/", PerformanceView.as_view(), name="performance"),
    path("api/savings-performance/", SavingsPerformanceView.as_view(), name="savings-performance"),
    path("api/portfolio/", PortfolioView.as_view(), name="portfolio"),
    path("api/bulk-invest/", BulkInvestView.as_view(), name="bulk-invest"),
]
