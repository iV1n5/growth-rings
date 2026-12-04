from datetime import date
from decimal import Decimal
from unittest.mock import MagicMock, PropertyMock, patch

import pandas as pd
from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIRequestFactory, force_authenticate

from .models import (
    ETFCountryAllocation,
    ETFSectorAllocation,
    Movement,
    Stock,
    TradingPlatform,
    User,
)
from .views import ETFAllocationScaleView
from .viewsets import StockViewSet
from .views.common import _compute_allocation

PRICE = Decimal("100")


@patch.object(Stock, "current_value", new_callable=PropertyMock, return_value=PRICE)
class ComputeAllocationAdditionsTest(TestCase):
    """Recurring-purchase what-if on top of the real holdings (ETF Allocation → Scale)."""

    @classmethod
    def setUpTestData(cls):
        cls.user = User.objects.create_user("Test", "User", password="x")
        platform = TradingPlatform.objects.create(name="Broker")

        # Held: 10 × 100 € = 1000 €
        cls.world = Stock.objects.create(stock_type="ETF", name="World", ticker="WRLD")
        ETFCountryAllocation.objects.create(stock=cls.world, country="United States", percentage=60)
        ETFCountryAllocation.objects.create(stock=cls.world, country="Japan", percentage=40)
        ETFSectorAllocation.objects.create(stock=cls.world, sector="Technology", percentage=100)
        Movement.objects.create(
            date=date(2026, 1, 1), action="BUY", stock=cls.world, trading_platform=platform,
            user=cls.user, quantity=10, unit_value=100,
        )

        # Not held for real: only a virtual buy, which the what-if must ignore
        cls.em = Stock.objects.create(stock_type="ETF", name="EM", ticker="EM")
        ETFCountryAllocation.objects.create(stock=cls.em, country="China", percentage=100)
        ETFSectorAllocation.objects.create(stock=cls.em, sector="Financials", percentage=100)
        Movement.objects.create(
            date=date(2026, 1, 1), action="BUY", stock=cls.em, trading_platform=platform,
            user=cls.user, quantity=50, unit_value=100, virtual=True,
        )

    @staticmethod
    def _pcts(rows, key):
        return {r[key]: r["percentage"] for r in rows}

    def test_without_additions_uses_real_holdings_only(self, _price):
        countries, sectors, _, assets = _compute_allocation(exclude_virtual=True)
        self.assertEqual(self._pcts(countries, "country"), {"United States": 60, "Japan": 40})
        self.assertEqual([(a["name"], a["percentage"]) for a in assets], [("World", 100)])

    def test_additions_are_added_to_holdings_including_stocks_not_held(self, _price):
        countries, sectors, _, assets = _compute_allocation(
            exclude_virtual=True, additions={self.em.id: 1000.0}
        )
        self.assertEqual(
            self._pcts(countries, "country"),
            {"United States": 30, "Japan": 20, "China": 50},
        )
        self.assertEqual(self._pcts(sectors, "sector"), {"Technology": 50, "Financials": 50})
        self.assertEqual({a["name"]: a["value"] for a in assets}, {"World": 1000, "EM": 1000})

    def test_plan_only_ignores_holdings(self, _price):
        countries, _, _, assets = _compute_allocation(
            exclude_virtual=True,
            additions={self.world.id: 300.0, self.em.id: 100.0},
            include_holdings=False,
        )
        self.assertEqual(
            self._pcts(countries, "country"),
            {"United States": 45, "Japan": 30, "China": 25},
        )
        self.assertEqual({a["name"]: a["percentage"] for a in assets}, {"World": 75, "EM": 25})

    def _get(self, query):
        request = APIRequestFactory().get(f"/nala/api/etf-allocation-scale/?{query}")
        force_authenticate(request, self.user)
        return ETFAllocationScaleView.as_view()(request)

    def test_endpoint_parses_additions(self, _price):
        response = self._get(f"user_ids={self.user.id}&add={self.em.id}:600&add={self.em.id}:400&add={self.world.id}:0")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            self._pcts(response.data["countries"], "country"),
            {"United States": 30, "Japan": 20, "China": 50},
        )

    def test_endpoint_plan_only(self, _price):
        response = self._get(f"add={self.world.id}:300&add={self.em.id}:100&plan_only=true")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            {a["name"]: a["percentage"] for a in response.data["assets"]},
            {"World": 75, "EM": 25},
        )

    def test_endpoint_rejects_malformed_additions(self, _price):
        self.assertEqual(self._get("add=abc").status_code, 400)


