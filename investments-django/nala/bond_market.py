"""
Market-bond sync for the bond screener.

Source: simpletoolsforinvestors.eu, which republishes Borsa Italiana (MOT /
EuroTLX) bond data as daily CSV exports on its "Documents and downloads" page.
Three of them are joined per ISIN:

  yields     – price, volume rating, issuer, coupon, the source's YTM
  cashflows  – every bond's projected cash flows for a 10 000 nominal purchase
               at today's price (settlement date, accrued, each coupon, taxes)
  listing    – Borsa Italiana listing: market(s), issue date/price, redemption

The export file names are opaque hashes, so they are discovered from the page
and recognised by their CSV header rather than hard-coded.

The cash flows are reduced to the inputs of bond_math.project_bond_purchase,
so the screener's net yield is the same buy-and-hold, no-reinvestment figure
the BondPerformance page computes — not the source's YTM, which assumes every
coupon is reinvested in the same bond.
"""

import csv
import io
import re
import zipfile
from collections import defaultdict
from datetime import datetime
from decimal import Decimal, InvalidOperation

import requests
from django.db import transaction
from django.utils import timezone

from .bond_math import project_bond_purchase
from .country_data import COUNTRY_CODES, COUNTRY_CONTINENTS
from .models import MarketBond, MarketBondSync

SOURCE_BASE_URL = "https://www.simpletoolsforinvestors.eu"
DOWNLOADS_PAGE = f"{SOURCE_BASE_URL}/documentivari.php"
USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
)
REQUEST_TIMEOUT = 30
# The downloads page also lists a ~9 MB price-history archive we don't need.
MAX_EXPORT_BYTES = 3 * 1024 * 1024

# Each export we need, recognised by a subset of its header columns.
REQUIRED_EXPORTS = {
    "yields": {
        "isincode", "issuercode", "issuerdescription", "pricetype", "price",
        "volumevalue", "grossytm", "netytm", "currentcouponrate",
        "couponperiodicity", "redemptiondate", "referencedate",
    },
    "cashflows": {
        "securityid", "isincode", "eventdescription", "eventdate", "eventamount",
    },
    "listing": {
        "marketcode", "isincode", "issuedate", "issueprice", "redemptionprice",
    },
}

NOMINAL = MarketBond.CASHFLOW_NOMINAL
HUNDRED = Decimal("100")
STANDARD_TAX_RATES = (Decimal("0.125"), Decimal("0.26"))


class BondMarketSyncError(Exception):
    pass


# --------------------------------------------------------------------------
# parsing helpers


def _num(value):
    """Italian-formatted number ("1.234,5" / "102,077" / "0,0625") → Decimal."""
    s = (value or "").strip()
    if not s:
        return None
    if "," in s:
        s = s.replace(".", "").replace(",", ".")
    try:
        return Decimal(s)
    except InvalidOperation:
        return None


def _date(value):
    s = (value or "").strip()
    if not s:
        return None
    try:
        return datetime.strptime(s, "%d/%m/%Y").date()
    except ValueError:
        return None


def _int(value):
    s = (value or "").strip()
    return int(s) if s.isdigit() else None


def _read_csv(content, filename):
    if filename.endswith(".zip"):
        with zipfile.ZipFile(io.BytesIO(content)) as zf:
            names = [n for n in zf.namelist() if n.lower().endswith(".csv")]
            if not names:
                return None
            content = zf.read(names[0])
    text = content.decode("utf-8-sig", errors="replace")
    return list(csv.DictReader(io.StringIO(text), delimiter=";"))


# Supranationals the source files under a corporate issuer code.
EXTRA_SUPRANATIONAL_CODES = {"IFC"}


def _issuer_type(issuer_code):
    if issuer_code.startswith("GOV_"):
        return MarketBond.IssuerType.GOVERNMENT
    if issuer_code.startswith("SOV_") or issuer_code in EXTRA_SUPRANATIONAL_CODES:
        return MarketBond.IssuerType.SUPRANATIONAL
    return MarketBond.IssuerType.CORPORATE


# --------------------------------------------------------------------------
# download


