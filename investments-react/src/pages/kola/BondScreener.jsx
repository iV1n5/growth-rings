import React, {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
} from "react";
import { Link } from "react-router-dom";
import dayjs from "dayjs";
import {
  Table,
  Button,
  Tooltip,
  Modal,
  DatePicker,
  Input,
  Typography,
  Tag,
  Popconfirm,
  Alert,
  Space,
  Pagination,
  message,
} from "antd";
import { SearchOutlined } from "@ant-design/icons";
import axiosService from "../../helpers/axios";
import { createStringSorter, createDateSorter } from "../../utils";
import TravelExploreIcon from "@mui/icons-material/TravelExplore";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import SyncIcon from "@mui/icons-material/Sync";
import ScatterPlotIcon from "@mui/icons-material/ScatterPlot";
import FilterAltOffIcon from "@mui/icons-material/FilterAltOff";
import PlaylistAddIcon from "@mui/icons-material/PlaylistAdd";
import PlaylistAddCheckIcon from "@mui/icons-material/PlaylistAddCheck";
import MarketBondDetailModal from "../../components/bonds/MarketBondDetailModal";
import BondYieldScatter from "../../components/bonds/BondYieldScatter";
import {
  formatNumber,
  formatDate,
  countryLabel,
  countryFlag,
  CountryName,
  IssuerTypeTag,
  CouponTypeTag,
  VolumeBars,
  ISSUER_TYPES,
  COUPON_TYPES,
  MARKET_LABELS,
  currencySymbol,
  freshness,
} from "../../components/bonds/marketBondUi";

const { Text, Title, Paragraph } = Typography;
const { RangePicker } = DatePicker;

const API = {
  list: "nala/api/bond-market/",
  sync: "nala/api/bond-market/sync/",
  addToCatalog: (isin) => `nala/api/bond-market/${isin}/add-to-catalog/`,
  preferences: "nala/api/preferences/bond-screener-filters/",
};

// The AntD column filters, keyed by column key. Remembered per user on the
// backend (UserPreference) so they follow you across devices. The free-text
// search is deliberately not remembered.
const PREFS_VERSION = 2;
const DEFAULT_FILTERS = { currency: ["EUR"] };

// Numeric sort that keeps missing values at the bottom in both directions
// (AntD negates the comparator for "descend").
const nullsLastSorter = (field) => (a, b, order) => {
  const av = a[field];
  const bv = b[field];
  if (av == null && bv == null) return 0;
  if (av == null) return order === "ascend" ? 1 : -1;
  if (bv == null) return order === "ascend" ? -1 : 1;
  return av - bv;
};

// "{label} (count)" filter entries for a field, most frequent first.
const countedFilters = (rows, field, label = (v) => v, sort = "count") => {
  const counts = new Map();
  rows.forEach((r) => {
    const v = r[field];
    if (v != null && v !== "") counts.set(v, (counts.get(v) || 0) + 1);
  });
  const entries = [...counts.entries()];
  entries.sort(
    sort === "value"
      ? (a, b) => (a[0] > b[0] ? 1 : -1)
      : (a, b) => b[1] - a[1],
  );
  return entries.map(([v, n]) => ({ text: `${label(v)} (${n})`, value: v }));
};

const REGION_ORDER = [
  "Europe",
  "North America",
  "South America",
  "Asia",
  "Africa",
  "Oceania",
  "International",
  "Other",
];

// Column filter predicates, keyed by column key: used by the table's onFilter
// and to give the chart the same rows the table shows (all pages).
const FILTER_FNS = {
  issuer: (value, r) => r.issuer_code === value,
  // Tree keys: "region:Europe" (whole region ticked) or "country:IT".
  country: (value, r) =>
    value.startsWith("region:")
      ? r.region === value.slice(7)
      : r.country === value.slice(8),
  issuer_type: (value, r) => r.issuer_type === value,
  coupon_type: (value, r) => r.coupon_type === value,
  // A single "from~to" value; ISO dates compare correctly as strings.
  maturity_date: (value, r) => {
    const [from, to] = value.split("~");
    return (!from || r.maturity_date >= from) && (!to || r.maturity_date <= to);
  },
  currency: (value, r) => r.currency === value,
  markets: (value, r) => r.markets.includes(value),
  volume_rating: (value, r) => (r.volume_rating ?? 0) >= value,
};

