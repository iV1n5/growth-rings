from django.urls import path, include
from .views import PerformanceView

from .routers import router

app_name = "nala"

urlpatterns = [
    path("api/", include(router.urls)),
    path("api/performance/", PerformanceView.as_view(), name="performance"),
]
