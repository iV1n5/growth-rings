from datetime import date
from decimal import Decimal
from unittest.mock import MagicMock, PropertyMock, patch

import pandas as pd
from django.core.cache import cache
from django.test import SimpleTestCase, TestCase
from rest_framework.test import APIRequestFactory, force_authenticate

from .models import (
    ETFCountryAllocation,
    ETFSectorAllocation,
    Movement,
    Stock,
    TradingPlatform,
    User,
)
from .bond_math import project_bond_purchase
from .urls import urlpatterns
from .views import ETFAllocationScaleView
from .viewsets import LoginViewSet, RefreshViewSet, StockViewSet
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


def _hourly_bars(start, closes, volumes=None, tz="Europe/Berlin"):
    """Fake yfinance 1h history: one bar per close from `start` (exchange time)."""
    index = pd.date_range(start=start, periods=len(closes), freq="h", tz=tz)
    volumes = volumes or [100] * len(closes)
    return pd.DataFrame({"Close": closes, "Volume": volumes}, index=index)


@patch("nala.price_history.yf.Ticker")
class IntradayRefreshTest(TestCase):
    """Hourly prices for the 1M/3M chart ranges (nala/price_history.py)."""

    def setUp(self):
        from datetime import datetime, timezone as tz

        self.now = datetime(2026, 12, 4, 12, 0, tzinfo=tz.utc)
        self.stock = Stock.objects.create(stock_type="ETF", name="World", ticker="WRLD.DE")
        self.held = {self.stock.id: [{"date": date(2026, 1, 5), "action": "BUY", "quantity": 10}]}

    def _mock(self, ticker_cls, bars):
        ticker_cls.return_value = MagicMock(
            history=MagicMock(return_value=bars), history_metadata={"currency": "EUR"}
        )

    def _stored(self):
        from .models import StockIntradayPrice

        return [
            (row.timestamp.strftime("%m-%d %H:%M"), float(row.close_price))
            for row in StockIntradayPrice.objects.filter(stock=self.stock)
        ]

    def test_stores_utc_bars_then_throttles_then_replaces_partial_bar(self, ticker_cls):
        from datetime import datetime, timedelta, timezone as tz

        from .models import StockIntradayPrice
        from .price_history import refresh_intraday_prices

        # 09:00 Berlin = 08:00 UTC; a NaN close is dropped, a volume=0 bar kept
        self._mock(ticker_cls, _hourly_bars("2026-12-04 09:00", [10.0, float("nan"), 10.2, 10.3], [100, 50, 0, 20]))
        refresh_intraday_prices([self.stock], self.held, self.now)
        ticker_cls.return_value.history.assert_called_once_with(start="2026-08-26", interval="1h")
        self.assertEqual(self._stored(), [("12-04 08:00", 10.0), ("12-04 10:00", 10.2), ("12-04 11:00", 10.3)])
        self.stock.refresh_from_db()
        self.assertEqual(self.stock.last_intraday_fetch, self.now)

        # Within 30 minutes Yahoo is not asked again
        ticker_cls.reset_mock()
        refresh_intraday_prices([self.stock], self.held, self.now + timedelta(minutes=10))
        ticker_cls.assert_not_called()

        # Later: from the day of the last bar, whose partial close is replaced;
        # rows older than the window are dropped
        StockIntradayPrice.objects.create(
            stock=self.stock, timestamp=datetime(2026, 8, 1, 8, tzinfo=tz.utc), close_price=9
        )
        self._mock(ticker_cls, _hourly_bars("2026-12-04 09:00", [10.0, 10.1, 10.2, 10.35, 10.4]))
        refresh_intraday_prices([self.stock], self.held, self.now + timedelta(minutes=31))
        ticker_cls.return_value.history.assert_called_once_with(start="2026-12-04", interval="1h")
        self.assertEqual(
            self._stored(),
            [("12-04 08:00", 10.0), ("12-04 09:00", 10.1), ("12-04 10:00", 10.2), ("12-04 11:00", 10.35), ("12-04 12:00", 10.4)],
        )

    def test_skips_positions_closed_before_the_window(self, ticker_cls):
        from .price_history import refresh_intraday_prices

        closed = {self.stock.id: [
            {"date": date(2026, 1, 5), "action": "BUY", "quantity": 10},
            {"date": date(2026, 3, 2), "action": "SELL", "quantity": 10},
        ]}
        refresh_intraday_prices([self.stock], closed, self.now)
        ticker_cls.assert_not_called()

    def test_failure_is_logged_and_throttled(self, ticker_cls):
        from .models import DataQualityLog
        from .price_history import refresh_intraday_prices

        ticker_cls.return_value = MagicMock(history=MagicMock(side_effect=RuntimeError("boom")))
        logs = refresh_intraday_prices([self.stock], self.held, self.now)
        self.assertEqual([log.severity for log in logs], [DataQualityLog.Severity.ERROR])
        self.stock.refresh_from_db()
        self.assertEqual(self.stock.last_intraday_fetch, self.now)


