"""Fill an empty database with a made-up household, to try the app or take screenshots.

People, platforms and amounts are invented. Tickers and bonds are real
securities, so live prices, charts and ETF allocations work as they would with
your own data: the trades are placed at the actual closing price of their day,
downloaded from Yahoo Finance. Dates are relative to today.
"""

from datetime import date, timedelta
from decimal import Decimal
from types import SimpleNamespace

import yfinance as yf
from dateutil.relativedelta import relativedelta
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from nala.bond_market import sync_market_bonds
from nala.models import (
    Bond,
    BondCouponStep,
    BondPurchase,
    Movement,
    SavingsAccount,
    Stock,
    StockTemplate,
    TradingPlatform,
    User,
    WorldEvent,
)
from nala.views import SyncETFAllocationsView

PASSWORD = "demo"
MONTHS = 36

# key: (type, ticker, ISIN, name, description)
STOCKS = {
    "world": ("ETF", "VWCE.DE", "IE00BK5BQT80", "Vanguard FTSE All-World", "Global equities, accumulating"),
    "em": ("ETF", "IS3N.DE", "IE00BKM4GZ66", "iShares Core MSCI EM IMI", "Emerging markets, accumulating"),
    "gold": ("ETC", "4GLD.DE", "DE000A0S9GB0", "Xetra-Gold", "Physical gold"),
    "btc": ("CRYPTO", "BTC-EUR", None, "Bitcoin", "Cryptocurrency"),
    "asml": ("STOCK", "ASML.AS", "NL0010273215", "ASML", "Lithography machines"),
    "enel": ("STOCK", "ENEL.MI", "IT0003128367", "Enel", "Utility"),
    "sap": ("STOCK", "SAP.DE", "DE0007164600", "SAP", "Enterprise software"),
    "lvmh": ("STOCK", "MC.PA", "FR0000121014", "LVMH", "Luxury goods"),
}

# Recurring purchases: (user, stock, platform, € per month, first month)
PLAN = [
    ("demo", "world", "broker", 400, 0),
    ("demo", "em", "broker", 120, 0),
    ("demo", "gold", "broker", 60, 0),
    ("demo", "btc", "broker", 50, 12),
    ("jane", "world", "bank", 200, 6),
]

# One-off trades: (user, month, action, stock, platform, quantity, fee)
TRADES = [
    ("demo", 2, "BUY", "lvmh", "bank", 3, 5),
    ("demo", 3, "BUY", "asml", "broker", 4, 1),
    ("demo", 5, "BUY", "enel", "bank", 600, 5),
    ("demo", 8, "BUY", "sap", "broker", 10, 1),
    ("demo", 17, "BUY", "asml", "broker", 2, 1),
    ("demo", 22, "SELL", "lvmh", "bank", 3, 5),
    ("demo", 26, "SELL", "enel", "bank", 200, 5),
    ("jane", 9, "BUY", "enel", "bank", 300, 5),
    ("jane", 14, "BUY", "sap", "bank", 6, 5),
]

# (user, month, stock, platform, shares held, € per share)
DIVIDENDS = [
    ("demo", 8, "enel", "bank", 600, "0.215"),
    ("demo", 14, "enel", "bank", 600, "0.230"),
    ("demo", 20, "enel", "bank", 600, "0.235"),
    ("demo", 32, "enel", "bank", 400, "0.240"),
    ("demo", 17, "sap", "broker", 10, "2.350"),
    ("demo", 29, "sap", "broker", 10, "2.500"),
    ("demo", 18, "asml", "broker", 6, "1.840"),
    ("demo", 30, "asml", "broker", 6, "1.900"),
    ("jane", 20, "enel", "bank", 300, "0.235"),
    ("jane", 29, "sap", "bank", 6, "2.500"),
]

# Simulated trades, shown only when the "virtual" toggle is on
VIRTUAL_TRADES = [
    ("demo", "em", "broker", 120),
    ("demo", "gold", "broker", 30),
]

# (user, months ago, duration in months, yearly rate, €, platform, virtual)
SAVINGS = [
    ("demo", 30, 12, "0.0400", 8000, "savings", False),
    ("demo", 17, 12, "0.0350", 10000, "savings", False),
    ("demo", 7, 24, "0.0325", 12000, "savings", False),
    ("demo", 3, 12, "0.0275", 6000, "bank", False),
    ("jane", 10, 18, "0.0300", 9000, "savings", False),
    ("demo", 0, 36, "0.0340", 5000, "savings", True),
]