def _history(volumes):
    """Fake yfinance daily history: one row per volume, ending 2026-11-27."""
    index = pd.date_range(end="2026-11-27", periods=len(volumes), freq="D")
    return pd.DataFrame({"Close": [10.0] * len(volumes), "Volume": volumes}, index=index)


@patch("nala.models.common.yf.Ticker")
@patch.object(Stock, "current_market_value", new_callable=PropertyMock)
class YahooAvailabilityTest(TestCase):
    """Green/red Yahoo Finance badge on the Assets page."""

    def setUp(self):
        cache.clear()
        self.stock = Stock.objects.create(stock_type="ETF", name="World", ticker="WRLD.DE")

    def _mock(self, ticker_cls, price_mock, price, volumes):
        price_mock.return_value = price
        ticker_cls.return_value = MagicMock(history=MagicMock(return_value=_history(volumes)))

    def test_price_and_history_is_available(self, price_mock, ticker_cls):
        self._mock(ticker_cls, price_mock, Decimal("12.5"), [100, 0, 200])
        result = self.stock.check_yahoo_availability()
        self.assertTrue(result["available"])
        self.assertEqual(result["price"], 12.5)
        self.assertEqual(result["last_close_date"], "2026-11-27")

    def test_unknown_ticker(self, price_mock, ticker_cls):
        self._mock(ticker_cls, price_mock, None, [])
        result = self.stock.check_yahoo_availability()
        self.assertFalse(result["available"])
        self.assertIn("not found", result["message"])

    def test_only_zero_volume_history_is_not_available(self, price_mock, ticker_cls):
        # The history charts skip volume=0 rows, so they would draw nothing.
        self._mock(ticker_cls, price_mock, Decimal("12.5"), [0, 0])
        result = self.stock.check_yahoo_availability()
        self.assertTrue(result["quote"])
        self.assertFalse(result["history"])
        self.assertFalse(result["available"])
        self.assertIn("volume=0", result["message"])

    def test_history_without_live_price_is_not_available(self, price_mock, ticker_cls):
        self._mock(ticker_cls, price_mock, None, [100])
        result = self.stock.check_yahoo_availability()
        self.assertTrue(result["history"])
        self.assertFalse(result["available"])

    def test_yahoo_errors_count_as_unavailable(self, price_mock, ticker_cls):
        price_mock.side_effect = Exception("HTTP 404")
        ticker_cls.return_value = MagicMock(history=MagicMock(side_effect=Exception("boom")))
        result = self.stock.check_yahoo_availability()
        self.assertFalse(result["available"])

    def test_no_ticker_skips_yahoo(self, price_mock, ticker_cls):
        self.stock.ticker = ""
        result = self.stock.check_yahoo_availability()
        self.assertFalse(result["available"])
        ticker_cls.assert_not_called()

    def test_result_is_cached_until_refresh(self, price_mock, ticker_cls):
        self._mock(ticker_cls, price_mock, None, [])
        self.assertFalse(self.stock.check_yahoo_availability()["available"])
        self._mock(ticker_cls, price_mock, Decimal("12.5"), [100])
        self.assertFalse(self.stock.check_yahoo_availability()["available"])
        self.assertTrue(self.stock.check_yahoo_availability(refresh=True)["available"])

    def test_endpoint(self, price_mock, ticker_cls):
        self._mock(ticker_cls, price_mock, Decimal("12.5"), [100])
        user = User.objects.create_user("Test", "User", password="x")
        request = APIRequestFactory().get(f"/nala/api/stocks/{self.stock.id}/yahoo-check/?refresh=true")
        force_authenticate(request, user)
        response = StockViewSet.as_view({"get": "yahoo_check"})(request, pk=self.stock.id)
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data["available"])


class XirrTest(TestCase):
    def test_two_flows(self):
        from .views.projection import _xirr

        # 1000 → 1210 over two years is 10 % a year (day count 365.25).
        rate = _xirr([(date(2024, 1, 1), -1000), (date(2026, 1, 1), 1210)])
        self.assertAlmostEqual(rate, 1.21 ** (365.25 / 731) - 1, places=6)

    def test_needs_both_signs(self):
        from .views.projection import _xirr

        self.assertIsNone(_xirr([(date(2024, 1, 1), -1000), (date(2025, 1, 1), -500)]))
        self.assertIsNone(_xirr([]))


