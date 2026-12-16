# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository layout

Growth Rings: two-tier monorepo for an investment-portfolio tracker (folders, services and deploy paths keep the original name, `investments`):

- `investments-django/` — Django 5 + DRF backend. Project package is `leipzig` (settings/urls/wsgi); single app is `nala` (all models, views, viewsets, serializers, scrapers, Huey tasks).
- `investments-react/` — Create-React-App frontend (react-app-rewired), MUI + AntD + MUI X Charts.
- `nginx/`, `docker-compose.yml`, `update.sh` — production deploy artifacts (Ubuntu + systemd or Docker).
- `.venv/` lives at the repo root, not inside `investments-django/`. The `Makefile` wraps the common commands using that venv.

## Common commands

Backend (run from `investments-django/` with `.venv` activated):

```bash
python manage.py runserver          # dev server on :8000
python manage.py migrate
python manage.py makemigrations
python manage.py createsuperuser    # custom command — first/last name + password
python manage.py seed_demo          # fill an empty DB with demo data (demo.user / demo)
python manage.py run_huey           # background task worker (must run separately)
python manage.py test               # runs Django test suite
python manage.py test nala.tests.SomeTest.test_method  # single test
python manage.py shell
```

Frontend (run from `investments-react/`):

```bash
npm start    # dev server (react-app-rewired)
npm run build
npm test
```

Full stack via Docker:

```bash
docker-compose up --build
```

Production update on the deployed server is done via `./update.sh` (pulls, migrates, restarts `investments-django` + `investments-huey` systemd units, optionally rebuilds React).

## Local settings

`leipzig/settings.py` always tries `from .settings_local import *` at the bottom. Copy `settings_local.sample.py` to `settings_local.py` (git-ignored): local dev uses SQLite, and it's the place for a real `SECRET_KEY` and the SMTP creds of the savings-expiry notification. Production uses Postgres via env vars (`POSTGRES_*`). `DEBUG` defaults to off; `settings_local.py` is the override hook.

## Backend architecture

`nala` is split into subpackages (`models/`, `views/`, `viewsets/`, `serializers/`), each with an `auth.py` + `common.py` pair re-exported from `__init__.py`. Two URL surfaces:

- `nala/api/...` — DRF `SimpleRouter` viewsets (CRUD on `stocks`, `movements`, `savings-accounts`, `stock-templates`, `trading-platforms`, `etf-*-allocations`, `data-quality-logs`, `world-events`, `user`, `auth/{register,login,refresh}`).
- `nala/api/{performance,portfolio,bulk-invest,etf-allocation,etf-allocation-scale,sync-etf-allocations,stock-history,portfolio-return-history,portfolio-gross-history,savings-performance,users-list}/` — bespoke `APIView`s in `nala/views/common.py` that aggregate movements into derived metrics.

Auth is JWT (SimpleJWT, `Authorization: Bearer ...`). Custom user model is `nala.User` (`AUTH_USER_MODEL`). Every endpoint requires login by default (`DEFAULT_PERMISSION_CLASSES`); only login and refresh are `AllowAny`, and registering an account is for staff users.

### Domain model (in `nala/models/common.py`)

- `Movement` is the source of truth: `(date, action ∈ {BUY,SELL,DIVIDEND}, stock, trading_platform, user, quantity, unit_value, fee, virtual)`. Every monetary calculation is derived from movements.
- `Stock` (with `stock_type ∈ {STOCK, ETF, ETC}`) lazily fetches `current_market_value` from Yahoo Finance (`yfinance`), with a 15-min Django cache and a `StockPriceHistory` table for daily closes. Non-EUR prices are converted via exchangerate-api.com (also cached 15 min).
- `SavingsAccount` is independent of movements — it has principal, yearly rate, and a fixed term; performance is computed analytically.
- `StockTemplate` ties `(stock, user, trading_platform)` to a recurring € amount. The `BulkInvestView` consumes templates + a per-template `unit_value` to mass-create BUY movements (used by the "saving plan" UI).
- `ETFCountryAllocation` / `ETFSectorAllocation` are populated by scrapers in `nala/scrapers.py` (currently just JustETF, registered in `SCRAPERS`). For non-ETF stocks, country/sector come from Yahoo Finance `info` and are auto-filled on first price fetch.
- `Bond` (catalog, one row per ISIN) / `BondPurchase` / `BondCouponStep` model buy-and-hold bonds. The projection math (Italian taxes, OID/"disaggio", net cost base, no-reinvestment CAGR) lives in `nala/bond_math.py::project_bond_purchase`, shared by `BondPerformanceView` and the bond screener — change it there, not in the views (`PortfolioView` takes only `tax_value` from it). The commission counts in the fiscal cost, so it lowers the taxable capital gain.
- `MarketBond` is the bond screener's universe (MOT/EuroTLX), fully replaced on each sync by `nala/bond_market.py` from simpletoolsforinvestors.eu CSV exports (discovered on `documentivari.php`, recognised by header). `MarketBondSync` logs each run and remembers the export URLs (the next sync downloads only those, rediscovering on a miss); `UserPreference` stores per-user UI state (the screener's column filters). Country/region/coupon type are derived per request in `bond_market.py` — a new corporate issuer needs an entry in `ISSUER_COUNTRIES` (otherwise its ISIN prefix is used). Views in `nala/views/bond_market.py`.
- Wealth projection: `nala/views/projection.py::WealthProjectionView` (`/api/wealth-projection/`) only returns the per-class inputs (value today, cost basis, XIRR or contractual yield, volatility/correlations from `StockPriceHistory`, saving plan, monthly net flows where matured savings/bonds count as outflows). The simulation itself (compounding, contributions, Monte Carlo 10th/90th percentile scenarios; every value net of the 26 % on gains, as if sold) runs in the browser, in `investments-react/src/utils/wealthProjection.js` (unit-tested), so the page can edit assumptions live.
- `DataQualityLog` records ingestion warnings (e.g. `volume=0` rows skipped from yfinance, fallbacks to last movement price) — surfaced to the UI in the response of `StockHistoryView`.

