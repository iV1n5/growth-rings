import yfinance as yf
import requests
from decimal import Decimal
from dateutil.relativedelta import relativedelta
from django.db import models
from django.utils import timezone
from django.core.cache import cache


class ActionType(models.TextChoices):
    BUY = "BUY", "Buy"
    SELL = "SELL", "Sell"
    DIVIDEND = "DIVIDEND", "Dividend"


class StockType(models.TextChoices):
    STOCK = "STOCK", "Stock"
    ETF = "ETF", "ETF"
    ETC = "ETC", "ETC"
    CRYPTO = "CRYPTO", "Crypto"


class TradingPlatform(models.Model):
    name = models.CharField(max_length=100)
    logo = models.FileField(upload_to="trading_platform_logos/", null=True, blank=True)


class Stock(models.Model):
    stock_type = models.CharField(max_length=10, choices=StockType.choices)
    ticker = models.CharField(max_length=10, blank=True, null=True)
    isin = models.CharField(max_length=12, blank=True, null=True)
    name = models.CharField(max_length=100, blank=True, null=True)
    description = models.CharField(max_length=255, blank=True, null=True)
    country = models.CharField(max_length=100, blank=True, null=True)
    sector = models.CharField(max_length=100, blank=True, null=True)
    last_etf_sync = models.DateTimeField(blank=True, null=True)
    last_price_fetch = models.DateField(blank=True, null=True)
    # When hourly prices (StockIntradayPrice) were last requested from Yahoo
    last_intraday_fetch = models.DateTimeField(blank=True, null=True)
    tax_percentage = 0.26

    def __str__(self):
        return self.name or ""

    def get_exchange_rate_to_eur(self, from_currency):
        """Get exchange rate from currency to EUR (cached for 1 minute)"""
        if from_currency == "EUR":
            return Decimal("1.0")

        # Try to get from cache first
        cache_key = f"exchange_rate_{from_currency}_EUR"
        cached_rate = cache.get(cache_key)

        if cached_rate:
            return Decimal(str(cached_rate))

        # Fetch from API
        try:
            response = requests.get(
                f"https://api.exchangerate-api.com/v4/latest/{from_currency}", timeout=5
            )
            data = response.json()
            rate = data["rates"]["EUR"]

            # Cache for 900 seconds (15 minutes)
            cache.set(cache_key, rate, 900)

            return Decimal(str(rate))
        except Exception:
            return None

    def _fill_country_sector_from_info(self, info):
        """Auto-fill country and sector from Yahoo Finance info if not already set."""
        updated_fields = []
        if not self.country and info.get("country"):
            self.country = info["country"]
            updated_fields.append("country")
        if not self.sector and info.get("sector"):
            self.sector = info["sector"]
            updated_fields.append("sector")
        if updated_fields:
            self.save(update_fields=updated_fields)

    def fetch_country_sector(self):
        """Explicitly fetch country/sector from Yahoo Finance."""
        if not self.ticker:
            return
        if self.country and self.sector:
            return
        try:
            info = yf.Ticker(self.ticker).info
            self._fill_country_sector_from_info(info)
        except Exception:
            pass

    @property
    def current_market_value(self):
        """Fetch current market price and convert to EUR (cached for 1 minute)"""
        if not self.ticker:
            return None

        # Try to get from cache first
        cache_key = f"stock_price_{self.ticker}"
        cached_data = cache.get(cache_key)

        if cached_data:
            price = cached_data["price"]
            currency = cached_data["currency"]
        else:
            # Fetch from Yahoo Finance
            stock = yf.Ticker(self.ticker)
            info = stock.info
            price = info.get("currentPrice") or info.get("regularMarketPrice")
            currency = info.get("currency", "EUR")

            if not price:
                return None

            # Cache for 900 seconds (15 minutes)
            cache.set(cache_key, {"price": price, "currency": currency}, 900)

            # Auto-fill country/sector if missing
            self._fill_country_sector_from_info(info)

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
            today = timezone.now().date()
            DataQualityLog.objects.get_or_create(
                source="price_fallback",
                stock=self,
                date=today,
                defaults={
                    "severity": DataQualityLog.Severity.INFO,
                    "message": f"Using movement price for {self.ticker or self.name}: "
                    f"{latest_movement.unit_value} from {latest_movement.date}",
                    "details": {
                        "movement_date": latest_movement.date.isoformat(),
                        "unit_value": float(latest_movement.unit_value),
                        "action": latest_movement.action,
                    },
                },
            )
            return latest_movement.unit_value

        return None

    # A working ticker is re-checked rarely; a failing one soon, so a fix (or
    # a transient Yahoo outage) shows up without waiting hours.
    YAHOO_CHECK_TTL_OK = 6 * 3600
    YAHOO_CHECK_TTL_FAIL = 15 * 60

    def check_yahoo_availability(self, refresh=False):
        """Probe Yahoo Finance the way the rest of the app consumes it:

        - quote: ``current_market_value`` (Portfolio, Performance, saving plan…);
          without it ``current_value`` falls back to the last movement price.
        - history: daily closes over the last month with volume > 0 — the
          history charts persist only those (``_refresh_price_history`` skips
          volume=0 rows), so a ticker returning only volume=0 days draws nothing.

        Cached per ticker (editing the ticker means a fresh check); pass
        ``refresh=True`` to bypass the cache.
        """
        ticker = (self.ticker or "").strip()
        result = {
            "ticker": ticker or None,
            "available": False,
            "quote": False,
            "price": None,
            "history": False,
            "last_close_date": None,
            "message": "",
            "checked_at": timezone.now().isoformat(),
        }
        if not ticker:
            result["message"] = "No ticker set: prices fall back to the last movement and charts stay empty."
            return result

        cache_key = f"yahoo_check_{ticker}"
        if refresh:
            cache.delete(f"stock_price_{ticker}")
        else:
            cached = cache.get(cache_key)
            if cached:
                return cached

        try:
            price = self.current_market_value
        except Exception:
            price = None
        if price:
            result["quote"] = True
            result["price"] = float(price)

        history_rows = 0
        try:
            hist = yf.Ticker(ticker).history(period="1mo")
            history_rows = len(hist)
            if history_rows and "Volume" in hist:
                traded = hist[hist["Volume"] > 0]
                if len(traded):
                    result["history"] = True
                    result["last_close_date"] = traded.index[-1].date().isoformat()
        except Exception:
            pass

        result["available"] = result["quote"] and result["history"]
        if result["available"]:
            result["message"] = "Live price and daily history available."
        elif not result["quote"] and not history_rows:
            result["message"] = f"'{ticker}' not found on Yahoo Finance."
        elif not result["quote"]:
            result["message"] = "No live price: the current value will fall back to the last movement price."
        elif history_rows:
            result["message"] = "Yahoo returns only volume=0 days in the last month, which the charts skip."
        else:
            result["message"] = "Live price OK, but no daily history in the last month: charts will be empty."

        cache.set(
            cache_key,
            result,
            self.YAHOO_CHECK_TTL_OK if result["available"] else self.YAHOO_CHECK_TTL_FAIL,
        )
        return result