@patch("nala.price_history.refresh_intraday_prices", return_value=[])
@patch("nala.views.common.StockHistoryView._refresh_price_history", return_value=[])
@patch.object(Stock, "current_value", new_callable=PropertyMock, return_value=Decimal("20"))
class HourlyHistoryTest(TestCase):
    """`?resolution=hourly` on the history views: movements replayed over hourly points."""

    @classmethod
    def setUpTestData(cls):
        from datetime import datetime, time, timedelta, timezone as tz

        from .models import StockIntradayPrice, StockPriceHistory

        today = date.today()
        cls.d1, cls.d2 = today - timedelta(days=10), today - timedelta(days=9)
        at = lambda d, h, m=0: datetime.combine(d, time(h, m), tzinfo=tz.utc)  # noqa: E731
        cls.user = User.objects.create_user("Test", "User", password="x")
        platform = TradingPlatform.objects.create(name="Broker")
        cls.a = Stock.objects.create(stock_type="ETF", name="A", ticker="AAA.DE")  # hourly bars
        cls.c = Stock.objects.create(stock_type="STOCK", name="C", ticker="CCC")  # one bar, at :30
        cls.b = Stock.objects.create(stock_type="ETF", name="B", ticker="BBB.MI")  # daily closes only
        long_ago = today - timedelta(days=200)
        for stock, day, qty, price in ((cls.a, long_ago, 10, 9), (cls.c, long_ago, 2, 50), (cls.b, cls.d2, 5, 30)):
            Movement.objects.create(
                date=day, action="BUY", stock=stock, trading_platform=platform,
                user=cls.user, quantity=qty, unit_value=price,
            )
        for stock, day, close in (
            (cls.a, cls.d1 - timedelta(days=1), 11), (cls.c, cls.d1 - timedelta(days=1), 60),
            (cls.b, cls.d1, 31), (cls.b, cls.d2, 32),
        ):
            StockPriceHistory.objects.create(stock=stock, date=day, close_price=close)
        for stock, ts, close in (
            (cls.a, at(cls.d1, 8), 12), (cls.a, at(cls.d1, 9), 12.5),
            (cls.a, at(cls.d2, 8), 13), (cls.a, at(cls.d2, 9), 13.5),
            (cls.c, at(cls.d1, 9, 30), 61),
        ):
            StockIntradayPrice.objects.create(stock=stock, timestamp=ts, close_price=close)

    def _history(self, hourly=True):
        from .views.common import _compute_portfolio_history

        stocks = Stock.objects.filter(id__in=[self.a.id, self.b.id, self.c.id])
        return _compute_portfolio_history(stocks, hourly=hourly)

    def test_replays_movements_over_hourly_points(self, *_):
        from .price_history import format_point

        dates, market_values, net_investments, stock_series, _, _ = self._history()
        self.assertEqual(
            [format_point(d) for d in dates],
            [f"{self.d1}T08:00Z", f"{self.d1}T09:00Z", f"{self.d2}T08:00Z", f"{self.d2}T09:00Z"],
        )
        by_name = {s["name"]: s["market_values"] for s in stock_series}
        # C has no bar at 08:00 on d1: priced at its last daily close before the window
        self.assertEqual(by_name["C"], [120, 122, 122, 40])
        self.assertEqual(by_name["A"], [120, 125, 130, 200])
        # B is bought on d2 (from its first point) and has no hourly bars: daily close
        self.assertEqual(by_name["B"], [0, 0, 160, 100])
        # The last point is the live price (20 for all)
        self.assertEqual(market_values, [240, 247, 412, 340])
        self.assertEqual(net_investments, [190, 190, 340, 340])

    def test_falls_back_to_daily_without_hourly_bars(self, *_):
        from .models import StockIntradayPrice

        StockIntradayPrice.objects.all().delete()
        dates, *_rest = self._history()
        self.assertTrue(all(type(d) is date for d in dates))
        self.assertEqual(dates[-1], self.d2)

    def test_view_returns_utc_timestamps(self, *_):
        from .views.common import PortfolioGrossHistoryView

        request = APIRequestFactory().get("/nala/api/portfolio-gross-history/?resolution=hourly")
        force_authenticate(request, user=self.user)
        data = PortfolioGrossHistoryView.as_view()(request).data
        self.assertEqual(data["dates"][0], f"{self.d1}T08:00Z")
        self.assertEqual(data["values"], [50, 57, 72, 0])