// Same semantics as AntD: a row passes a column when any selected value matches.
const applyFilters = (rows, filters) => {
  const active = Object.entries(filters).filter(([k, v]) => FILTER_FNS[k] && v?.length);
  if (!active.length) return rows;
  return rows.filter((r) => active.every(([k, values]) => values.some((v) => FILTER_FNS[k](v, r))));
};

// Saved filters for columns that no longer exist are dropped.
const knownFilters = (saved) =>
  Object.fromEntries(Object.entries(saved).filter(([k]) => k in FILTER_FNS));

// Maturity filter: a single "from~to" value (either side may be empty).
// Presets all start 1 year from today; the last one has no end.
const maturityPresets = () => {
  const from = dayjs().add(1, "year");
  return [
    ...[3, 5, 10, 20].map((n) => ({
      label: `1 – ${n} years`,
      value: [from, dayjs().add(n, "year")],
    })),
    { label: "Over 1 year", value: [from, null] },
  ];
};

const MaturityFilter = ({ selectedKeys, setSelectedKeys, confirm, clearFilters }) => {
  const [from, to] = (selectedKeys[0] || "~").split("~");
  // The calendar covers the OK button. By default it only closes once both
  // dates were picked in the same session, so changing just the end date
  // jumped back to the start and left it open: close it on any end pick
  // (committing the range ourselves, as closing it from outside discards it).
  const [calendarOpen, setCalendarOpen] = useState(false);
  const select = (range) => {
    let f = range?.[0] ? range[0].format("YYYY-MM-DD") : "";
    let t = range?.[1] ? range[1].format("YYYY-MM-DD") : "";
    if (f && t && f > t) [f, t] = [t, f];
    setSelectedKeys(f || t ? [`${f}~${t}`] : []);
  };
  return (
    <div style={{ padding: 8 }} onKeyDown={(e) => e.stopPropagation()}>
      <RangePicker
        format="DD/MM/YYYY"
        allowEmpty={[true, true]}
        presets={maturityPresets()}
        open={calendarOpen}
        onOpenChange={setCalendarOpen}
        onCalendarChange={(range, _strings, info) => {
          if (info?.range !== "end") return;
          select(range);
          setCalendarOpen(false);
        }}
        value={[from ? dayjs(from) : null, to ? dayjs(to) : null]}
        onChange={select}
      />
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8 }}>
        <Button
          type="link"
          size="small"
          disabled={!selectedKeys.length}
          onClick={() => {
            clearFilters?.();
            confirm();
          }}
        >
          Reset
        </Button>
        <Button type="primary" size="small" onClick={() => confirm()}>
          OK
        </Button>
      </div>
    </div>
  );
};

// Drag a modal by its title: spread `handleProps` on the title and wrap the
// modal with `modalRender`. The pointer is kept inside the window, so the
// title (the only handle) can't be dragged out of reach.
const useDrag = () => {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const offsetRef = useRef(offset);
  offsetRef.current = offset;
  const onMouseDown = useCallback((e) => {
    if (e.button !== 0) return;
    e.preventDefault(); // no text selection while dragging
    const start = { x: e.clientX, y: e.clientY };
    const base = offsetRef.current;
    const clamp = (v, max) => Math.min(Math.max(v, 0), max);
    const move = (ev) =>
      setOffset({
        x: base.x + clamp(ev.clientX, window.innerWidth) - start.x,
        y: base.y + clamp(ev.clientY, window.innerHeight) - start.y,
      });
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  }, []);
  return {
    reset: () => setOffset({ x: 0, y: 0 }),
    handleProps: { onMouseDown, style: { cursor: "move", userSelect: "none" } },
    modalRender: (node) => (
      <div style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}>{node}</div>
    ),
  };
};

// ---------------------------------------------------------------------------
// Info modal content. Keep in sync with the columns below.