class StockPriceHistory(models.Model):
    """Persistent cache for historical daily closing prices fetched from Yahoo Finance."""

    stock = models.ForeignKey(
        "Stock", on_delete=models.CASCADE, related_name="price_history"
    )
    date = models.DateField()
    close_price = models.DecimalField(max_digits=15, decimal_places=4)
    currency = models.CharField(max_length=10, default="EUR")

    class Meta:
        unique_together = ("stock", "date")
        ordering = ["date"]


class StockIntradayPrice(models.Model):
    """Hourly closes from Yahoo Finance, for the short ranges of the history charts.

    Yahoo serves hourly bars only for the last ~2 years, so they are persisted
    like StockPriceHistory, but only for a rolling window: see nala/price_history.py.
    """

    stock = models.ForeignKey(
        "Stock", on_delete=models.CASCADE, related_name="intraday_prices"
    )
    timestamp = models.DateTimeField()  # start of the hourly bar, UTC
    close_price = models.DecimalField(max_digits=15, decimal_places=4)
    currency = models.CharField(max_length=10, default="EUR")

    class Meta:
        unique_together = ("stock", "timestamp")
        ordering = ["timestamp"]


class SavingsAccount(models.Model):
    start_date = models.DateField()
    duration_months = models.IntegerField()
    # Optional — when left blank, save() derives one from the platform and rate.
    name = models.CharField(max_length=100, blank=True, default="")
    trading_platform = models.ForeignKey(
        "TradingPlatform", on_delete=models.CASCADE, blank=True, null=True
    )
    user = models.ForeignKey("User", on_delete=models.CASCADE, null=True, blank=True)
    amount = models.DecimalField(max_digits=15, decimal_places=2, default=0.0)
    yearly_interest_percentage = models.DecimalField(
        max_digits=5, decimal_places=4, default=0.0
    )
    # Hypothetical/simulated savings deposit (for what-if planning). Excluded
    # by default from list and performance endpoints; pass ?include_virtual=true.
    virtual = models.BooleanField(default=False)

    tax_percentage = 0.26

    def save(self, *args, **kwargs):
        # Default name from duration + yearly rate, e.g. "12 months 4,5%",
        # "2 years 3%", or just "15 months" when the rate is 0. Whole multiples
        # of a year from 2y up read as years; everything else as months.
        # yearly_interest_percentage is stored as a fraction (0.045 → 4.5%).
        if not (self.name or "").strip():
            m = self.duration_months or 0
            duration = f"{m // 12} years" if m >= 24 and m % 12 == 0 else f"{m} months"
            rate = float(self.yearly_interest_percentage or 0) * 100
            if rate:
                self.name = f"{duration} {('%g' % rate).replace('.', ',')}%"
            else:
                self.name = duration
        super().save(*args, **kwargs)


