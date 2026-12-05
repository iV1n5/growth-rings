"""Price points behind the history charts (StockHistoryView, PortfolioReturn/GrossHistoryView).

Daily closes (StockPriceHistory) cover the whole history. For the short chart
ranges the views can be asked for hourly points instead (`?resolution=hourly`):
Yahoo's 1h bars, kept in StockIntradayPrice for the last INTRADAY_DAYS only.
The frontend asks for them on the 1M and 3M ranges; from 6M on, daily closes
already give the chart enough points.
"""

from dataclasses import dataclass, field
from datetime import datetime, time, timedelta, timezone as dt_timezone

import yfinance as yf
from django.db import transaction
from django.utils import timezone

from .models import DataQualityLog, StockIntradayPrice, StockPriceHistory

INTRADAY_DAYS = 100  # the 3M range, plus a margin
# Finer bars add little: illiquid ETFs only print a few trades a day, and 5m/30m
# bars are only kept by Yahoo for 60 days.
INTRADAY_INTERVAL = "1h"
INTRADAY_REFRESH = timedelta(minutes=30)  # the last point is the live price anyway


def wants_hourly(request):
    return request.GET.get("resolution") == "hourly"


def format_point(point):
    """A timeline point as the API returns it: "YYYY-MM-DD", or "YYYY-MM-DDTHH:MMZ" (UTC) when hourly."""
    if isinstance(point, datetime):
        return point.astimezone(dt_timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
    return point.isoformat()


def _window_start(now):
    """Midnight (UTC) INTRADAY_DAYS ago: hourly prices are kept and served from here."""
    day = (now - timedelta(days=INTRADAY_DAYS)).date()
    return datetime.combine(day, time.min, tzinfo=dt_timezone.utc)


def _held_since(movements, since):
    """True if the position (BUY/SELL movements, by date) was open at some point on or after `since`."""
    if not movements:
        return False
    if movements[-1]["date"] >= since:
        return True
    shares = sum(
        float(m["quantity"]) * (1 if m["action"] == "BUY" else -1) for m in movements
    )
    return shares > 1e-9


def refresh_intraday_prices(stocks, movements_by_stock, now=None):
    """Bring StockIntradayPrice up to date for the stocks held within the window.

    Each stock is asked to Yahoo at most once per INTRADAY_REFRESH. A refresh
    downloads again from the day of the last stored bar, so the bar that was
    still in progress at the previous fetch gets its final close. All volume=0
    bars are kept, unlike the daily ones: on illiquid ETFs they are 10-25 % of
    the hourly bars and their prices are as clean as the others.
    Returns the DataQualityLog rows created.
    """
    now = now or timezone.now()
    window_start = _window_start(now)
    logs = []
    refreshed = False
    for stock in stocks:
        if not _held_since(movements_by_stock.get(stock.id, []), window_start.date()):
            continue
        if stock.last_intraday_fetch and now - stock.last_intraday_fetch < INTRADAY_REFRESH:
            continue
        refreshed = True

        last = (
            StockIntradayPrice.objects.filter(stock=stock, timestamp__gte=window_start)
            .order_by("-timestamp")
            .values_list("timestamp", flat=True)
            .first()
        )
        fetch_from = last.date() if last else window_start.date()
        try:
            ticker = yf.Ticker(stock.ticker)
            hist = ticker.history(start=fetch_from.isoformat(), interval=INTRADAY_INTERVAL)
            meta = ticker.history_metadata
            currency = (meta.get("currency") if isinstance(meta, dict) else None) or "EUR"

            bars = {}
            if not hist.empty:
                for ts, close in hist["Close"].dropna().items():
                    ts = ts.tz_localize("UTC") if ts.tzinfo is None else ts.tz_convert("UTC")
                    bars[ts.to_pydatetime()] = close
            rows = [
                StockIntradayPrice(
                    stock=stock,
                    timestamp=ts,
                    close_price=round(float(close), 4),
                    currency=currency,
                )
                for ts, close in sorted(bars.items())
            ]
            with transaction.atomic():
                if rows:
                    StockIntradayPrice.objects.filter(
                        stock=stock, timestamp__gte=rows[0].timestamp
                    ).delete()
                    StockIntradayPrice.objects.bulk_create(rows)
                stock.last_intraday_fetch = now
                stock.save(update_fields=["last_intraday_fetch"])
        except Exception as e:
            logs.append(
                DataQualityLog.objects.create(
                    source="yahoo_finance",
                    stock=stock,
                    date=None,
                    severity=DataQualityLog.Severity.ERROR,
                    message=f"Failed to fetch hourly prices for {stock.ticker}: {e}",
                )
            )
            # Try again at the next refresh slot, not on every request
            stock.last_intraday_fetch = now
            stock.save(update_fields=["last_intraday_fetch"])

    if refreshed:
        StockIntradayPrice.objects.filter(timestamp__lt=window_start).delete()
    return logs


@dataclass
class PriceTimeline:
    points: list  # sorted dates, or UTC datetimes when hourly
    prices: dict  # stock_id -> {point: (close, currency)}
    hourly: bool = False
    seed: dict = field(default_factory=dict)  # stock_id -> last close before the first point
    logs: list = field(default_factory=list)  # DataQualityLog rows from the hourly refresh

    def day(self, point):
        """The calendar day of a point: movements (dated by day) count from its first point."""
        return point.date() if self.hourly else point


def build_price_timeline(stocks, movements_by_stock, first_date, hourly=False):
    """The points (and the prices at them) the history views replay movements over.

    Daily: every date any of the stocks has a close for, from `first_date`.
    Hourly: every hour, over the window, any of the stocks has a bar at. Bars
    are put on the hour they start in (Xetra's start on the hour, NYSE's at :30)
    so exchanges share one grid. A stock Yahoo has no hourly bars for falls back
    to its daily closes, applied from the first point of each day; `seed` holds
    every stock's last daily close before the window, so the first points are
    priced. Without any hourly bar at all the timeline is daily.
    The daily StockPriceHistory must already be up to date.
    """
    stocks = list(stocks)
    logs = []
    if hourly:
        timeline = _hourly_timeline(stocks, movements_by_stock, first_date)
        if timeline.points:
            return timeline
        logs = timeline.logs

    prices = {}
    rows = (
        StockPriceHistory.objects.filter(stock__in=stocks, date__gte=first_date)
        .values("stock_id", "date", "close_price", "currency")
        .order_by("date")
    )
    for p in rows:
        prices.setdefault(p["stock_id"], {})[p["date"]] = (
            float(p["close_price"]),
            p["currency"],
        )
    points = sorted({d for by_date in prices.values() for d in by_date})
    return PriceTimeline(points, prices, logs=logs)


def _hourly_timeline(stocks, movements_by_stock, first_date):
    now = timezone.now()
    logs = refresh_intraday_prices(stocks, movements_by_stock, now)
    start = max(
        _window_start(now),
        datetime.combine(first_date, time.min, tzinfo=dt_timezone.utc),
    )

    prices = {}
    rows = (
        StockIntradayPrice.objects.filter(stock__in=stocks, timestamp__gte=start)
        .values("stock_id", "timestamp", "close_price", "currency")
        .order_by("timestamp")
    )
    for p in rows:
        point = p["timestamp"].replace(minute=0, second=0, microsecond=0)
        prices.setdefault(p["stock_id"], {})[point] = (
            float(p["close_price"]),
            p["currency"],
        )
    points = sorted({t for by_time in prices.values() for t in by_time})
    if not points:
        return PriceTimeline([], {}, hourly=True, logs=logs)

    missing = [s.id for s in stocks if s.id not in prices]
    if missing:
        first_point_of_day = {}
        for t in points:
            first_point_of_day.setdefault(t.date(), t)
        daily = StockPriceHistory.objects.filter(
            stock_id__in=missing, date__gte=points[0].date()
        ).values("stock_id", "date", "close_price", "currency")
        for p in daily:
            t = first_point_of_day.get(p["date"])
            if t is not None:
                prices.setdefault(p["stock_id"], {})[t] = (
                    float(p["close_price"]),
                    p["currency"],
                )

    seed = {}
    for stock in stocks:
        close = (
            StockPriceHistory.objects.filter(stock=stock, date__lt=points[0].date())
            .order_by("-date")
            .values_list("close_price", flat=True)
            .first()
        )
        if close is not None:
            seed[stock.id] = float(close)
    return PriceTimeline(points, prices, hourly=True, seed=seed, logs=logs)