def _fetch_export(session, url):
    """Download one export → CSV rows, or None (missing, too big, unreadable)."""
    with session.get(url, timeout=REQUEST_TIMEOUT, stream=True) as r:
        if r.status_code != 200:
            return None
        if int(r.headers.get("Content-Length") or 0) > MAX_EXPORT_BYTES:
            return None
        content = r.content
    if len(content) > MAX_EXPORT_BYTES:
        return None
    try:
        return _read_csv(content, url)
    except zipfile.BadZipFile:
        return None


def _export_name(rows):
    """Which of REQUIRED_EXPORTS these rows are, by their header."""
    if not rows:
        return None
    columns = set(rows[0].keys())
    return next(
        (name for name, required in REQUIRED_EXPORTS.items() if required <= columns),
        None,
    )


def _download_exports(session, known_urls=None):
    """Return ({"yields": rows, "cashflows": rows, "listing": rows}, urls).

    Tries the URLs that worked last time first — normally the whole sync is
    those three downloads. Only when one is gone or no longer has the expected
    header is the downloads page read again to rediscover it."""
    found, urls = {}, {}
    for name, url in (known_urls or {}).items():
        if name in REQUIRED_EXPORTS:
            rows = _fetch_export(session, url)
            if _export_name(rows) == name:
                found[name], urls[name] = rows, url
    if len(found) == len(REQUIRED_EXPORTS):
        return found, urls

    resp = session.get(DOWNLOADS_PAGE, timeout=REQUEST_TIMEOUT)
    resp.raise_for_status()
    links = list(
        dict.fromkeys(re.findall(r"data/export/[\w-]+\.csv(?:\.zip)?", resp.text))
    )
    if not links:
        raise BondMarketSyncError(
            f"No CSV exports found on {DOWNLOADS_PAGE} — has the page changed?"
        )
    for link in links:
        if len(found) == len(REQUIRED_EXPORTS):
            break
        url = f"{SOURCE_BASE_URL}/{link}"
        if url in urls.values():
            continue
        rows = _fetch_export(session, url)
        name = _export_name(rows)
        if name and name not in found:
            found[name], urls[name] = rows, url

    missing = set(REQUIRED_EXPORTS) - set(found)
    if missing:
        raise BondMarketSyncError(
            "Could not find the "
            + ", ".join(sorted(missing))
            + f" export(s) on {DOWNLOADS_PAGE} — has the format changed?"
        )
    return found, urls


# --------------------------------------------------------------------------
# cash flows → projection inputs


def _summarize_cashflows(rows):
    """Collapse one bond's cash-flow rows (10 000 nominal) into the inputs the
    projection needs. Amounts are signed from the buyer's view (paid < 0)."""
    by_desc = defaultdict(Decimal)
    settlement = None
    coupons = []
    for r in rows:
        desc = (r.get("eventdescription") or "").strip()
        amount = _num(r.get("eventamount")) or Decimal("0")
        when = _date(r.get("eventdate"))
        by_desc[desc] += amount
        if desc == "Pagamento nominale":
            settlement = when
        elif desc == "Incasso cedola lorda" and when is not None:
            coupons.append((when, amount))
    coupons.sort()
    return {
        "source_id": _int(rows[0].get("securityid")),
        "settlement_date": settlement,
        "purchase_price": -by_desc["Pagamento nominale"] / NOMINAL * HUNDRED,
        "commission": -by_desc["Commissioni di acquisto"],
        "accrued": -by_desc["Rateo lordo"],
        "coupons": coupons,
        "coupons_gross": sum((a for _, a in coupons), Decimal("0")),
        "coupon_tax": -by_desc["Tassazione cedola"],
        "redemption": by_desc["Rimborso nominale"],
    }


# Below this much coupon income (on NOMINAL) the source's tax — rounded to
# the cent per coupon — is too coarse to read the rate back from it.
MIN_COUPONS_FOR_TAX_RATE = Decimal("50")