### "Virtual" movements

`Movement.virtual=True` represents a hypothetical/simulated trade. Most aggregation views accept `?include_virtual=true`. `ETFAllocationView` returns both real and `sim_*` versions when virtual movements exist, so the UI can show "current vs. proposed" allocation side-by-side.

### History views (`StockHistoryView`, `PortfolioReturnHistoryView`, `PortfolioGrossHistoryView`)

All three rely on `_compute_portfolio_history()` (or `_refresh_price_history()`) in `nala/views/common.py`. The pattern: persist `StockPriceHistory` once, then on each request only fetch the gap from the last cached date to yesterday (a recent day Yahoo still lists with a NaN close is retried, at most hourly, instead of being marked fetched). Per-day market value is reconstructed by replaying movements forward over the trading days, forward-filling prices. The last day's value uses `stock.current_value` (live) instead of cached close, so totals match the rest of the UI.

`?resolution=hourly` (sent by the frontend on the 1M/3M ranges only, see `src/utils/dateAxis.js`) replays the same movements over hourly points instead: Yahoo 1h bars kept in `StockIntradayPrice` for the last 100 days, refreshed at most every 30 min per stock. Movements (dated by day) count from the first point of their day; points are UTC datetimes, returned as `YYYY-MM-DDTHH:MMZ`. The price-point logic (`build_price_timeline`, hourly refresh, fallbacks to daily closes) lives in `nala/price_history.py`.

Filters supported across these views: `?user_ids=1,2` (CSV) and `?platform_ids=1&platform_ids=2` (repeated). Helpers `_parse_user_ids`, `_filter_by_users`, `_parse_platform_ids` enforce the convention.

### Background tasks

Huey is configured with SQLite (`huey.db`) and runs via the `investments-huey` systemd unit (or `python manage.py run_huey` locally). In `DEBUG=True`, `HUEY['immediate']` is on, so tasks execute synchronously. Currently one periodic task: `nala/tasks.py::notify_expiring_savings_accounts` (daily 08:00 UTC) sends an HTML email via raw `smtplib` using `SMTP_*` settings.

## Frontend architecture

Routing is centralized in `src/components/layout/KolaContent.js` — every screen is a `<ProtectedRoute>` wrapper around a page from `src/pages/kola/`. Screens are exported as ALL-CAPS aliases from `src/pages/kola/index.js` and matched to `/UPPERCASE/` URLs. Auth state, locale, privacy mode, user filter, and portfolio filter are all React contexts wrapped in `App.js`; consume them via the hooks in `src/hooks/` (e.g. `useUserFilter`, `usePrivacy`).

API base URL comes from `REACT_APP_API_URL` (build-time env). JWT refresh is handled with `axios-auth-refresh`. Charts use `@mui/x-charts`; tables use AntD. The `config-overrides.js` is required to make MUI X Charts' ESM imports work with CRA's webpack 5.

## Things to know before editing

- `Stock.current_value` falls back to the latest `Movement.unit_value` when Yahoo fails, and writes a `DataQualityLog` row each time. Don't add a second fallback — investigate the yfinance failure instead.
- Aggregation views (Performance, Portfolio, history) iterate movements in Python after a `.values()` query; they're not pure ORM. When changing tax/dividend math, change all relevant views — `PerformanceView`, `PortfolioView`, and the history views each compute net values independently.
- `tax_percentage = 0.26` is hardcoded as a class attribute on `Stock` and `SavingsAccount`. There is no per-user tax rate.
- The `/api/bulk-invest/` endpoint creates `BUY` movements with `fee=0`. If fees become required, the simulator UI also has to send them.
- `last_etf_sync` on `Stock` is the timestamp of the last successful scrape of country/sector allocations — surfaced in `ETFAllocationView` so the UI can display freshness.