const COLUMN_DOCS = [
  { name: "Name", desc: "The source's description, on one line (hover for the full name); the ISIN and issuer are in the detail view. Its filter lists the issuers, to hide or keep specific ones. T2 / Junior = subordinated debt." },
  { name: "Country", desc: "Country of the issuer — the state for government bonds, the group's home country for companies. European institutions (EU, EIB, EFSF, ESM, EBRD) count as Europe; the World Bank group is International. The filter is a tree: tick Europe to take all of it, then untick e.g. Romania." },
  { name: "Type", desc: "Gov = government, Supra = supranational, Corp = corporate. Government and supranational bonds are taxed at 12,5%, corporate at 26%." },
  { name: "Coupon type", desc: "Fixed · Step (step-up / step-down, the changing coupons are already in the net yield) · Zero (zero coupon) · Inflation (BTP Italia / BTP€i — projected without indexation, so their net yield is understated). The coupon rate is in the name." },
  { name: "Maturity", desc: "Redemption date and years left. The filter takes a date range (either side open); the presets all start 1 year from today (1 – 3, 1 – 5, 1 – 10, 1 – 20 years, or over 1 year)." },
  { name: "Price", desc: "Clean price per 100 of nominal, in the bond's currency: € 61,77 means € 617,70 for a 1.000 lot. Grey italic = reference price (no trades today); orange = not in euro, so exchange-rate risk the yield doesn't include. Its filter is the currency — EUR by default." },
  { name: "Market", desc: "MOT (Borsa Italiana's retail bond market) or EuroTLX." },
  { name: "VR", desc: "Volume rating 0–4, the source's liquidity score from the average daily traded volume: red 1 → orange 2 → lime 3 → green 4. The filter is a minimum. Low-rated bonds trade rarely and usually have a wide bid/ask spread." },
  { name: "Net yield", desc: "Our buy-and-hold net yearly return — see above. Default sort." },
];

