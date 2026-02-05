from django.urls import path, include

from .routers import router

app_name = "nala"

urlpatterns = [
    path("api/", include(router.urls)),
    # path(
    #     "api/raw-material-product-overview/",
    #     raw_material_product_overview,
    #     name="raw_material_product_overview",
    # ),
]
