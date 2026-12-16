# Investments

A self-hosted tracker for a household's whole portfolio: ETFs, stocks, gold, crypto, bonds and savings accounts, in one place and **net of taxes**.

You record what you buy and sell; the app fetches the prices and works out what it's all worth, how much you really gained, where your money is exposed and where it could be in 30 years.

![Portfolio overview](docs/screenshots/portfolio.png)

> The tax rules are the Italian ones (26 % on gains, 12.5 % on government bonds, *disaggio*, *rateo*) and everything is converted to euro. All the data in the screenshots is made up.

## What it does

- **Portfolio** – every asset class in one table: invested, net gain, yearly return, weight.
- **Performance** – gross and net result per asset or per broker, with fees, dividends and taxes.
- **History charts** – value, gain in € and return in %, from one month to the whole history; compare assets or brokers and overlay world events.
- **Allocation** – real exposure by country, continent and sector, looking inside the ETFs.
- **What-if** – add *virtual* trades and compare the allocation before and after, without touching the real data.
- **Saving plan** – define the monthly purchases once, rebalance them against the allocation, and record them in bulk.
- **Bonds** – fixed, zero-coupon and step-up bonds projected to maturity, after tax.
- **Bond screener** – over a thousand bonds listed on MOT and EuroTLX, ranked by net yield.
- **Savings accounts** – fixed-term deposits with progress and net interest, plus an email on the day they expire.
- **Wealth projection** – where you could be in 5 to 40 years, with optimistic and pessimistic scenarios.
- **More than one person** – each has their own login; view everybody together or filter by person.
- **Privacy mode** – one click hides every amount, for when someone is looking at your screen.

## Quick start

You need Python 3.11, Node.js 20 or later, and an internet connection (prices come from Yahoo Finance).

**Backend**, from the repository root:

```bash
python3.11 -m venv .venv
source .venv/bin/activate
cd investments-django
pip install -r requirements.txt
cp leipzig/settings_local.sample.py leipzig/settings_local.py   # SQLite, debug on
python manage.py migrate
python manage.py seed_demo     # optional: demo data, only into an empty database
python manage.py runserver
```

**Frontend**, in a second terminal:

```bash
cd investments-react
npm ci
npm start
```

Open <http://localhost:3000> and log in as `demo.user` (or `jane.doe`), password `demo`.

### Using your own data

Start from an empty database: delete `investments-django/investments-dev.sqlite3`, run `python manage.py migrate` again and create your user with `python manage.py createsuperuser`. The username is `firstname.lastname`, in lower case. Then, in the app:

1. add your brokers and banks in **Trading Platforms**;
2. add what you own in **Assets**, with the Yahoo Finance ticker (e.g. `VWCE.DE`) and, for ETFs, the ISIN;
3. enter your trades in **Movements**, and your bonds and deposits in their own sections.

To run it permanently on a server, follow the [deployment guide](docs/deployment.md).

## Screenshots

### Wealth projection

![Wealth projection](docs/screenshots/projection.png)

### Performance

![Performance](docs/screenshots/performance.png)

### History charts

| Value by asset | Value vs. invested |
| --- | --- |
| ![History](docs/screenshots/history.png) | ![Value](docs/screenshots/value.png) |

| Gain in € | Return in %, asset by asset |
| --- | --- |
| ![Gain in euro](docs/screenshots/return-eur.png) | ![Return comparison](docs/screenshots/return-compare.png) |

### Allocation

The current exposure, and the same with two simulated purchases:

| Current | With virtual trades |
| --- | --- |
| ![Current allocation](docs/screenshots/allocation.png) | ![Virtual allocation](docs/screenshots/allocation-virtual.png) |

Scaling the saving plan while watching its effect on the allocation:

![Recurring purchases](docs/screenshots/allocation-recurring.png)

### Bonds

![Bond screener](docs/screenshots/bond-screener.png)

| Net yield by maturity | Return calculator |
| --- | --- |
| ![Yield chart](docs/screenshots/bond-screener-chart.png) | ![Bond detail](docs/screenshots/bond-detail.png) |

![Bond performance](docs/screenshots/bond-performance.png)

| Catalog | Purchases |
| --- | --- |
| ![Bond catalog](docs/screenshots/bond-catalog.png) | ![Bond purchases](docs/screenshots/bond-purchases.png) |

### Savings accounts

![Savings performance](docs/screenshots/savings-performance.png)

![Savings accounts](docs/screenshots/savings.png)

### Data entry

| Assets | Movements |
| --- | --- |
| ![Assets](docs/screenshots/assets.png) | ![Movements](docs/screenshots/movements.png) |

| Saving plan | World events |
| --- | --- |
| ![Saving plan](docs/screenshots/saving-plan.png) | ![World events](docs/screenshots/world-events.png) |

### Privacy mode

![Privacy mode](docs/screenshots/privacy.png)

## How it works

| Part | Built with |
| --- | --- |
| `investments-django/` | Django 5, Django REST Framework, JWT login, Huey for scheduled tasks |
| `investments-react/` | React 18, Ant Design, MUI X Charts |
| `scriptable/` | an iPhone home screen widget for [Scriptable](https://scriptable.app) showing the portfolio return |

Nothing is stored pre-computed: the recorded movements are the source of truth and every figure is derived from them. [CLAUDE.md](CLAUDE.md) describes the architecture in detail.

The market data comes from:

- [Yahoo Finance](https://finance.yahoo.com), through [yfinance](https://github.com/ranaroussi/yfinance): prices and price history;
- [justETF](https://www.justetf.com): countries and sectors inside the ETFs;
- [Simple Tools for Investors](https://www.simpletoolsforinvestors.eu): the bonds in the screener;
- [ExchangeRate-API](https://www.exchangerate-api.com): currency conversion.

These are third-party services with their own terms of use, and the app is meant for personal use.

## Before you rely on it

- **Keep it on a private network** (LAN or VPN). Every endpoint requires a login, but the setup described here has no HTTPS and wasn't hardened for the open internet.
- **Set your own `SECRET_KEY`** outside local development: it signs the login tokens, and with the default one, which is public, anyone could forge them.
- **Every logged-in person sees everyone's data.** Users are a filter, not a permission.
- **The figures are estimates**, not tax or investment advice.

## Tests

```bash
cd investments-django && python manage.py test
cd investments-react && npm test
```

## License

[GNU AGPL-3.0](LICENSE). You can use, change and share the app, also commercially, as long as it stays open: if you distribute a modified version, or let others use it over a network, you have to offer them its source code under the same license.