@patch("nala.views.common.yf.Ticker")
class DailyNanCloseTest(TestCase):
    """Yahoo lists the last session with a NaN close until it settles it."""

    def setUp(self):
        cache.clear()
        self.stock = Stock.objects.create(stock_type="ETF", name="World", ticker="WRLD.DE")
        self.movements = {self.stock.id: [{"date": date(2026, 12, 1)}]}

    def _refresh(self, ticker_cls, closes, start="2026-12-01"):
        from .views.common import StockHistoryView

        index = pd.date_range(start=start, periods=len(closes), freq="D", tz="Europe/Berlin")
        ticker_cls.return_value = MagicMock(
            history=MagicMock(return_value=pd.DataFrame({"Close": closes, "Volume": [10] * len(closes)}, index=index)),
            info={"currency": "EUR"},
        )
        return StockHistoryView()._refresh_price_history([self.stock], self.movements, date(2026, 12, 4))

    def _dates(self):
        from .models import StockPriceHistory

        return [d.day for d in StockPriceHistory.objects.filter(stock=self.stock).values_list("date", flat=True)]

    def test_keeps_the_other_rows_and_retries_the_nan_day(self, ticker_cls):
        self._refresh(ticker_cls, [10.0, 10.1, 10.2, float("nan")])
        self.assertEqual(self._dates(), [1, 2, 3])
        self.stock.refresh_from_db()
        self.assertEqual(self.stock.last_price_fetch, date(2026, 12, 3))

        # Asked again at most once an hour
        ticker_cls.reset_mock()
        self._refresh(ticker_cls, [10.3], start="2026-12-04")
        ticker_cls.assert_not_called()

        cache.clear()
        self._refresh(ticker_cls, [10.3], start="2026-12-04")
        self.assertEqual(self._dates(), [1, 2, 3, 4])
        self.stock.refresh_from_db()
        self.assertEqual(self.stock.last_price_fetch, date(2026, 12, 4))

    def test_skips_an_old_nan_for_good(self, ticker_cls):
        self.movements = {self.stock.id: [{"date": date(2026, 11, 20)}]}
        logs = self._refresh(ticker_cls, [float("nan")] + [10.0] * 14, start="2026-11-20")
        self.assertEqual([log.message for log in logs], ["Skipped price for WRLD.DE: close is NaN"])
        self.stock.refresh_from_db()
        self.assertEqual(self.stock.last_price_fetch, date(2026, 12, 4))


class BondCommissionTaxTest(SimpleTestCase):
    """The commission is part of the fiscal cost: it lowers the capital gain.

    Example: a zero-coupon OAT (FR0014007L00, 10.000 nominal at 80,00
    settled 01/12/2026, commission 10,00).
    """

    def project(self, **overrides):
        kwargs = dict(
            purchase_date=date(2026, 12, 1),
            maturity_date=date(2032, 5, 25),
            purchase_price=Decimal("80"),
            nominal=Decimal("10000"),
            accrued=Decimal("0"),
            commission=Decimal("10"),
            coupons_gross=Decimal("0"),
            tax_rate=Decimal("0.125"),
            issue_date=date(2021, 5, 25),
            issue_price=Decimal("96.98"),
            redemption_price=Decimal("100"),
        )
        kwargs.update(overrides)
        return project_bond_purchase(**kwargs)

    def test_total_tax_is_on_gain_net_of_commission(self):
        proj = self.project()
        # 12,5% × (10.000 − 8.000 − 10), however OID and gain are split.
        self.assertAlmostEqual(proj["tax_value"], Decimal("248.75"), places=6)
        self.assertAlmostEqual(
            proj["interest_value_net"], Decimal("1741.25"), places=6
        )

    def test_commission_does_not_touch_the_oid(self):
        proj = self.project()
        self.assertEqual(round(proj["disaggio_credit"], 2), Decimal("18.94"))
        self.assertEqual(round(proj["disaggio_debit"], 2), Decimal("37.75"))
        self.assertEqual(
            proj["tax_on_disaggio"],
            self.project(commission=Decimal("0"))["tax_on_disaggio"],
        )

    def test_no_capital_gain_tax_above_par(self):
        # Bought above par: the commission only widens a loss, no tax.
        proj = self.project(
            purchase_price=Decimal("100.17"), issue_date=None, issue_price=Decimal("100")
        )
        self.assertEqual(proj["tax_on_capital"], 0)


class AnonymousAccessTest(TestCase):
    """Without a token nothing but the login (and its refresh) may answer."""

    PUBLIC = (LoginViewSet, RefreshViewSet)

    def _endpoints(self, patterns):
        for pattern in patterns:
            if hasattr(pattern, "url_patterns"):
                yield from self._endpoints(pattern.url_patterns)
            else:
                yield pattern

    def test_every_endpoint_requires_login(self):
        factory = APIRequestFactory()
        checked = 0
        for pattern in self._endpoints(urlpatterns):
            view = pattern.callback
            if view.cls in self.PUBLIC:
                continue
            # `actions` (viewsets only) is copied: DRF adds "head" to it on the fly
            methods = list(getattr(view, "actions", None) or ()) or [
                m for m in ("get", "post", "put", "patch", "delete") if hasattr(view.cls, m)
            ]
            kwargs = dict.fromkeys(pattern.pattern.regex.groupindex, "1")
            for method in methods:
                with self.subTest(url=str(pattern.pattern), method=method):
                    response = view(getattr(factory, method)("/"), **kwargs)
                    self.assertEqual(response.status_code, 401)
                    checked += 1
        self.assertGreater(checked, 50)
