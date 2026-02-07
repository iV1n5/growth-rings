from django.db.models import Sum, Min, F, Q, Value, DecimalField
from django.db.models.functions import Coalesce
from django.utils import timezone
from dateutil.relativedelta import relativedelta
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status
from decimal import Decimal
from ..models import Movement, Stock


class PerformanceView(APIView):
    def get(self, request):
        # Get the by_platform parameter (defaults to True)
        by_platform = request.query_params.get("by_platform", "true").lower() == "true"

        # Get all stocks that have movements
        if by_platform:
            stocks_with_movements = Movement.objects.values(
                "stock", "trading_platform"
            ).distinct()
        else:
            stocks_with_movements = Movement.objects.values("stock").distinct()

        performance_data = []

        for item in stocks_with_movements:
            stock_id = item["stock"]
            platform_id = item.get("trading_platform") if by_platform else None

            # Get stock instance
            try:
                stock = Stock.objects.get(id=stock_id)
            except Stock.DoesNotExist:
                continue

            # Filter movements for this stock (and platform if applicable)
            if by_platform:
                movements = Movement.objects.filter(
                    stock_id=stock_id, trading_platform_id=platform_id
                )
            else:
                movements = Movement.objects.filter(stock_id=stock_id)

            # Calculate sum_bought (sum of quantity * unit_value where action=BUY)
            buy_movements = movements.filter(action="BUY")
            sum_bought = buy_movements.aggregate(
                total=Coalesce(
                    Sum(F("quantity") * F("unit_value")),
                    Value(0, output_field=DecimalField()),
                )
            )["total"]

            # Calculate sum_sold (sum of quantity * unit_value where action=SELL)
            sell_movements = movements.filter(action="SELL")
            sum_sold = sell_movements.aggregate(
                total=Coalesce(
                    Sum(F("quantity") * F("unit_value")),
                    Value(0, output_field=DecimalField()),
                )
            )["total"]

            sum_fees = movements.aggregate(
                total=Coalesce(
                    Sum("fee"),
                    Value(0, output_field=DecimalField()),
                )
            )["total"]

            # Get first date
            first_date = movements.filter(action="BUY").aggregate(first=Min("date"))[
                "first"
            ]

            if not first_date:
                continue

            # Calculate duration in days
            today = timezone.now().date()
            delta = relativedelta(today, first_date)
            duration = f"{delta.years}y {delta.months}m {delta.days}d"

            # Calculate remaining quantity
            quantity_bought = buy_movements.aggregate(
                total=Coalesce(Sum("quantity"), Value(0, output_field=DecimalField()))
            )["total"]

            quantity_sold = sell_movements.aggregate(
                total=Coalesce(Sum("quantity"), Value(0, output_field=DecimalField()))
            )["total"]

            remaining_quantity = quantity_bought - quantity_sold

            # Skip if no remaining quantity
            if remaining_quantity <= 0:
                continue

            # Current unit value (constant for now)
            current_unit_value = stock.current_value

            # Calculate average unit value
            average_unit_value = (
                sum_bought / quantity_bought if quantity_bought > 0 else Decimal("0")
            )

            # Current value gross
            current_value_gross = Decimal(remaining_quantity) * Decimal(
                current_unit_value
            )

            # Interest value gross
            net_investment = sum_bought - sum_sold
            interest_value_gross = current_value_gross - net_investment

            # Interest percentage gross
            interest_percentage_gross = (
                (interest_value_gross / net_investment * 100)
                if net_investment > 0
                else Decimal("0")
            )

            # Tax calculations
            tax_percentage = Decimal(str(stock.tax_percentage))
            tax_value = (
                interest_value_gross * tax_percentage
                if interest_value_gross > 0
                else Decimal("0")
            )

            # Net calculations
            interest_value_neat = interest_value_gross - tax_value - sum_fees
            interest_percentage_neat = (
                (interest_value_neat / net_investment * 100)
                if net_investment > 0
                else Decimal("0")
            )
            current_value_neat = current_value_gross - tax_value - sum_fees

            # Get platform name (if grouping by platform)
            platform_name = ""
            if by_platform:
                platform_name = (
                    movements.first().trading_platform.name if movements.first() else ""
                )

            performance_data.append(
                {
                    "stock_type": stock.stock_type,
                    "stock_name": stock.name or stock.ticker,
                    "stock_ticker": stock.ticker,
                    "platform_name": platform_name,
                    "sum_bought": float(sum_bought),
                    "sum_sold": float(sum_sold),
                    "sum_fees": float(sum_fees),
                    "first_date": first_date,
                    "duration": duration,
                    "current_unit_value": float(current_unit_value),
                    "average_unit_value": float(average_unit_value),
                    "remaining_quantity": float(remaining_quantity),
                    "interest_percentage_gross": float(interest_percentage_gross),
                    "interest_value_gross": float(interest_value_gross),
                    "current_value_gross": float(current_value_gross),
                    "tax_percentage": float(tax_percentage * 100),
                    "tax_value": float(tax_value),
                    "interest_percentage_neat": float(interest_percentage_neat),
                    "interest_value_neat": float(interest_value_neat),
                    "current_value_neat": float(current_value_neat),
                }
            )

        return Response(performance_data, status=status.HTTP_200_OK)
