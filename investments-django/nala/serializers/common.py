from rest_framework import serializers
from nala.models import TradingPlatform, Stock, SavingsAccount, StockTemplate, Movement, ETFCountryAllocation, ETFSectorAllocation, DataQualityLog, WorldEvent, Bond, BondPurchase, BondCouponStep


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


class BondCouponStepSerializer(serializers.ModelSerializer):
    class Meta:
        model = BondCouponStep
        # `id` is read-only (auto pk); on update we delete-and-recreate the
        # children, so the client never needs to send ids back. `ordinal` is
        # server-assigned from list order (see _sync_steps), so it's read-only
        # too — the client just sends periods + coupon_rate in order.
        fields = ["id", "ordinal", "periods", "coupon_rate"]
        read_only_fields = ["ordinal"]


class BondSerializer(serializers.ModelSerializer):
    coupon_steps = BondCouponStepSerializer(many=True, required=False)

    class Meta:
        model = Bond
        fields = "__all__"

    def validate(self, attrs):
        # A step-up bond pays coupons that change over time, so it must have a
        # coupon frequency — it can't be zero-coupon. Resolve the effective
        # values across create / partial update (e.g. the schedule modal sends
        # is_step_up but not frequency).
        is_step_up = attrs.get(
            "is_step_up", getattr(self.instance, "is_step_up", False)
        )
        if "coupon_frequency" in attrs:
            freq = attrs["coupon_frequency"]
        elif self.instance is not None:
            freq = self.instance.coupon_frequency
        else:
            freq = Bond._meta.get_field("coupon_frequency").default
        if is_step_up and not freq:
            raise serializers.ValidationError(
                {
                    "coupon_frequency": (
                        "A step-up bond pays coupons and cannot be "
                        "zero-coupon — choose a coupon frequency."
                    )
                }
            )
        return attrs

    def create(self, validated_data):
        steps = validated_data.pop("coupon_steps", [])
        bond = Bond.objects.create(**validated_data)
        self._sync_steps(bond, steps)
        return bond

    def update(self, instance, validated_data):
        # `coupon_steps` absent → leave existing steps untouched; present (even
        # empty) → replace the whole set.
        steps = validated_data.pop("coupon_steps", None)
        for attr, value in validated_data.items():
            setattr(instance, attr, value)
        instance.save()
        if steps is not None:
            self._sync_steps(instance, steps, replace=True)
        return instance

    @staticmethod
    def _sync_steps(bond, steps, replace=False):
        if replace:
            bond.coupon_steps.all().delete()
        for idx, step in enumerate(steps, start=1):
            # Re-number ordinals from the incoming order so the schedule is
            # always 1..N and gapless, regardless of what the client sent.
            step = {**step, "ordinal": idx}
            BondCouponStep.objects.create(bond=bond, **step)


class BondPurchaseSerializer(serializers.ModelSerializer):
    bond_name = serializers.CharField(source="bond.name", read_only=True)
    bond_isin = serializers.CharField(source="bond.isin", read_only=True)
    bond_maturity_date = serializers.DateField(
        source="bond.maturity_date", read_only=True
    )
    bond_coupon_rate = serializers.DecimalField(
        source="bond.coupon_rate", max_digits=6, decimal_places=4, read_only=True
    )
    bond_coupon_frequency = serializers.IntegerField(
        source="bond.coupon_frequency", read_only=True
    )
    trading_platform_name = serializers.CharField(
        source="trading_platform.name", read_only=True
    )
    user_name = serializers.CharField(
        source="user.first_name", read_only=True, default=""
    )
    coupon_amount_gross = serializers.DecimalField(
        max_digits=15, decimal_places=4, read_only=True
    )
    coupon_amount_net = serializers.DecimalField(
        max_digits=15, decimal_places=4, read_only=True
    )
    cash_paid_clean = serializers.DecimalField(
        max_digits=15, decimal_places=2, read_only=True
    )
    total_invested = serializers.DecimalField(
        max_digits=15, decimal_places=2, read_only=True
    )
    redemption_value = serializers.DecimalField(
        max_digits=15, decimal_places=2, read_only=True
    )

    class Meta:
        model = BondPurchase
        fields = "__all__"