def _derive_tax_rate(cf, issuer_type):
    """The source applies the right Italian rate (12,5% white-list sovereigns
    and supranationals, 26% otherwise): read it back off its coupon tax.
    Zero/tiny-coupon bonds fall back to the issuer type."""
    if (
        cf
        and cf["coupons_gross"] >= MIN_COUPONS_FOR_TAX_RATE
        and cf["coupon_tax"] > 0
    ):
        rate = cf["coupon_tax"] / cf["coupons_gross"]
        for standard in STANDARD_TAX_RATES:
            if abs(rate - standard) < Decimal("0.005"):
                return standard
        return rate.quantize(Decimal("0.0001"))
    return (
        Decimal("0.26")
        if issuer_type == MarketBond.IssuerType.CORPORATE
        else Decimal("0.125")
    )


def _infer_frequency(coupons, coupon_rate=None):
    """Coupons per year: from the spacing of the projected coupon dates, or —
    with a single coupon left — from its amount vs. the annual rate (%)."""
    if len(coupons) >= 2:
        span = (coupons[-1][0] - coupons[0][0]).days / (len(coupons) - 1)
        if span > 0:
            return min((1, 2, 4, 12), key=lambda f: abs(365.25 / f - span))
    if len(coupons) == 1 and coupon_rate and coupons[0][1] > 0:
        per_year = NOMINAL * coupon_rate / HUNDRED / Decimal(str(coupons[0][1]))
        best = min((1, 2, 4, 12), key=lambda f: abs(f - per_year))
        if abs(best - per_year) / best < Decimal("0.1"):
            return best
    return None


def fetch_market_bonds(session=None, known_urls=None):
    """Download and join the exports. Returns (reference_date, [MarketBond],
    export_urls) — the MarketBond instances are unsaved."""
    session = session or requests.Session()
    session.headers.update({"User-Agent": USER_AGENT})
    exports, export_urls = _download_exports(session, known_urls)

    cash_by_isin = defaultdict(list)
    for r in exports["cashflows"]:
        cash_by_isin[r["isincode"].strip()].append(r)

    listing_by_isin = defaultdict(list)
    for r in exports["listing"]:
        listing_by_isin[r["isincode"].strip()].append(r)

    now = timezone.now()
    bonds = []
    reference_dates = []
    for r in exports["yields"]:
        isin = (r.get("isincode") or "").strip()
        maturity = _date(r.get("redemptiondate"))
        if len(isin) != 12 or maturity is None:
            continue
        listing = listing_by_isin.get(isin, [])
        markets = sorted(
            {(l.get("marketcode") or "").strip() for l in listing} - {""},
            key=lambda m: (m != "MOT", m),
        )
        issue_date = next(
            (d for d in (_date(l.get("issuedate")) for l in listing) if d), None
        )
        issue_price = _num(r.get("issueprice")) or next(
            (p for p in (_num(l.get("issueprice")) for l in listing) if p), None
        )

        cf = (
            _summarize_cashflows(cash_by_isin[isin]) if isin in cash_by_isin else None
        )
        if cf and cf["settlement_date"] is None:
            cf = None  # no purchase leg → can't project
        if cf and cf["redemption"] > 0:
            redemption_price = cf["redemption"] / NOMINAL * HUNDRED
        else:
            redemption_price = next(
                (p for p in (_num(l.get("redemptionprice")) for l in listing) if p),
                Decimal("100"),
            )

        issuer_code = (r.get("issuercode") or "").strip()
        issuer_type = _issuer_type(issuer_code)
        coupon_rate = _num(r.get("currentcouponrate"))
        if coupon_rate is not None:
            coupon_rate *= HUNDRED  # fraction → annual %
        frequency = _int(r.get("couponperiodicity"))
        coupons = cf["coupons"] if cf else []
        if coupons and not frequency:
            # The source reports 0/blank periodicity for some bonds that do pay
            # coupons (step-ups, some agencies): infer it from the coupons.
            frequency = _infer_frequency(coupons, coupon_rate)
        elif frequency is None and (coupon_rate == 0 or cf):
            frequency = 0  # zero coupon

        reference_date = _date(r.get("referencedate"))
        if reference_date:
            reference_dates.append(reference_date)

        bonds.append(
            MarketBond(
                isin=isin,
                source_id=cf["source_id"] if cf else None,
                description=(r.get("description") or "").strip()[:200],
                currency=(r.get("currencycode") or "").strip()[:3],
                maturity_date=maturity,
                issuer_code=issuer_code[:50],
                issuer_name=(r.get("issuerdescription") or "").strip()[:200],
                issuer_type=issuer_type,
                rating_sp=(r.get("ratingsp") or "").strip()[:10],
                rating_moodys=(r.get("ratingmoodys") or "").strip()[:10],
                rating_fitch=(r.get("ratingfitch") or "").strip()[:10],
                min_lot=_num(r.get("minimumlot")),
                seniority=(r.get("status") or "").strip()[:20],
                markets=",".join(markets)[:50],
                price=_num(r.get("price")),
                price_type=(r.get("pricetype") or "").strip()[:4],
                volume=_num(r.get("volume")),
                volume_rating=_int(r.get("volumevalue")),
                coupon_rate=coupon_rate,
                coupon_frequency=frequency,
                issue_date=issue_date,
                issue_price=issue_price,
                redemption_price=redemption_price,
                tax_rate=_derive_tax_rate(cf, issuer_type),
                source_gross_ytm=_num(r.get("grossytm")),
                source_net_ytm=_num(r.get("netytm")),
                duration=_num(r.get("grossduration")),
                settlement_date=cf["settlement_date"] if cf else None,
                cf_purchase_price=cf["purchase_price"] if cf else None,
                cf_accrued=cf["accrued"] if cf else None,
                cf_commission=cf["commission"] if cf else None,
                cf_coupons_gross=cf["coupons_gross"] if cf else None,
                cf_coupons=(
                    [[d.isoformat(), float(a)] for d, a in cf["coupons"]]
                    if cf
                    else None
                ),
                reference_date=reference_date or now.date(),
                synced_at=now,
            )
        )

    if not bonds:
        raise BondMarketSyncError("The yields export contained no usable bonds.")
    reference_date = max(reference_dates) if reference_dates else now.date()
    return reference_date, bonds, export_urls


