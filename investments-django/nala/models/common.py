import yfinance as yf
import requests
from decimal import Decimal
from django.db import models
from django.utils import timezone


class ActionType(models.TextChoices):
    BUY = "BUY", "Buy"
    SELL = "SELL", "Sell"
    DIVIDEND = "DIVIDEND", "Dividend"


class StockType(models.TextChoices):
    STOCK = "STOCK", "Stock"
    ETF = "ETF", "ETF"
    ETC = "ETC", "ETC"


class TradingPlatform(models.Model):
    name = models.CharField(max_length=100)
    logo = models.FileField(upload_to="trading_platform_logos/", null=True, blank=True)


class Stock(models.Model):
    stock_type = models.CharField(max_length=10, choices=StockType.choices)
    ticker = models.CharField(max_length=10, blank=True, null=True)
    isin = models.CharField(max_length=12, blank=True, null=True)
    name = models.CharField(max_length=100, blank=True, null=True)
    description = models.CharField(max_length=255, blank=True, null=True)
    tax_percentage = 0.26

    def get_exchange_rate_to_eur(self, from_currency):
        """Get exchange rate from currency to EUR"""
        if from_currency == "EUR":
            return Decimal("1.0")

        # Free API: https://api.exchangerate-api.com/v4/latest/
        try:
            response = requests.get(
                f"https://api.exchangerate-api.com/v4/latest/{from_currency}", timeout=5
            )
            data = response.json()
            rate = data["rates"]["EUR"]
            return Decimal(str(rate))
        except Exception:
            return None

    @property
    def current_market_value(self):
        """Fetch current market price and convert to EUR"""
        if not self.ticker:
            return None

        stock = yf.Ticker(self.ticker)
        price = stock.info.get("currentPrice") or stock.info.get("regularMarketPrice")
        currency = stock.info.get("currency", "EUR")

        if not price:
            return None

        if currency == "EUR":
            return Decimal(str(price))

        # Convert to EUR
        exchange_rate = self.get_exchange_rate_to_eur(currency)
        if exchange_rate:
            return Decimal(str(price)) * exchange_rate

        # Fallback: return as-is if conversion fails
        return Decimal(str(price))

    @property
    def current_value(self):
        """Calculate current value in EUR based on latest market data or movements"""
        current_market_value = self.current_market_value

        if current_market_value:
            return current_market_value

        latest_movement = self.movement_set.order_by("-date").first()
        if latest_movement:
            return latest_movement.unit_value

        return None


class SavingsAccount(models.Model):
    start_date = models.DateField()
    duration_months = models.IntegerField()
    name = models.CharField(max_length=100)
    trading_platform = models.ForeignKey(
        "TradingPlatform", on_delete=models.CASCADE, blank=True, null=True
    )


class Movement(models.Model):
    date = models.DateField()
    action = models.CharField(max_length=10, choices=ActionType.choices)
    stock = models.ForeignKey("Stock", on_delete=models.CASCADE)
    trading_platform = models.ForeignKey("TradingPlatform", on_delete=models.CASCADE)
    quantity = models.DecimalField(max_digits=15, decimal_places=6)
    unit_value = models.DecimalField(max_digits=15, decimal_places=3)  # -/+
    fee = models.DecimalField(
        max_digits=15, decimal_places=2, blank=True, null=True
    )  # +