class ETFCountryAllocation(models.Model):
    stock = models.ForeignKey(
        "Stock", on_delete=models.CASCADE, related_name="country_allocations"
    )
    country = models.CharField(max_length=100)
    percentage = models.DecimalField(max_digits=6, decimal_places=2)


class ETFSectorAllocation(models.Model):
    stock = models.ForeignKey(
        "Stock", on_delete=models.CASCADE, related_name="sector_allocations"
    )
    sector = models.CharField(max_length=100)
    percentage = models.DecimalField(max_digits=6, decimal_places=2)


class StockTemplate(models.Model):
    stock = models.ForeignKey(
        "Stock", on_delete=models.CASCADE, related_name="templates"
    )
    user = models.ForeignKey("User", on_delete=models.CASCADE)
    trading_platform = models.ForeignKey("TradingPlatform", on_delete=models.CASCADE)
    value = models.DecimalField(max_digits=15, decimal_places=2)

    class Meta:
        unique_together = ("stock", "user", "trading_platform")

    def __str__(self):
        return f"{self.stock} - {self.user} - {self.trading_platform}: {self.value}"


class DataQualityLog(models.Model):
    """Tracks data quality issues encountered during automated data ingestion."""

    class Severity(models.TextChoices):
        WARNING = "WARNING", "Warning"
        ERROR = "ERROR", "Error"
        INFO = "INFO", "Info"

    timestamp = models.DateTimeField(auto_now_add=True)
    source = models.CharField(max_length=100)  # e.g. "yahoo_finance"
    stock = models.ForeignKey("Stock", on_delete=models.CASCADE, null=True, blank=True)
    date = models.DateField(
        null=True, blank=True
    )  # the date of the affected data point
    severity = models.CharField(
        max_length=10, choices=Severity.choices, default=Severity.WARNING
    )
    message = models.TextField()
    details = models.JSONField(
        null=True, blank=True
    )  # extra context (raw values, etc.)

    class Meta:
        ordering = ["-timestamp"]

    def __str__(self):
        return f"[{self.severity}] {self.source} - {self.message}"


class Movement(models.Model):
    date = models.DateField()
    action = models.CharField(max_length=10, choices=ActionType.choices)
    stock = models.ForeignKey("Stock", on_delete=models.CASCADE)
    trading_platform = models.ForeignKey("TradingPlatform", on_delete=models.CASCADE)
    user = models.ForeignKey("User", on_delete=models.CASCADE, null=True, blank=True)
    quantity = models.DecimalField(max_digits=15, decimal_places=6)
    unit_value = models.DecimalField(max_digits=15, decimal_places=3)  # -/+
    fee = models.DecimalField(
        max_digits=15, decimal_places=2, blank=True, null=True
    )  # +
    virtual = models.BooleanField(default=False)


class WorldEvent(models.Model):
    date = models.DateField()
    description = models.TextField()

    class Meta:
        ordering = ["-date"]

    def __str__(self):
        return f"{self.date} - {self.description[:50]}"