def sync_market_bonds(user=None, session=None):
    """Replace the MarketBond table with fresh data. Always returns the
    MarketBondSync row; on failure the existing data is left untouched and the
    row carries the error."""
    last_good = MarketBondSync.objects.filter(success=True).first()
    sync = MarketBondSync.objects.create(triggered_by=user)
    try:
        reference_date, bonds, export_urls = fetch_market_bonds(
            session, known_urls=last_good.export_urls if last_good else None
        )
        with transaction.atomic():
            MarketBond.objects.all().delete()
            MarketBond.objects.bulk_create(bonds, batch_size=200)
        sync.success = True
        sync.reference_date = reference_date
        sync.bonds_count = len(bonds)
        sync.export_urls = export_urls
    except (requests.RequestException, BondMarketSyncError, zipfile.BadZipFile) as e:
        sync.message = str(e)
    sync.finished_at = timezone.now()
    sync.save()
    return sync


# --------------------------------------------------------------------------
# per-bond derived values (used by the API views)


def project_market_bond(mb, purchase_price=None, nominal=None):
    """Our buy-and-hold projection of buying `nominal` (default
    CASHFLOW_NOMINAL) of `mb` today, settled on the source's settlement date,
    or None without cash flows.

    Priced at the displayed `price` by default: the cash-flow export can be a
    slightly older intraday snapshot, but only its price-independent parts
    (accrued, coupons) are used — the price-dependent taxes are recomputed.
    Those parts are per CASHFLOW_NOMINAL and scale with the nominal (the
    source's commission is a per-trade amount, always 0 so far)."""
    purchase_price = purchase_price or mb.price or mb.cf_purchase_price
    if (
        mb.settlement_date is None
        or not purchase_price
        or mb.maturity_date <= mb.settlement_date
    ):
        return None
    nominal = Decimal(nominal) if nominal else NOMINAL
    scale = nominal / NOMINAL
    redemption_price = mb.redemption_price or HUNDRED
    return project_bond_purchase(
        purchase_date=mb.settlement_date,
        maturity_date=mb.maturity_date,
        purchase_price=purchase_price,
        nominal=nominal,
        accrued=mb.cf_accrued * scale if mb.cf_accrued is not None else None,
        commission=mb.cf_commission,
        coupons_gross=(mb.cf_coupons_gross or Decimal("0")) * scale,
        tax_rate=mb.tax_rate if mb.tax_rate is not None else Decimal("0.26"),
        issue_date=mb.issue_date,
        # Unknown issue price → treat as issued at redemption (no disaggio).
        issue_price=mb.issue_price if mb.issue_price is not None else redemption_price,
        redemption_price=redemption_price,
    )