export default function BondScreener() {
  const [bonds, setBonds] = useState([]);
  const [lastSync, setLastSync] = useState(null);
  const [lastAttempt, setLastAttempt] = useState(null);
  const [minMonths, setMinMonths] = useState(6);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [adding, setAdding] = useState(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [detailIsin, setDetailIsin] = useState(null);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [chartOpen, setChartOpen] = useState(false);
  const [chartReady, setChartReady] = useState(false);
  const [chartHeight, setChartHeight] = useState(560);
  const chartDrag = useDrag();
  const [pager, setPager] = useState({ current: 1, pageSize: 15 });
  const prefsLoaded = useRef(false);
  const lastSavedPrefs = useRef(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axiosService.get(API.list);
      setBonds(res.data.bonds);
      setLastSync(res.data.last_sync);
      setLastAttempt(res.data.last_attempt);
      if (res.data.min_months_to_maturity) setMinMonths(res.data.min_months_to_maturity);
    } catch (e) {
      console.error("Failed to fetch market bonds:", e);
      message.error("Failed to load market bonds");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Load the remembered filters once, then save every change (debounced).
  useEffect(() => {
    axiosService
      .get(API.preferences)
      .then((res) => {
        const saved = res.data?.value;
        if (saved?.version === PREFS_VERSION && saved.filters) {
          const savedFilters = knownFilters(saved.filters);
          lastSavedPrefs.current = JSON.stringify(savedFilters);
          setFilters(savedFilters);
        }
      })
      .catch((e) => console.error("Failed to load screener filters:", e))
      .finally(() => {
        prefsLoaded.current = true;
      });
  }, []);

  useEffect(() => {
    if (!prefsLoaded.current) return;
    const json = JSON.stringify(filters);
    if (json === lastSavedPrefs.current) return;
    const t = setTimeout(() => {
      axiosService
        .put(API.preferences, { value: { version: PREFS_VERSION, filters } })
        .then(() => {
          lastSavedPrefs.current = json;
        })
        .catch((e) => console.error("Failed to save screener filters:", e));
    }, 700);
    return () => clearTimeout(t);
  }, [filters]);

  const handleTableChange = useCallback((pagination, tableFilters) => {
    // AntD goes back to page 1 when a filter changes.
    setPager({ current: pagination.current, pageSize: pagination.pageSize });
    // Drop empty entries so "no filter" compares equal across changes.
    const next = Object.fromEntries(
      Object.entries(tableFilters).filter(([, v]) => v && v.length),
    );
    setFilters((prev) =>
      JSON.stringify(prev) === JSON.stringify(next) ? prev : next,
    );
  }, []);

  const sync = useCallback(async () => {
    setSyncing(true);
    try {
      const res = await axiosService.post(API.sync, {});
      message.success(`Synced ${res.data.bonds_count} bonds`);
    } catch (e) {
      message.error(
        `Sync failed: ${e?.response?.data?.message || e.message || "unknown error"}`,
      );
    } finally {
      await fetchData();
      setSyncing(false);
    }
  }, [fetchData]);

  // Returns true when the bond is (now) in the catalog.
  const addToCatalog = useCallback(async (bond) => {
    setAdding(bond.isin);
    const markInCatalog = () =>
      setBonds((prev) =>
        prev.map((b) => (b.isin === bond.isin ? { ...b, in_catalog: true } : b)),
      );
    try {
      await axiosService.post(API.addToCatalog(bond.isin), {});
      markInCatalog();
      message.success(`${bond.name} added to the catalog`);
      return true;
    } catch (e) {
      if (e?.response?.status === 409) {
        markInCatalog();
        message.info(`${bond.name} is already in the catalog`);
        return true;
      }
      const data = e?.response?.data;
      message.error(
        data?.detail ||
          (data && typeof data === "object"
            ? Object.values(data).flat().join(" ")
            : "Failed to add the bond to the catalog"),
      );
      return false;
    } finally {
      setAdding(null);
    }
  }, []);

  // ---- search (column filters are applied by the table itself) -------------

  const searched = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return bonds;
    return bonds.filter((b) =>
      `${b.isin} ${b.name} ${b.issuer_name} ${countryLabel(b.country)}`
        .toLowerCase()
        .includes(q),
    );
  }, [bonds, search]);

  // What the table shows across all its pages: for the pager and the chart.
  const filtered = useMemo(() => applyFilters(searched, filters), [searched, filters]);
  const maxPage = Math.max(1, Math.ceil(filtered.length / pager.pageSize));
  const currentPage = Math.min(pager.current, maxPage);

  // ---- filter options, derived from the data ---------------------------------

  const countryTree = useMemo(() => {
    const byRegion = new Map();
    bonds.forEach((b) => {
      const region = byRegion.get(b.region) || new Map();
      region.set(b.country, (region.get(b.country) || 0) + 1);
      byRegion.set(b.region, region);
    });
    return [...byRegion.entries()]
      .sort((a, b) => REGION_ORDER.indexOf(a[0]) - REGION_ORDER.indexOf(b[0]))
      .map(([region, countries]) => ({
        text: region,
        value: `region:${region}`,
        children: [...countries.entries()]
          .sort((a, b) => countryLabel(a[0]).localeCompare(countryLabel(b[0])))
          .map(([code, n]) => ({
            text: `${countryFlag(code)} ${countryLabel(code)} (${n})`,
            value: `country:${code}`,
          })),
      }));
  }, [bonds]);

  const issuerFilters = useMemo(() => {
    const byCode = new Map();
    bonds.forEach((b) => {
      const o = byCode.get(b.issuer_code) || { name: b.issuer_name || b.issuer_code, n: 0 };
      o.n += 1;
      byCode.set(b.issuer_code, o);
    });
    return [...byCode.entries()]
      .sort((a, b) => a[1].name.localeCompare(b[1].name))
      .map(([code, o]) => ({ text: `${o.name} (${o.n})`, value: code }));
  }, [bonds]);

  const filtersActive =
    JSON.stringify(filters) !== JSON.stringify(DEFAULT_FILTERS) || !!search;

  // ---- columns ---------------------------------------------------------------

  const fv = (key) => filters[key] ?? null;

  const columns = [
    {
      title: "Name",
      dataIndex: "name",
      // Keyed "issuer" because its filter picks issuers (saved filters use it).
      key: "issuer",
      fixed: "left",
      width: 330,
      sorter: createStringSorter("name"),
      showSorterTooltip: false,
      filters: issuerFilters,
      filterMode: "tree",
      filterSearch: true,
      filteredValue: fv("issuer"),
      onFilter: FILTER_FNS.issuer,
      // One line: long names are cut with an ellipsis (full name on hover).
      render: (v, r) => (
        <div style={{ display: "flex", alignItems: "center", gap: 6, maxWidth: 314 }}>
          {r.seniority && r.seniority !== "Senior" && (
            <Tooltip title="Subordinated debt">
              <Tag color="volcano" style={{ marginInlineEnd: 0 }}>
                {r.seniority}
              </Tag>
            </Tooltip>
          )}
          <Text ellipsis={{ tooltip: v }} style={{ flex: 1, minWidth: 0 }}>
            {v}
          </Text>
        </div>
      ),
    },
    {
      title: "Country",
      dataIndex: "country",
      key: "country",
      sorter: (a, b) => countryLabel(a.country).localeCompare(countryLabel(b.country)),
      showSorterTooltip: false,
      filters: countryTree,
      filterMode: "tree",
      filterSearch: true,
      filteredValue: fv("country"),
      onFilter: FILTER_FNS.country,
      render: (v) => <CountryName code={v} />,
    },
    {
      title: "Type",
      dataIndex: "issuer_type",
      key: "issuer_type",
      align: "center",
      filters: countedFilters(bonds, "issuer_type", (v) => ISSUER_TYPES[v]?.full || v),
      filteredValue: fv("issuer_type"),
      onFilter: FILTER_FNS.issuer_type,
      render: (v) => <IssuerTypeTag type={v} />,
    },
    {
      title: "Coupon type",
      dataIndex: "coupon_type",
      key: "coupon_type",
      align: "center",
      width: 95, // lets the header wrap onto two lines
      filters: countedFilters(bonds, "coupon_type", (v) => COUPON_TYPES[v]?.label || v),
      filteredValue: fv("coupon_type"),
      onFilter: FILTER_FNS.coupon_type,
      render: (v) => <CouponTypeTag type={v} />,
    },
    {
      title: "Maturity",
      dataIndex: "maturity_date",
      key: "maturity_date",
      align: "center",
      sorter: createDateSorter("maturity_date"),
      showSorterTooltip: false,
      filterDropdown: (props) => <MaturityFilter {...props} />,
      filteredValue: fv("maturity_date"),
      onFilter: FILTER_FNS.maturity_date,
      render: (v, r) => (
        <span style={{ whiteSpace: "nowrap" }}>
          {formatDate(v)}
          {r.years_to_maturity != null && (
            <Text type="secondary" style={{ fontSize: 12, marginLeft: 6 }}>
              {formatNumber(r.years_to_maturity, 1)}y
            </Text>
          )}
        </span>
      ),
    },
    {
      title: (
        <Tooltip title="Clean price per 100 of nominal, in the bond's currency (€ 61,77 = € 617,70 for a 1.000 lot). Filter by currency.">
          Price
        </Tooltip>
      ),
      dataIndex: "price",
      // Keyed "currency": the column carries the currency filter.
      key: "currency",
      align: "right",
      sorter: nullsLastSorter("price"),
      showSorterTooltip: false,
      filters: countedFilters(bonds, "currency"),
      filterSearch: true,
      filteredValue: fv("currency"),
      onFilter: FILTER_FNS.currency,
      render: (v, r) => {
        const text = `${currencySymbol(r.currency)} ${formatNumber(v, 2)}`;
        if (r.price_type === "RP")
          return (
            <Tooltip title="Reference price — no trades today">
              <Text type="secondary" italic style={{ whiteSpace: "nowrap" }}>
                {text}
              </Text>
            </Tooltip>
          );
        return (
          <Text
            type={r.currency === "EUR" ? undefined : "warning"}
            style={{ whiteSpace: "nowrap" }}
          >
            {text}
          </Text>
        );
      },
    },
    {
      title: "Market",
      dataIndex: "markets",
      key: "markets",
      align: "center",
      filters: Object.entries(MARKET_LABELS).map(([value, text]) => ({ text, value })),
      filteredValue: fv("markets"),
      onFilter: FILTER_FNS.markets,
      render: (v) =>
        v.map((m) => (
          <Tag key={m} bordered={false} style={{ marginInlineEnd: 2 }}>
            {MARKET_LABELS[m] || m}
          </Tag>
        )),
    },
    {
      title: "VR",
      dataIndex: "volume_rating",
      key: "volume_rating",
      align: "center",
      sorter: nullsLastSorter("volume_rating"),
      showSorterTooltip: false,
      filters: [1, 2, 3, 4].map((n) => ({ text: n === 4 ? "4" : `≥ ${n}`, value: n })),
      filterMultiple: false,
      filteredValue: fv("volume_rating"),
      onFilter: FILTER_FNS.volume_rating,
      render: (v) => <VolumeBars value={v} />,
    },
    {
      title: (
        <Tooltip title="Our buy-and-hold net yearly return, coupons not reinvested (same as Bond Performance → Net Yearly %)">
          Net yield
        </Tooltip>
      ),
      dataIndex: "net_yield",
      key: "net_yield",
      align: "right",
      fixed: "right",
      width: 95,
      defaultSortOrder: "descend",
      sorter: nullsLastSorter("net_yield"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d0e0f0" } }),
      onCell: () => ({ style: { backgroundColor: "#f3f8fd" } }),
      render: (v) =>
        v == null ? (
          <Tooltip title="The source publishes no cash flows for this bond">
            <Text type="secondary">n/a</Text>
          </Tooltip>
        ) : (
          <Text strong type={v < 0 ? "danger" : "success"}>
            {formatNumber(v, 2)} %
          </Text>
        ),
    },
    {
      title: "",
      key: "actions",
      fixed: "right",
      width: 40,
      align: "center",
      // Stop clicks (incl. the Popconfirm, rendered in a portal) from also
      // opening the row's detail modal.
      render: (_, r) => (
        <span
          style={{ display: "inline-flex", gap: 4 }}
          onClick={(e) => e.stopPropagation()}
        >
          {r.in_catalog ? (
            <Tooltip title="In your Bond Catalog">
              <Link to="/bonds/">
                <PlaylistAddCheckIcon
                  sx={{ fontSize: 20, verticalAlign: "middle", color: "#52c41a" }}
                />
              </Link>
            </Tooltip>
          ) : (
            <Popconfirm
              title="Add to the Bond Catalog?"
              description={
                <div style={{ maxWidth: 280 }}>
                  {r.name}
                  <br />
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    Coupon, frequency, issue / redemption price and tax rate
                    are filled in from the market data.
                  </Text>
                </div>
              }
              okText="Add"
              onConfirm={() => addToCatalog(r)}
            >
              <Tooltip title="Add to your Bond Catalog">
                <Button
                  type="text"
                  size="small"
                  loading={adding === r.isin}
                  style={{ padding: 0, height: "auto", minWidth: 0 }}
                  icon={
                    <PlaylistAddIcon
                      sx={{ fontSize: 20, verticalAlign: "middle", color: "#1677ff" }}
                    />
                  }
                />
              </Tooltip>
            </Popconfirm>
          )}
        </span>
      ),
    },
  ];

  // ---- render ----------------------------------------------------------------

  const syncedAt = lastSync?.finished_at;
  const fresh = freshness(syncedAt);
  const failedLatest =
    lastAttempt && !lastAttempt.success && lastAttempt.started_at !== lastSync?.started_at;

  return (
    <div>
      <h1>
        <TravelExploreIcon
          sx={{ fontSize: 28, verticalAlign: "middle", mr: 1, mb: "2px" }}
        />{" "}
        Bond Screener
      </h1>

      {failedLatest && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          message={`The last sync (${dayjs(lastAttempt.started_at).format(
            "DD/MM/YYYY HH:mm",
          )}) failed — showing the previous data`}
          description={lastAttempt.message}
        />
      )}

      {/* Same header layout as EditableTable: actions left, search right. */}
      <div
        style={{
          marginBottom: 8,
          marginTop: 24,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <Space size={12} align="center">
          <Button
            size="small"
            icon={<SyncIcon sx={{ fontSize: 16 }} />}
            loading={syncing}
            onClick={sync}
          >
            Sync
          </Button>
          <Button
            size="small"
            icon={<ScatterPlotIcon sx={{ fontSize: 16 }} />}
            disabled={!bonds.length}
            onClick={() => {
              chartDrag.reset();
              // As tall as the window allows (title and margins ≈ 200px).
              setChartHeight(Math.max(380, Math.min(720, window.innerHeight - 200)));
              setChartOpen(true);
            }}
          >
            Chart
          </Button>
          <Tooltip title="How the columns, filters and chart work">
            <InfoOutlinedIcon
              onClick={() => setInfoOpen(true)}
              sx={{ fontSize: 18, color: "#888", cursor: "pointer", verticalAlign: "middle" }}
            />
          </Tooltip>
        </Space>
        <Space size={8} align="center">
          <Tooltip title={filtersActive ? "Reset filters and search" : "No filters to reset"}>
            <Button
              size="small"
              type="text"
              disabled={!filtersActive}
              icon={<FilterAltOffIcon sx={{ fontSize: 18 }} />}
              onClick={() => {
                setFilters(DEFAULT_FILTERS);
                setSearch("");
                setPager((p) => ({ ...p, current: 1 }));
              }}
            />
          </Tooltip>
          <Input
            placeholder="Search..."
            value={search}
            allowClear
            onChange={(e) => {
              setSearch(e.target.value);
              setPager((p) => ({ ...p, current: 1 }));
            }}
            prefix={<SearchOutlined />}
            size="small"
            style={{ width: "16em" }}
          />
        </Space>
      </div>

      <Table
        className="custom-table-header"
        rowKey="isin"
        size="small"
        columns={columns}
        dataSource={searched}
        loading={loading}
        onChange={handleTableChange}
        onRow={(r) => ({
          onClick: () => setDetailIsin(r.isin),
          style: { cursor: "pointer" },
        })}
        scroll={{ x: "max-content" }}
        locale={{
          emptyText: (
            <div style={{ height: "4em" }}>
              {bonds.length ? "no bonds match the filters" : "no data — press Sync"}
            </div>
          ),
        }}
        // The table still pages the rows, but its own pager is hidden: the
        // one below shares a line with the sync date.
        pagination={{ current: currentPage, pageSize: pager.pageSize, position: ["none"] }}
      />

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
          flexWrap: "wrap",
          margin: "16px 0",
        }}
      >
        <Tooltip
          title={
            syncedAt ? (
              <>
                Synced {dayjs(syncedAt).format("DD/MM/YYYY HH:mm")}
                {fresh.days ? ` (${fresh.days} day${fresh.days > 1 ? "s" : ""} ago)` : ""}
                <br />
                Market data as of {formatDate(lastSync.reference_date)}
                <br />
                {lastSync.bonds_count} bonds from simpletoolsforinvestors.eu
              </>
            ) : (
              "Press Sync to download the market data"
            )
          }
        >
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              color: fresh.color,
              fontSize: 13,
            }}
          >
            <span
              style={{ width: 8, height: 8, borderRadius: "50%", background: fresh.color }}
            />
            {syncedAt
              ? `Updated ${dayjs(syncedAt).format("DD/MM/YYYY HH:mm")}`
              : "Never synced"}
          </span>
        </Tooltip>
        <Pagination
          size="small"
          current={currentPage}
          pageSize={pager.pageSize}
          total={filtered.length}
          showSizeChanger
          pageSizeOptions={[10, 15, 20, 25, 50, 100, 500]}
          onChange={(current, pageSize) => setPager({ current, pageSize })}
          showTotal={(total) =>
            total === bonds.length ? `${total} bonds` : `${total} of ${bonds.length} bonds`
          }
        />
      </div>

      <Modal
        title={
          <div {...chartDrag.handleProps}>
            Net yield vs maturity{" "}
            <Text type="secondary" style={{ fontSize: 13, fontWeight: "normal" }}>
              {filtered.length} bonds — the table's filters and search, all pages
            </Text>
          </div>
        }
        open={chartOpen}
        onCancel={() => setChartOpen(false)}
        // The chart sizes itself to its container: mount it once the modal is
        // laid out, not during the opening animation.
        afterOpenChange={setChartReady}
        modalRender={chartDrag.modalRender}
        footer={null}
        width="min(1400px, 94vw)"
        style={{ top: 40 }}
        destroyOnClose
      >
        {chartReady ? (
          <BondYieldScatter bonds={filtered} onSelect={setDetailIsin} height={chartHeight} />
        ) : (
          <div style={{ height: chartHeight }} />
        )}
      </Modal>

      <MarketBondDetailModal
        isin={detailIsin}
        onClose={() => setDetailIsin(null)}
        onAddToCatalog={addToCatalog}
        adding={adding === detailIsin}
      />

      <Modal
        title="Bond Screener — columns and filters"
        open={infoOpen}
        onCancel={() => setInfoOpen(false)}
        footer={null}
        width={780}
      >
        <Paragraph type="secondary" style={{ marginTop: 0 }}>
          Every bond listed on Borsa Italiana's MOT and EuroTLX, from the daily
          CSV exports of simpletoolsforinvestors.eu. <Text strong>Sync</Text>{" "}
          downloads the latest data (a few seconds); the date of the last sync
          is under the table, on the left — green on the day, fading to red
          after a week. Bonds
          maturing within {minMonths} months are always hidden — annualising a
          tiny gain over a few weeks shows a misleadingly high yield. Click a
          row for the bond's details (ISIN, issuer, ratings) and to simulate
          your purchase: amount, price, what you pay, what you get back at
          maturity and the net yield.
        </Paragraph>

        <div
          style={{
            marginBottom: 16,
            padding: "10px 14px",
            background: "#f0f6ff",
            borderLeft: "3px solid #1677ff",
            borderRadius: 4,
            fontSize: 13,
          }}
        >
          <Title level={5} style={{ marginTop: 0, marginBottom: 8 }}>
            Net yield
          </Title>
          <Paragraph style={{ fontSize: 13, marginBottom: 0 }}>
            The same <Text italic>Net Yearly %</Text> as the Bond Performance
            page, for buying 10.000 nominal today (settling in T+2) at the price
            shown and holding to maturity:{" "}
            <Text code>(1 + Net Interest ÷ Cost Base) ^ (1 ÷ years) − 1</Text>.
            Coupons are <Text strong>not reinvested</Text> — they are simply
            added up — so on long, high-coupon bonds it is well below the usual
            yield to maturity, which assumes every coupon is reinvested. Taxes
            as in Bond Performance: coupon tax net of the accrued credit, the
            issue-discount (OID) tax and the capital-gain tax. Commissions are
            not included yet. Bonds without cash flows from the source (some
            callables) show <Text italic>n/a</Text> and sort last. In a
            bond's details you can enter the amount to invest and a price to
            see what you'd pay, what you'd get back at maturity and the net
            yield of that purchase.
          </Paragraph>
        </div>

        <Title level={5} style={{ marginBottom: 4, color: "#1677ff" }}>
          Chart
        </Title>
        <Paragraph style={{ fontSize: 13 }}>
          The <Text strong>Chart</Text> button plots every bond that passes
          the filters and the search (all pages, not just the one shown) by{" "}
          <Text strong>maturity</Text> — when the investment ends — against its{" "}
          <Text strong>net yield</Text> per year. Colour = Gov / Supra / Corp.
          The dashed <Text strong>trend</Text> is a least-squares fit through
          the dots shown, so it moves with the filters: a straight line or a
          log curve, whichever fits better (yields usually rise quickly on
          short maturities, then flatten). R² says how well it fits, from 0 to
          1 = perfectly. Dots above the trend pay more than other bonds ending
          around the same time; the tooltip says by how much, in percentage
          points, and the total net return to maturity. Hover a dot for the
          bond, click it for its details; drag the window by its title. Bonds
          without a projection are left out.
        </Paragraph>

        <Title level={5} style={{ marginBottom: 4, color: "#1677ff" }}>
          Columns and filters
        </Title>
        <Paragraph type="secondary" style={{ fontSize: 13 }}>
          Filter with the funnel icon in a column header; the search box (top
          right) matches ISIN, name, issuer and country, and the crossed-out
          funnel next to it resets filters and search. Filters are saved to
          your account, so they're the same on every device — the search is
          not.
        </Paragraph>
        {COLUMN_DOCS.map((f) => (
          <div key={f.name} style={{ marginBottom: 10 }}>
            <Text strong>{f.name}</Text>
            <div style={{ fontSize: 13 }}>{f.desc}</div>
          </div>
        ))}
      </Modal>
    </div>
  );
}