class Bond(models.Model):
    """
    Bond *catalog* entry — pure metadata of the security, shared across users.
    One row per ISIN. Purchases (per-user, with platform/date/amount) live in
    BondPurchase.
    """

    name = models.CharField(max_length=200)
    isin = models.CharField(max_length=12, unique=True)

    # coupon_rate=0 OR coupon_frequency=0 means zero-coupon bond (BOT, CTZ,
    # zero-coupon corporate). The cash flow is then just the redemption at
    # maturity; the gain comes from buying below par.
    # Defaults to 0 (and so isn't required at the API): step-up bonds carry no
    # single rate (it lives in coupon_steps) and zero-coupon bonds are 0.
    coupon_rate = models.DecimalField(
        max_digits=6, decimal_places=4, default=Decimal("0")
    )
    coupon_frequency = models.IntegerField(default=2)
    issue_date = models.DateField(blank=True, null=True)
    maturity_date = models.DateField()
    # Issue price — in % of nominal, like purchase_price/redemption_price.
    # Drives the "disaggio di emissione" fiscal split: any difference between
    # redemption_price and issue_price accrues linearly over the bond's life
    # and is taxed as coupon-like income (vs. the residual capital gain which
    # is the difference between fiscal value at purchase and purchase_price).
    # Default 100 = bond issued at par (no disaggio).
    issue_price = models.DecimalField(
        max_digits=8, decimal_places=4, default=Decimal("100")
    )
    redemption_price = models.DecimalField(
        max_digits=8, decimal_places=4, default=Decimal("100")
    )
    # 0.125 for BTP / sovereigns on the Italian whitelist, 0.26 for corporate.
    tax_rate = models.DecimalField(
        max_digits=5, decimal_places=4, default=Decimal("0.125")
    )
    # Step-up bond: the coupon rate changes over the bond's life. When True,
    # `coupon_rate` is ignored and the schedule comes from `coupon_steps`
    # (see BondCouponStep) anchored at issue_date. coupon_frequency still
    # drives the payment dates.
    is_step_up = models.BooleanField(default=False)

    class Meta:
        ordering = ["maturity_date"]

    def __str__(self):
        return self.name

    def coupon_rate_on(self, date):
        """Annual coupon rate applicable to a coupon paid on `date`.

        Fixed and zero-coupon bonds always return `coupon_rate`. Step-up bonds
        map the date to its step window: each step lasts a number of *coupon
        periods*, so boundaries accumulate from `issue_date` in steps of
        (periods × 12/frequency) months. A date past the last boundary (e.g.
        when the steps under-cover the life) falls back to the last step's rate.
        """
        if not self.is_step_up:
            return self.coupon_rate
        steps = list(self.coupon_steps.all())  # ordered by ordinal
        if not steps or self.issue_date is None:
            return self.coupon_rate  # incomplete step-up data — safe fallback
        months_per_period = 12 // self.coupon_frequency if self.coupon_frequency else 12
        boundary = self.issue_date
        for step in steps:
            boundary = boundary + relativedelta(
                months=step.periods * months_per_period
            )
            if date <= boundary:
                return step.coupon_rate
        return steps[-1].coupon_rate