def _coupon_amounts(mb):
    return [Decimal(str(a)) for _, a in (mb.cf_coupons or [])]


def _varies(amounts):
    return any(abs(a - amounts[0]) >= Decimal("0.01") for a in amounts[1:])


def is_step_up(mb):
    """Coupon amounts change over the remaining life. The first projected
    coupon alone may differ (short/long first period), so it only counts when
    the description says STEP."""
    amounts = _coupon_amounts(mb)
    if len(amounts) < 2:
        return False
    if len(amounts) > 2 and _varies(amounts[1:]):
        return True
    return "STEP" in mb.description.upper() and _varies(amounts)


def coupon_steps(mb):
    """BondCouponStep payloads reproducing the projected coupons, or None.

    Steps are anchored at issue_date (see Bond.coupon_rate_on), but only the
    future coupons are known: coupons already paid are folded into the first
    step, so every future coupon date maps to the right rate."""
    freq = mb.coupon_frequency
    amounts = _coupon_amounts(mb)
    if not freq or mb.issue_date is None or len(amounts) < 2:
        return None
    groups = []  # [amount, periods]
    for a in amounts:
        if groups and abs(groups[-1][0] - a) < Decimal("0.01"):
            groups[-1][1] += 1
        else:
            groups.append([a, 1])
    if len(groups) < 2:
        return None
    months_per_period = 12 / freq
    life_periods = round(
        (mb.maturity_date - mb.issue_date).days / 30.4375 / months_per_period
    )
    already_paid = max(0, life_periods - len(amounts))
    return [
        {
            "periods": periods + (already_paid if i == 0 else 0),
            # coupon per period on NOMINAL → annual % rate
            "coupon_rate": (amount * freq / NOMINAL * HUNDRED).quantize(
                Decimal("0.0001")
            ),
        }
        for i, (amount, periods) in enumerate(groups)
    ]


def details_url(mb):
    if not mb.source_id:
        return None
    market = (mb.markets.split(",")[0] if mb.markets else "") or "MOT"
    return f"{SOURCE_BASE_URL}/details.php?bondid={mb.source_id}&marketcode={market}"


def catalog_payload(mb):
    """BondSerializer data to add `mb` to the user's Bond catalog. Raises
    ValueError when the coupon frequency is unknown (no guessing)."""
    freq = mb.coupon_frequency
    if freq is None:
        raise ValueError(
            f"The coupon frequency of {mb.isin} is unknown — add it from the "
            "Catalog page instead."
        )
    payload = {
        "name": mb.description,
        "isin": mb.isin,
        "maturity_date": mb.maturity_date.isoformat(),
        "issue_date": mb.issue_date.isoformat() if mb.issue_date else None,
        "issue_price": str(mb.issue_price if mb.issue_price is not None else HUNDRED),
        "redemption_price": str(mb.redemption_price or HUNDRED),
        "tax_rate": str(mb.tax_rate if mb.tax_rate is not None else Decimal("0.26")),
        "coupon_frequency": freq,
    }
    if is_step_up(mb):
        steps = coupon_steps(mb)
        if not steps:
            raise ValueError(
                f"{mb.isin} is a step-up/step-down bond without a known issue "
                "date, so its coupon steps can't be anchored — add it from the "
                "Catalog page instead."
            )
        payload.update(is_step_up=True, coupon_rate="0", coupon_steps=steps)
    else:
        payload["coupon_rate"] = str(mb.coupon_rate or 0) if freq else "0"
    return payload


# --------------------------------------------------------------------------
# country / region / coupon type (computed per request, so editing the
# tables below needs no re-sync)

# Pseudo-countries for supranational issuers.
EUROPEAN_INSTITUTIONS = "EU"  # EU, EIB, EFSF, ESM, EBRD
INTERNATIONAL = "INT"  # World Bank group & co.