# key: Bond fields, plus the steps of the step-up one: (coupon periods, rate)
BONDS = {
    "matured": dict(
        name="BTP 29/09/2025 3,6%", isin="IT0005557084", coupon_rate="3.6", coupon_frequency=2,
        issue_date=date(2023, 9, 29), maturity_date=date(2025, 9, 29), tax_rate="0.125",
    ),
    "step_up": dict(
        name="BTP Valore 10/10/2028", isin="IT0005565400", coupon_frequency=4, is_step_up=True,
        issue_date=date(2023, 10, 10), maturity_date=date(2028, 10, 10), tax_rate="0.125",
        steps=[(12, "4.1"), (8, "4.5")],
    ),
    "corporate": dict(
        name="Alperia Green Bond 05/06/2029 4,75%", isin="IT0005595373", coupon_rate="4.75", coupon_frequency=2,
        issue_date=date(2024, 6, 5), maturity_date=date(2029, 6, 5), tax_rate="0.26",
    ),
    "zero": dict(
        name="Francia 25/11/2030 0%", isin="FR0013516549", coupon_rate="0", coupon_frequency=0,
        issue_date=date(2019, 11, 25), maturity_date=date(2030, 11, 25), issue_price="99.22", tax_rate="0.125",
    ),
    "btp": dict(
        name="BTP 01/05/2033 4,4%", isin="IT0005518128", coupon_rate="4.4", coupon_frequency=2,
        issue_date=date(2022, 11, 1), maturity_date=date(2033, 5, 1), issue_price="101.71", tax_rate="0.125",
    ),
}

# (user, bond, purchase date, price, nominal, commission)
BOND_PURCHASES = [
    ("demo", "matured", date(2024, 2, 12), "100.35", 3000, 5),
    ("demo", "step_up", date(2024, 3, 18), "102.40", 5000, 5),
    ("demo", "btp", date(2024, 11, 11), "105.20", 8000, 9),
    ("demo", "corporate", date(2025, 2, 17), "101.60", 4000, 5),
    ("demo", "zero", date(2025, 9, 22), "86.10", 10000, 9),
    ("jane", "btp", date(2025, 5, 19), "106.10", 5000, 5),
]

WORLD_EVENTS = [  # short: the charts print them next to each other
    (date(2024, 8, 5), "Yen carry unwind"),
    (date(2024, 11, 5), "US election"),
    (date(2025, 4, 2), "US tariffs"),
]