class BondPurchase(models.Model):
    """
    Single buy-and-hold purchase of a bond, by a specific user on a specific
    platform. One row per buy: if you buy the same ISIN twice, two rows.

    `nominal_amount` and `purchase_price` are the canonical fields stored on
    the row — every formula (coupons, redemption value, total cash paid)
    derives from these together with the parent Bond's metadata.
    """

    bond = models.ForeignKey(
        "Bond", on_delete=models.CASCADE, related_name="purchases"
    )
    user = models.ForeignKey("User", on_delete=models.CASCADE, null=True, blank=True)
    trading_platform = models.ForeignKey("TradingPlatform", on_delete=models.CASCADE)

    purchase_date = models.DateField()
    purchase_price = models.DecimalField(max_digits=8, decimal_places=4)
    nominal_amount = models.DecimalField(max_digits=15, decimal_places=2)
    accrued_interest_paid = models.DecimalField(
        max_digits=15, decimal_places=2, default=Decimal("0")
    )
    commission = models.DecimalField(
        max_digits=15, decimal_places=2, default=Decimal("0")
    )
    # Hypothetical/simulated purchase (for what-if planning). Excluded by
    # default from list and performance endpoints; pass ?include_virtual=true.
    virtual = models.BooleanField(default=False)

    class Meta:
        ordering = ["-purchase_date"]

    def __str__(self):
        return f"{self.bond.name} @ {self.purchase_date}"

    # ---- derived values (no DB columns) ----

    @property
    def coupon_amount_gross(self):
        """Single coupon payment, gross. Assumes a regular schedule. Returns 0
        for zero-coupon bonds (rate or frequency = 0)."""
        rate = self.bond.coupon_rate
        freq = self.bond.coupon_frequency
        if not rate or not freq:
            return Decimal("0")
        return (self.nominal_amount * rate / Decimal("100")) / Decimal(freq)

    @property
    def coupon_amount_net(self):
        return self.coupon_amount_gross * (Decimal("1") - self.bond.tax_rate)

    @property
    def cash_paid_clean(self):
        """Principal paid for the bond itself (excludes accrued and commission)."""
        return self.nominal_amount * self.purchase_price / Decimal("100")

    @property
    def total_invested(self):
        """All cash that left the account at purchase."""
        return self.cash_paid_clean + self.accrued_interest_paid + self.commission

    @property
    def redemption_value(self):
        """Cash returned at maturity (no tax: capital is fully repaid at par)."""
        return self.nominal_amount * self.bond.redemption_price / Decimal("100")

    def remaining_coupons(self):
        """(count, gross_total) of coupons paid after the purchase date through
        maturity.

        SINGLE SOURCE OF TRUTH for the coupon projection — used by both
        BondPerformanceView and PortfolioView. Walks coupon dates back from
        maturity in steps of 12/frequency months and sums each coupon at the
        rate in effect on that date (Bond.coupon_rate_on), so fixed, zero, and
        step-up bonds are all handled here. Zero-coupon (rate 0 or freq 0)
        yields (0, 0).
        """
        bond = self.bond
        freq = bond.coupon_frequency
        if not freq:
            return 0, Decimal("0")
        months_per_coupon = 12 // freq
        start = self.purchase_date
        cursor = bond.maturity_date
        count = 0
        total = Decimal("0")
        while cursor > start:
            rate = bond.coupon_rate_on(cursor)
            if rate:
                total += (
                    self.nominal_amount * rate / Decimal("100") / Decimal(freq)
                )
            count += 1
            cursor = cursor - relativedelta(months=months_per_coupon)
        return count, total


class BondCouponStep(models.Model):
    """
    One segment of a step-up bond's coupon schedule. Steps accumulate from the
    parent Bond's issue_date, each lasting a number of *coupon periods* (e.g. a
    semiannual bond counts in semesters). Only consulted when `bond.is_step_up`.
    """

    bond = models.ForeignKey(
        "Bond", on_delete=models.CASCADE, related_name="coupon_steps"
    )
    ordinal = models.PositiveIntegerField()  # 1-based display/walk order
    periods = models.PositiveIntegerField()  # duration of this step, in coupon periods
    coupon_rate = models.DecimalField(max_digits=6, decimal_places=4)

    class Meta:
        ordering = ["ordinal"]
        unique_together = ("bond", "ordinal")

    def __str__(self):
        return f"{self.bond.isin} #{self.ordinal}: {self.periods}p @ {self.coupon_rate}%"