CONTINENT_BY_CODE = {
    code: COUNTRY_CONTINENTS[name]
    for name, code in COUNTRY_CODES.items()
    if name in COUNTRY_CONTINENTS
}

# Issuer code → ISO country (home country of the issuer's group). Government
# codes carry it already (GOV_IT); this covers supranationals and corporates.
ISSUER_COUNTRIES = {
    "SOV_EU": EUROPEAN_INSTITUTIONS,
    "SOV_BEI": EUROPEAN_INSTITUTIONS,
    "SOV_EFSF": EUROPEAN_INSTITUTIONS,
    "SOV_ESM": EUROPEAN_INSTITUTIONS,
    "SOV_EBRD": EUROPEAN_INSTITUTIONS,
    "SOV_WORLDBANK": INTERNATIONAL,
    "SOV_IBRD": INTERNATIONAL,
    "IFC": INTERNATIONAL,
    "ALERION": "IT", "ALPERIA": "IT", "AUTOSTRADE": "IT", "BANCAIFIS": "IT",
    "BANCAIMI": "IT", "BANCOBPM": "IT", "CARRARO": "IT", "CDP": "IT",
    "ENEL": "IT", "ENI": "IT", "FS": "IT", "GENERALI": "IT", "INTESASP": "IT",
    "ITALGAS": "IT", "KMEGROUP": "IT", "MEDIOBANCA": "IT", "MEDIOCREDCEN": "IT",
    "MPS": "IT", "NEWLATFOOD": "IT", "NEXI": "IT", "TELECOMITALIA": "IT",
    "TERNA": "IT", "UNICREDIT": "IT", "UNIPOL": "IT",
    "BMW": "DE", "COMMERZBANK": "DE", "DAIMLER": "DE", "DEUTSCHEBANK": "DE",
    "DEUTSCHETELEKOM": "DE", "EON": "DE", "KFW": "DE", "MERCEDES-BENZ": "DE",
    "VOLKSWAGEN": "DE",
    "CREDITEAGRICOLE": "FR", "EDF": "FR", "ORANGE": "FR", "PEUGEOT": "FR",
    "RCIBANQUE": "FR", "SOCGEN": "FR",
    "BARCLAYS": "GB", "HSBC": "GB", "SHELL": "GB", "VODAFONE": "GB",
    "RABOBANK": "NL", "TELEFONICA": "ES", "UBS": "CH", "TOYOTA": "JP",
    "APPLE": "US", "CITIGROUP": "US", "FORD": "US", "GENERALELECTRIC": "US",
    "GOLDMAN": "US", "MORGANSTANLEY": "US", "ORACLE": "US",
}
GOV_CODE_ALIASES = {"UK": "GB"}  # the source uses both GOV_UK and GOV_GB


def issuer_country(mb):
    """ISO country of the issuer, EU / INT for supranationals, "" if unknown."""
    code = mb.issuer_code
    if code in ISSUER_COUNTRIES:
        return ISSUER_COUNTRIES[code]
    if code.startswith("GOV_"):
        iso = code[4:]
        return GOV_CODE_ALIASES.get(iso, iso)
    if mb.issuer_type == MarketBond.IssuerType.SUPRANATIONAL:
        return INTERNATIONAL
    # Unmapped corporate: a national ISIN prefix is a fair guess; XS (Euroclear)
    # says nothing about the issuer.
    prefix = mb.isin[:2]
    return prefix if prefix in CONTINENT_BY_CODE else ""


def country_region(country):
    if country == EUROPEAN_INSTITUTIONS:
        return "Europe"
    if country == INTERNATIONAL:
        return "International"
    return CONTINENT_BY_CODE.get(country, "Other")


INDEXED_RE = re.compile(r"BTP ?ITALIA|INDICIZZ|€ ?I\b|INFLATION|\bHICP\b", re.I)


def coupon_type(mb):
    """FIXED, STEP (step-up/down), ZERO or INDEXED (inflation-linked: the
    source projects it without indexation, so its yield is understated)."""
    if INDEXED_RE.search(mb.description):
        return "INDEXED"
    if is_step_up(mb):
        return "STEP"
    if mb.coupon_frequency == 0 or (not mb.coupon_rate and not mb.cf_coupons):
        return "ZERO"
    return "FIXED"
