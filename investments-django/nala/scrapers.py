"""
ETF allocation scrapers for fetching country and sector data from various sources.
"""

import re
from xml.etree import ElementTree

import requests
from bs4 import BeautifulSoup


JUSTETF_BASE_URL = "https://www.justetf.com/en/etf-profile.html"
JUSTETF_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
)


def _justetf_fetch_expanded(session, isin, endpoint, element_id):
    """Fetch expanded allocation data via Wicket AJAX from justETF."""
    ajax_url = f"{JUSTETF_BASE_URL}?0-1.0-{endpoint}&isin={isin}&_wicket=1"
    ajax_headers = {
        "User-Agent": JUSTETF_UA,
        "Accept": "application/xml, text/xml, */*; q=0.01",
        "X-Requested-With": "XMLHttpRequest",
        "Wicket-Ajax": "true",
        "Wicket-Ajax-BaseURL": f"en/etf-profile.html?isin={isin}",
        "Wicket-FocusedElementId": element_id,
        "Referer": f"{JUSTETF_BASE_URL}?isin={isin}",
    }
    resp = session.get(ajax_url, headers=ajax_headers)
    if resp.status_code != 200:
        return None

    try:
        root = ElementTree.fromstring(resp.text)
        for comp in root.findall(".//component"):
            html = comp.text
            if html and "table" in html.lower():
                return _parse_allocation_html(html)
    except ElementTree.ParseError:
        pass
    return None


def _justetf_parse_from_soup(soup, name_testid, pct_testid):
    """Parse allocation data from main page soup (fallback)."""
    items = []
    for row in soup.find_all("tr"):
        name_el = row.find(attrs={"data-testid": name_testid})
        pct_el = row.find("span", attrs={"data-testid": pct_testid})
        if name_el and pct_el:
            name = name_el.get_text(strip=True)
            match = re.search(r"([\d.]+)", pct_el.get_text(strip=True))
            if name and match:
                items.append({"name": name, "percentage": float(match.group(1))})
    return items


def _parse_allocation_html(html):
    """Parse allocation items from an HTML table fragment."""
    soup = BeautifulSoup(html, "html.parser")
    items = []
    for row in soup.find_all("tr"):
        tds = row.find_all("td")
        spans = row.find_all("span", attrs={"data-testid": True})
        name_el = tds[0] if tds else None
        pct_el = spans[0] if spans else None
        if name_el and pct_el:
            name = name_el.get_text(strip=True)
            match = re.search(r"([\d.]+)", pct_el.get_text(strip=True))
            if name and match:
                items.append({"name": name, "percentage": float(match.group(1))})
    return items


def scrape_justetf(isin):
    """
    Scrape country and sector allocations from justETF.

    Returns: {"countries": [...], "sectors": [...]}
    Each item: {"name": str, "percentage": float}
    """
    session = requests.Session()
    resp = session.get(
        f"{JUSTETF_BASE_URL}?isin={isin}",
        headers={"User-Agent": JUSTETF_UA},
    )
    resp.raise_for_status()
    soup = BeautifulSoup(resp.text, "html.parser")

    # Try expanded AJAX first, fallback to main page
    countries = _justetf_fetch_expanded(
        session, isin, "holdingsSection-countries-loadMoreCountries", "id6"
    )
    if not countries:
        countries = _justetf_parse_from_soup(
            soup,
            "tl_etf-holdings_countries_value_name",
            "tl_etf-holdings_countries_value_percentage",
        )

    sectors = _justetf_fetch_expanded(
        session, isin, "holdingsSection-sectors-loadMoreSectors", "id7"
    )
    if not sectors:
        sectors = _justetf_parse_from_soup(
            soup,
            "tl_etf-holdings_sectors_value_name",
            "tl_etf-holdings_sectors_value_percentage",
        )

    return {"countries": countries or [], "sectors": sectors or []}


# Registry of available scrapers
SCRAPERS = {
    "justetf": {
        "label": "JustETF",
        "fn": scrape_justetf,
    },
}