class Command(BaseCommand):
    help = "Fill an empty database with demo data (needs an internet connection)."

    def add_arguments(self, parser):
        parser.add_argument(
            "--skip-bond-market",
            action="store_true",
            help="Don't download the bond screener data.",
        )

    def handle(self, *args, **options):
        # Two accounts with a public password must never end up next to real data.
        if User.objects.exists() or Movement.objects.exists():
            raise CommandError("This database is not empty: demo data only goes into a fresh one.")

        self.today = timezone.now().date()
        self.start = self.today - relativedelta(months=MONTHS)

        self.stdout.write("Downloading prices from Yahoo Finance…")
        self.closes = {key: self._download_closes(spec[1]) for key, spec in STOCKS.items()}

        with transaction.atomic():
            self._create_base()
            self._create_movements()
            self._create_savings()
            self._create_bonds()
            WorldEvent.objects.bulk_create(
                WorldEvent(date=d, description=text) for d, text in WORLD_EVENTS
            )

        self.stdout.write("Downloading ETF allocations from justETF…")
        # The view is the only place that stores them; it just reads request.data
        errors = SyncETFAllocationsView().post(SimpleNamespace(data={})).data.get("errors")
        if errors:
            self.stderr.write(f"Not synced, retry from the Allocation page: {errors}")

        if not options["skip_bond_market"]:
            self.stdout.write("Downloading the bond screener data…")
            sync = sync_market_bonds()
            if not sync.success:
                self.stderr.write(f"Not synced, retry from the Screener page: {sync.message}")

        self.stdout.write(
            self.style.SUCCESS(
                f"Done. Log in as {self.users['demo'].username} or "
                f"{self.users['jane'].username}, password: {PASSWORD}"
            )
        )

    # ---- prices ----

    def _download_closes(self, ticker):
        history = yf.Ticker(ticker).history(start=self.start.isoformat())
        closes = history["Close"].dropna() if len(history) else []
        if not len(closes):
            raise CommandError(f"Yahoo Finance returned no prices for {ticker}: try again later.")
        return [(ts.date(), Decimal(str(round(float(close), 3)))) for ts, close in closes.items()]

    def _close_on(self, key, day):
        """First close on or after `day` (the last one if there is none yet)."""
        return next((row for row in self.closes[key] if row[0] >= day), self.closes[key][-1])

    def _day(self, month):
        """The 2nd of the n-th month, when the saving plan is executed."""
        return self.start.replace(day=2) + relativedelta(months=month + 1)

    # ---- data ----

    def _create_base(self):
        self.users = {
            "demo": User.objects.create_user("Demo", "User", password=PASSWORD),
            "jane": User.objects.create_user("Jane", "Doe", password=PASSWORD),
        }
        self.platforms = {
            "broker": TradingPlatform.objects.create(name="Demo Broker"),
            "bank": TradingPlatform.objects.create(name="Example Bank"),
            "savings": TradingPlatform.objects.create(name="Sample Savings"),
        }
        self.stocks = {
            key: Stock.objects.create(
                stock_type=stock_type, ticker=ticker, isin=isin, name=name, description=description
            )
            for key, (stock_type, ticker, isin, name, description) in STOCKS.items()
        }
        for user, stock, platform, value, _ in PLAN:
            StockTemplate.objects.create(
                user=self.users[user],
                stock=self.stocks[stock],
                trading_platform=self.platforms[platform],
                value=value,
            )

    def _movement(self, user, action, stock, platform, day, quantity, price, fee=0, virtual=False):
        return Movement(
            date=day,
            action=action,
            stock=self.stocks[stock],
            trading_platform=self.platforms[platform],
            user=self.users[user],
            quantity=quantity,
            unit_value=price,
            fee=fee,
            virtual=virtual,
        )

    def _create_movements(self):
        rows = []
        for user, stock, platform, value, first_month in PLAN:
            for month in range(first_month, MONTHS):
                if self._day(month) > self.today:
                    break
                day, price = self._close_on(stock, self._day(month))
                rows.append(
                    self._movement(user, "BUY", stock, platform, day, round(value / price, 6), price)
                )
        for user, month, action, stock, platform, quantity, fee in TRADES:
            day, price = self._close_on(stock, self._day(month) + timedelta(days=10))
            rows.append(self._movement(user, action, stock, platform, day, quantity, price, fee))
        for user, month, stock, platform, shares, amount in DIVIDENDS:
            day = self._day(month) + timedelta(days=18)
            rows.append(self._movement(user, "DIVIDEND", stock, platform, day, shares, Decimal(amount)))
        for user, stock, platform, quantity in VIRTUAL_TRADES:
            day, price = self.closes[stock][-1]
            rows.append(self._movement(user, "BUY", stock, platform, day, quantity, price, virtual=True))
        Movement.objects.bulk_create(sorted(rows, key=lambda m: m.date))

    def _create_savings(self):
        for user, months_ago, duration, rate, amount, platform, virtual in SAVINGS:
            SavingsAccount.objects.create(
                user=self.users[user],
                start_date=self.today - relativedelta(months=months_ago),
                duration_months=duration,
                yearly_interest_percentage=Decimal(rate),
                amount=amount,
                trading_platform=self.platforms[platform],
                virtual=virtual,
            )

    def _create_bonds(self):
        bonds = {}
        for key, spec in BONDS.items():
            fields = {
                name: Decimal(value) if name in ("coupon_rate", "issue_price", "tax_rate") else value
                for name, value in spec.items()
                if name != "steps"
            }
            bonds[key] = Bond.objects.create(**fields)
            for ordinal, (periods, rate) in enumerate(spec.get("steps", []), start=1):
                BondCouponStep.objects.create(
                    bond=bonds[key], ordinal=ordinal, periods=periods, coupon_rate=Decimal(rate)
                )
        for user, key, day, price, nominal, commission in BOND_PURCHASES:
            BondPurchase.objects.create(
                bond=bonds[key],
                user=self.users[user],
                trading_platform=self.platforms["bank"],
                purchase_date=day,
                purchase_price=Decimal(price),
                nominal_amount=nominal,
                accrued_interest_paid=self._accrued(bonds[key], day, nominal),
                commission=commission,
            )

    @staticmethod
    def _accrued(bond, day, nominal):
        """Gross coupon accrued by the seller since the last payment date."""
        if not bond.coupon_frequency:
            return Decimal("0")
        period = relativedelta(months=12 // bond.coupon_frequency)
        following = bond.maturity_date
        while following - period > day:
            following -= period
        previous = following - period
        coupon = Decimal(nominal) * bond.coupon_rate_on(following) / 100 / bond.coupon_frequency
        return round(coupon * (day - previous).days / (following - previous).days, 2)