class MarketBond(models.Model):
    """
    A bond quoted on Borsa Italiana (MOT / EuroTLX) as of the last market sync
    (see nala/bond_market.py) — the bond screener's universe. Not the user's
    catalog (Bond): the whole table is replaced on every sync.

    The `cf_*` fields are the source's projected cash flows for a purchase of
    CASHFLOW_NOMINAL settled on `settlement_date` at today's price; they feed
    bond_math.project_bond_purchase so the screener's net yield uses exactly
    the BondPerformance formula.
    """

    class IssuerType(models.TextChoices):
        GOVERNMENT = "GOV", "Government"
        SUPRANATIONAL = "SUPRA", "Supranational"
        CORPORATE = "CORP", "Corporate"

    isin = models.CharField(max_length=12, unique=True)
    # simpletoolsforinvestors.eu internal id — builds the details.php link.
    source_id = models.IntegerField(blank=True, null=True)
    description = models.CharField(max_length=200)
    currency = models.CharField(max_length=3)
    maturity_date = models.DateField()
    issuer_code = models.CharField(max_length=50, blank=True, default="")
    # For government bonds this is the country (e.g. "Romania").
    issuer_name = models.CharField(max_length=200, blank=True, default="")
    issuer_type = models.CharField(max_length=5, choices=IssuerType.choices)
    rating_sp = models.CharField(max_length=10, blank=True, default="")
    rating_moodys = models.CharField(max_length=10, blank=True, default="")
    rating_fitch = models.CharField(max_length=10, blank=True, default="")
    min_lot = models.DecimalField(max_digits=15, decimal_places=2, blank=True, null=True)
    seniority = models.CharField(max_length=20, blank=True, default="")  # Senior / T2 / Junior
    # Comma-separated Borsa Italiana markets, MOT first (e.g. "MOT,EUROTLX").
    markets = models.CharField(max_length=50, blank=True, default="")
    price = models.DecimalField(max_digits=12, decimal_places=4, blank=True, null=True)
    # LP = last traded price, RP = reference price (no trades today).
    price_type = models.CharField(max_length=4, blank=True, default="")
    volume = models.DecimalField(max_digits=18, decimal_places=2, blank=True, null=True)
    # 0–4, the source's liquidity score from average traded volume.
    volume_rating = models.PositiveSmallIntegerField(blank=True, null=True)
    coupon_rate = models.DecimalField(max_digits=8, decimal_places=4, blank=True, null=True)  # current, annual %
    coupon_frequency = models.PositiveSmallIntegerField(blank=True, null=True)  # 0 = zero coupon
    issue_date = models.DateField(blank=True, null=True)
    issue_price = models.DecimalField(max_digits=10, decimal_places=4, blank=True, null=True)
    redemption_price = models.DecimalField(max_digits=10, decimal_places=4, blank=True, null=True)
    tax_rate = models.DecimalField(max_digits=5, decimal_places=4, blank=True, null=True)
    # The source's own figures (yield-to-maturity = coupons reinvested), kept
    # for comparison with our no-reinvestment net yield.
    source_gross_ytm = models.DecimalField(max_digits=10, decimal_places=4, blank=True, null=True)
    source_net_ytm = models.DecimalField(max_digits=10, decimal_places=4, blank=True, null=True)
    duration = models.DecimalField(max_digits=8, decimal_places=2, blank=True, null=True)
    # Cash-flow projection inputs (per CASHFLOW_NOMINAL); null = the source
    # publishes no cash flows for this bond, so no net yield.
    settlement_date = models.DateField(blank=True, null=True)
    cf_purchase_price = models.DecimalField(max_digits=12, decimal_places=4, blank=True, null=True)
    cf_accrued = models.DecimalField(max_digits=15, decimal_places=2, blank=True, null=True)
    cf_commission = models.DecimalField(max_digits=15, decimal_places=2, blank=True, null=True)
    cf_coupons_gross = models.DecimalField(max_digits=15, decimal_places=2, blank=True, null=True)
    # [["YYYY-MM-DD", gross amount], ...] — future coupons; drives step-up
    # detection and the catalog's coupon steps.
    cf_coupons = models.JSONField(blank=True, null=True)
    reference_date = models.DateField()
    synced_at = models.DateTimeField()

    CASHFLOW_NOMINAL = Decimal("10000")

    class Meta:
        ordering = ["maturity_date"]

    def __str__(self):
        return f"{self.isin} {self.description}"


class MarketBondSync(models.Model):
    """One run of the market-bond sync — the latest successful one dates the
    screener's data; failed runs keep their error message."""

    started_at = models.DateTimeField(auto_now_add=True)
    finished_at = models.DateTimeField(blank=True, null=True)
    source = models.CharField(max_length=50, default="simpletoolsforinvestors")
    success = models.BooleanField(default=False)
    reference_date = models.DateField(blank=True, null=True)  # the source's data date
    bonds_count = models.IntegerField(default=0)
    message = models.TextField(blank=True, default="")
    # {"yields": url, "cashflows": url, "listing": url} — where each export was
    # found; the next sync tries these first and only rediscovers on a miss.
    export_urls = models.JSONField(blank=True, null=True)
    triggered_by = models.ForeignKey(
        "User", on_delete=models.SET_NULL, blank=True, null=True
    )

    class Meta:
        ordering = ["-started_at"]


class UserPreference(models.Model):
    """Per-user UI state that should follow the user across devices (e.g. the
    bond screener's filters). `value` is opaque JSON owned by the frontend."""

    user = models.ForeignKey(
        "User", on_delete=models.CASCADE, related_name="preferences"
    )
    key = models.CharField(max_length=100)
    value = models.JSONField(blank=True, null=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ("user", "key")

    def __str__(self):
        return f"{self.user} · {self.key}"
