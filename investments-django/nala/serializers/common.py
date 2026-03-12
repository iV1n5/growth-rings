from rest_framework import serializers
from nala.models import TradingPlatform, Stock, SavingsAccount, StockTemplate, Movement, ETFCountryAllocation, ETFSectorAllocation, DataQualityLog, WorldEvent


class TradingPlatformSerializer(serializers.ModelSerializer):
    logo = serializers.SerializerMethodField()

    class Meta:
        model = TradingPlatform
        fields = "__all__"

    def get_logo(self, obj):
        if obj.logo:
            request = self.context.get("request")
            if request:
                return request.build_absolute_uri(obj.logo.url)
            return obj.logo.url
        return None


class StockSerializer(serializers.ModelSerializer):
    current_market_value = serializers.DecimalField(
        max_digits=15, decimal_places=3, read_only=True
    )

    class Meta:
        model = Stock
        fields = "__all__"


class SavingsAccountSerializer(serializers.ModelSerializer):
    trading_platform_name = serializers.CharField(
        source="trading_platform.name", read_only=True
    )
    user_name = serializers.CharField(source="user.first_name", read_only=True, default="")

    class Meta:
        model = SavingsAccount
        fields = "__all__"


class StockTemplateSerializer(serializers.ModelSerializer):
    stock_name = serializers.CharField(source="stock.name", read_only=True)
    stock_ticker = serializers.CharField(source="stock.ticker", read_only=True)
    user_name = serializers.CharField(source="user.first_name", read_only=True, default="")
    trading_platform_name = serializers.CharField(source="trading_platform.name", read_only=True)
    current_market_value = serializers.DecimalField(
        source="stock.current_market_value", max_digits=15, decimal_places=3, read_only=True
    )

    class Meta:
        model = StockTemplate
        fields = "__all__"


class ETFCountryAllocationSerializer(serializers.ModelSerializer):
    stock_name = serializers.CharField(source="stock.name", read_only=True)

    class Meta:
        model = ETFCountryAllocation
        fields = "__all__"


class ETFSectorAllocationSerializer(serializers.ModelSerializer):
    stock_name = serializers.CharField(source="stock.name", read_only=True)

    class Meta:
        model = ETFSectorAllocation
        fields = "__all__"


class DataQualityLogSerializer(serializers.ModelSerializer):
    stock_name = serializers.CharField(source="stock.name", read_only=True, default="")
    stock_ticker = serializers.CharField(source="stock.ticker", read_only=True, default="")

    class Meta:
        model = DataQualityLog
        fields = "__all__"


class MovementSerializer(serializers.ModelSerializer):
    stock_name = serializers.CharField(source="stock.name", read_only=True)
    stock_ticker = serializers.CharField(source="stock.ticker", read_only=True)
    trading_platform_name = serializers.CharField(
        source="trading_platform.name", read_only=True
    )
    user_name = serializers.CharField(source="user.first_name", read_only=True, default="")

    class Meta:
        model = Movement
        fields = "__all__"


class WorldEventSerializer(serializers.ModelSerializer):
    class Meta:
        model = WorldEvent
        fields = "__all__"