@patch("nala.views.projection.StockHistoryView._refresh_price_history", return_value=[])
@patch.object(Stock, "current_value", new_callable=PropertyMock, return_value=Decimal("120"))
class WealthProjectionViewTest(TestCase):
    """Inputs of the Wealth Projection page (the simulation runs in the browser)."""

    @classmethod
    def setUpTestData(cls):
        from dateutil.relativedelta import relativedelta

        from .models import SavingsAccount, StockPriceHistory, StockTemplate

        cls.today = date.today()
        cls.user = User.objects.create_user("Test", "User", password="x")
        other = User.objects.create_user("Other", "User", password="x")
        platform = TradingPlatform.objects.create(name="Broker")
        cls.etf = Stock.objects.create(stock_type="ETF", name="World", ticker="WRLD")

        cls.buy_date = cls.today - relativedelta(years=2)
        cls.sell_date = cls.today - relativedelta(years=1)
        for kwargs in (
            dict(date=cls.buy_date, action="BUY", quantity=10, unit_value=100),
            dict(date=cls.sell_date, action="SELL", quantity=2, unit_value=110),
            # Ignored: virtual, and another user's
            dict(date=cls.sell_date, action="BUY", quantity=50, unit_value=100, virtual=True),
        ):
            Movement.objects.create(stock=cls.etf, trading_platform=platform, user=cls.user, **kwargs)
        Movement.objects.create(
            date=cls.sell_date, action="BUY", stock=cls.etf, trading_platform=platform,
            user=other, quantity=5, unit_value=100,
        )

        # Matured: in at start, out (principal + net interest) at maturity
        cls.matured_start = cls.today - relativedelta(years=3)
        SavingsAccount.objects.create(
            start_date=cls.matured_start, duration_months=24, user=cls.user,
            amount=10000, yearly_interest_percentage=Decimal("0.05"),
        )
        # Active: 1000 € at 4 % gross → 2,96 % net, 12-month term
        SavingsAccount.objects.create(
            start_date=cls.today - relativedelta(months=6), duration_months=12, user=cls.user,
            amount=1000, yearly_interest_percentage=Decimal("0.04"),
        )

        StockTemplate.objects.create(stock=cls.etf, user=cls.user, trading_platform=platform, value=150)

        # 80 daily closes alternating ±1 % → enough for a volatility figure
        StockPriceHistory.objects.bulk_create(
            StockPriceHistory(stock=cls.etf, date=cls.today - relativedelta(days=100 - i),
                              close_price=Decimal("100") if i % 2 else Decimal("101"))
            for i in range(80)
        )

    def _get(self):
        from .views import WealthProjectionView

        request = APIRequestFactory().get(f"/nala/api/wealth-projection/?user_ids={self.user.id}")
        force_authenticate(request, self.user)
        response = WealthProjectionView.as_view()(request)
        self.assertEqual(response.status_code, 200)
        return response.data

    def test_market_class(self, _price, _refresh):
        from .views.projection import _xirr

        etf = next(c for c in self._get()["classes"] if c["type"] == "ETF")
        self.assertAlmostEqual(etf["current_value"], 8 * 120)
        self.assertAlmostEqual(etf["cost_basis"], 1000 - 220)
        expected = _xirr([(self.buy_date, -1000), (self.sell_date, 220), (self.today, 960)])
        self.assertAlmostEqual(etf["historical_return"], round(expected * 100, 2))
        self.assertEqual(etf["saving_plan_monthly"], 150)
        self.assertEqual(etf["tax_on_gains"], 26)
        self.assertGreater(etf["volatility"], 0)

    def test_savings_class_counts_active_accounts_only(self, _price, _refresh):
        savings = next(c for c in self._get()["classes"] if c["type"] == "SAVINGS")
        self.assertEqual(savings["cost_basis"], 1000)
        self.assertGreater(savings["current_value"], 1000)
        self.assertLess(savings["current_value"], 1000 * 1.0296)
        self.assertAlmostEqual(savings["historical_return"], 2.96)
        self.assertEqual(savings["tax_on_gains"], 0)

    def test_monthly_flows_net_out_matured_savings(self, _price, _refresh):
        flows = self._get()["monthly_flows"]
        months, series = flows["months"], flows["series"]
        self.assertEqual(months[0], self.matured_start.strftime("%Y-%m"))
        self.assertEqual(months[-1], self.today.strftime("%Y-%m"))
        self.assertAlmostEqual(sum(series["ETF"]), 1000 - 220)
        maturity = (self.matured_start.replace(day=1).replace(year=self.matured_start.year + 2)).strftime("%Y-%m")
        self.assertAlmostEqual(series["SAVINGS"][months.index(maturity)], -(10000 + 10000 * 0.05 * 2 * 0.74))
