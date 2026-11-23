import React, { useState, useCallback, useEffect, useMemo } from "react";
import axiosService from "../../helpers/axios";
import { Spin, Segmented, Select, Switch, Divider } from "antd";
import { LineChart, ChartsReferenceLine } from "@mui/x-charts";
import ShowChartIcon from "@mui/icons-material/ShowChart";
import { useUserFilter } from "../../hooks/userFilterContext";
import { usePortfolioFilter } from "../../hooks/portfolioFilterContext";
import ChartSideLegend from "../../components/layout/ChartSideLegend";

const RANGES = [
  { label: "1M", months: 1 },
  { label: "3M", months: 3 },
  { label: "6M", months: 6 },
  { label: "1Y", months: 12 },
  { label: "3Y", months: 36 },
  { label: "All", months: null },
];

const TYPE_LABELS = {
  STOCK: "Stocks",
  ETF: "ETF",
  ETC: "ETC",
  CRYPTO: "Crypto",
};

const fmtPct = (v) =>
  v != null ? `${v.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %` : "";
const fmtSignedPct = (v) => `${v >= 0 ? "+" : ""}${fmtPct(v)}`;
const pctColor = (v) => (v >= 0 ? "#52c41a" : "#f5222d");

const COLORS = ["#1890ff", "#52c41a", "#faad14", "#f5222d", "#722ed1", "#13c2c2", "#eb2f96", "#fa8c16", "#2f54eb", "#a0d911"];

export default function PortfolioReturn() {
  const [allDates, setAllDates] = useState([]);
  const [allStocks, setAllStocks] = useState([]);
  const [allPlatformSeries, setAllPlatformSeries] = useState([]);
  const [allStockPlatformSeries, setAllStockPlatformSeries] = useState([]);
  const [platforms, setPlatforms] = useState([]);
  const [worldEvents, setWorldEvents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [range, setRange] = useState("1Y");
  const [compareAssets, setCompareAssets] = useState(false);
  const [comparePlatforms, setComparePlatforms] = useState(false);
  const [showEvents, setShowEvents] = useState(true);
  const [normalizeMode, setNormalizeMode] = useState(false);
  const [rebaseMode, setRebaseMode] = useState(false);
  const { userIdsParam } = useUserFilter();
  const { selectedPlatformIds, setSelectedPlatformIds, selectedStockIds, setSelectedStockIds } = usePortfolioFilter();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const platformParam = selectedPlatformIds.length
        ? selectedPlatformIds.map((id) => `platform_ids=${id}`).join("&")
        : "";
      const [portfolioResponse, eventsResponse] = await Promise.all([
        axiosService.get(`nala/api/portfolio-return-history/?${userIdsParam}${platformParam ? `&${platformParam}` : ""}`),
        axiosService.get("nala/api/world-events/"),
      ]);
      setAllDates(portfolioResponse.data.dates || []);
      setAllStocks(portfolioResponse.data.stocks || []);
      setAllPlatformSeries(portfolioResponse.data.platform_series || []);
      setAllStockPlatformSeries(portfolioResponse.data.stock_platform_series || []);
      setPlatforms(portfolioResponse.data.platforms || []);
      const events = eventsResponse.data || [];
      console.log("PortfolioReturn: Fetched events", events);
      setWorldEvents(events);
    } catch (error) {
      console.error("Failed to fetch portfolio return:", error);
    } finally {
      setLoading(false);
    }
  }, [userIdsParam, selectedPlatformIds]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const effectiveIds = useMemo(() => {
    return selectedStockIds.length > 0 ? selectedStockIds : allStocks.map((s) => s.id);
  }, [selectedStockIds, allStocks]);

  // Platform options
  const platformOptions = useMemo(
    () => platforms.map((p) => ({ label: p.name, value: p.id })),
    [platforms]
  );

  // Build grouped options
  const selectOptions = useMemo(() => {
    const groups = {};
    allStocks.forEach((s) => {
      const type = s.stock_type || "Other";
      if (!groups[type]) groups[type] = [];
      groups[type].push({ label: s.name, value: s.id });
    });
    return Object.entries(groups).map(([type, options]) => ({
      label: TYPE_LABELS[type] || type,
      options,
    }));
  }, [allStocks]);

  // Compute aggregated returns from selected stocks
  const allReturns = useMemo(() => {
    if (!allStocks.length || !effectiveIds.length) return [];
    const selected = allStocks.filter((s) => effectiveIds.includes(s.id));
    if (!selected.length) return [];

    const len = allDates.length;

    // Pre-compute totals
    const totals = Array.from({ length: len }, (_, i) => {
      let mv = 0, ni = 0;
      for (const s of selected) { mv += s.market_values[i] || 0; ni += s.net_investments[i] || 0; }
      return { mv, ni };
    });

    // In normalize mode, divide by the last day's net investment (constant denominator)
    const lastNi = totals[len - 1]?.ni || 1;

    return totals.map(({ mv, ni }) => {
      const denominator = normalizeMode ? lastNi : ni;
      return denominator > 0 ? Math.round(((mv - ni) / denominator) * 10000) / 100 : null;
    });
  }, [allDates, allStocks, effectiveIds, normalizeMode]);

  // Compute per-stock-platform returns for dual compare mode
  const perStockPlatformReturns = useMemo(() => {
    if (!compareAssets || !comparePlatforms || !allStockPlatformSeries.length) return [];
    const filtered = allStockPlatformSeries.filter((sp) => effectiveIds.includes(sp.stock_id));
    return filtered.map((sp) => {
      const len = allDates.length;
      const lastNi = sp.net_investments[len - 1] || 1;
      const returns = [];
      for (let i = 0; i < len; i++) {
        const mv = sp.market_values[i] || 0;
        const ni = sp.net_investments[i] || 0;
        const denominator = normalizeMode ? lastNi : ni;
        returns.push(denominator > 0 ? Math.round(((mv - ni) / denominator) * 10000) / 100 : null);
      }
      return { name: sp.name, returns };
    });
  }, [compareAssets, comparePlatforms, allDates, allStockPlatformSeries, effectiveIds, normalizeMode]);

  // Compute per-stock returns for compare assets mode
  const perStockReturns = useMemo(() => {
    if (!compareAssets || !allStocks.length || !effectiveIds.length) return [];
    const selected = allStocks.filter((s) => effectiveIds.includes(s.id));
    return selected.map((s) => {
      const len = allDates.length;
      const lastNi = s.net_investments[len - 1] || 1;
      const returns = [];
      for (let i = 0; i < len; i++) {
        const mv = s.market_values[i] || 0;
        const ni = s.net_investments[i] || 0;
        const denominator = normalizeMode ? lastNi : ni;
        returns.push(denominator > 0 ? Math.round(((mv - ni) / denominator) * 10000) / 100 : null);
      }
      return { id: s.id, name: s.name, returns };
    });
  }, [compareAssets, allDates, allStocks, effectiveIds, normalizeMode]);

  // Compute per-platform returns for compare platforms mode
  const perPlatformReturns = useMemo(() => {
    if (!comparePlatforms || !allPlatformSeries.length) return [];
    return allPlatformSeries.map((p) => {
      const len = allDates.length;
      const lastNi = p.net_investments[len - 1] || 1;
      const returns = [];
      for (let i = 0; i < len; i++) {
        const mv = p.market_values[i] || 0;
        const ni = p.net_investments[i] || 0;
        const denominator = normalizeMode ? lastNi : ni;
        returns.push(denominator > 0 ? Math.round(((mv - ni) / denominator) * 10000) / 100 : null);
      }
      return { id: p.id, name: p.name, returns };
    });
  }, [comparePlatforms, allDates, allPlatformSeries, normalizeMode]);

  // First/last index where the filtered selection has any investment
  const selectionStartIdx = useMemo(() => {
    if (!allDates.length || !effectiveIds.length) return 0;
    const selected = allStocks.filter((s) => effectiveIds.includes(s.id));
    const idx = allDates.findIndex((_, i) => selected.some((s) => (s.net_investments[i] || 0) > 0));
    return idx === -1 ? 0 : idx;
  }, [allDates, allStocks, effectiveIds]);

  const selectionEndIdx = useMemo(() => {
    if (!allDates.length || !effectiveIds.length) return allDates.length;
    const selected = allStocks.filter((s) => effectiveIds.includes(s.id));
    let last = allDates.length - 1;
    for (; last > 0; last--) {
      if (selected.some((s) => (s.net_investments[last] || 0) > 0)) break;
    }
    return last + 1; // exclusive
  }, [allDates, allStocks, effectiveIds]);

  // Filter by selected range
  const rangeStartIdx = useMemo(() => {
    const months = RANGES.find((r) => r.label === range)?.months;
    if (!months || allDates.length === 0) return selectionStartIdx;
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - months);
    const cutoffStr = cutoff.toISOString().slice(0, 10);
    const idx = allDates.findIndex((d) => d >= cutoffStr);
    return Math.max(selectionStartIdx, idx === -1 ? 0 : idx);
  }, [allDates, range, selectionStartIdx]);

  // Shift a visible series so its first value is 0: shows how much the % changed within the period
  const rebase = useCallback((series) => {
    if (!rebaseMode) return series;
    const base = series.find((v) => v != null);
    if (base == null) return series;
    return series.map((v) => (v != null ? Math.round((v - base) * 100) / 100 : null));
  }, [rebaseMode]);

  const dates = allDates.slice(rangeStartIdx, selectionEndIdx);
  const returns = useMemo(
    () => rebase(allReturns.slice(rangeStartIdx, selectionEndIdx)),
    [rebase, allReturns, rangeStartIdx, selectionEndIdx],
  );

  // Map world events to the closest available date in the visible range
  const visibleEvents = useMemo(() => {
    if (!dates.length || !worldEvents.length) return [];
    return worldEvents
      .filter(e => e.date >= dates[0] && e.date <= dates[dates.length - 1])
      .map(e => ({
        ...e,
        closestDate: dates.reduce((prev, curr) =>
          Math.abs(new Date(curr) - new Date(e.date)) < Math.abs(new Date(prev) - new Date(e.date)) ? curr : prev
        ),
      }));
  }, [dates, worldEvents]);

  const currentReturn = returns.length > 0 ? returns[returns.length - 1] : null;

  // Calculate where 0% sits in the data range for the gradient (aggregated mode only)
  const minVal = returns.length > 0 ? Math.min(...returns) : 0;
  const maxVal = returns.length > 0 ? Math.max(...returns) : 0;
  const range_ = maxVal - minVal || 1;
  const zeroStop = ((maxVal - 0) / range_) * 100;

  // Build chart series
  // Compare mode: one line per item, ranked by where it ends up in the visible range.
  // Colours are assigned before sorting so each item keeps its colour.
  const compareLines = useMemo(() => {
    let items = null;
    if (compareAssets && comparePlatforms && perStockPlatformReturns.length > 0) items = perStockPlatformReturns;
    else if (compareAssets && perStockReturns.length > 0) items = perStockReturns;
    else if (comparePlatforms && perPlatformReturns.length > 0) items = perPlatformReturns;
    if (!items) return [];
    return items
      .map((item, idx) => {
        const data = rebase(item.returns.slice(rangeStartIdx, selectionEndIdx));
        return {
          key: idx,
          name: item.name,
          color: COLORS[idx % COLORS.length],
          data,
          last: [...data].reverse().find((v) => v != null) ?? null,
        };
      })
      .sort((a, b) => (b.last ?? -Infinity) - (a.last ?? -Infinity));
  }, [compareAssets, comparePlatforms, perStockPlatformReturns, perStockReturns, perPlatformReturns, rangeStartIdx, selectionEndIdx, rebase]);

  const isCompareMode = compareLines.length > 0;
  const chartSeries = useMemo(() => {
    if (compareLines.length > 0) {
      return compareLines.map((line) => ({
        data: line.data,
        label: line.name,
        showMark: false,
        color: line.color,
        valueFormatter: fmtPct,
      }));
    }
    return [{
      data: returns,
      label: "Total",
      area: true,
      showMark: false,
      color: "url(#returnLineGradient)",
      valueFormatter: fmtPct,
    }];
  }, [compareLines, returns]);

  const legendItems = isCompareMode
    ? compareLines.map((line) => ({
        key: line.key,
        name: line.name,
        color: line.color,
        value: line.last != null ? fmtSignedPct(line.last) : null,
        valueColor: line.last != null ? pctColor(line.last) : undefined,
      }))
    : currentReturn != null
      ? [{
          key: "total",
          name: "Total",
          color: pctColor(currentReturn),
          value: fmtSignedPct(currentReturn),
          valueColor: pctColor(currentReturn),
        }]
      : [];

  return (
    <div>
      <h1><ShowChartIcon sx={{ fontSize: 28, verticalAlign: "middle", mr: 1, mb: "2px" }} /> Assets Interest %</h1>
      <div style={{ marginBottom: 16, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <Segmented
          options={RANGES.map((r) => r.label)}
          value={range}
          onChange={setRange}
        />
        <Divider type="vertical" style={{ height: 24, margin: 0 }} />
        <Select
          mode="multiple"
          value={selectedPlatformIds}
          onChange={setSelectedPlatformIds}
          options={platformOptions}
          style={{ minWidth: 160 }}
          placeholder="All platforms"
          optionFilterProp="label"
          allowClear
          maxTagCount="responsive"
        />
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Switch checked={comparePlatforms} onChange={setComparePlatforms} size="small" />
          <span style={{ fontSize: 13, color: "#888" }}>Compare</span>
        </div>
        <Divider type="vertical" style={{ height: 24, margin: 0 }} />
        <Select
          mode="multiple"
          value={selectedStockIds}
          onChange={setSelectedStockIds}
          options={selectOptions}
          style={{ minWidth: 220 }}
          placeholder="All assets"
          optionFilterProp="label"
          allowClear
          maxTagCount="responsive"
        />
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Switch checked={compareAssets} onChange={setCompareAssets} size="small" />
          <span style={{ fontSize: 13, color: "#888" }}>Compare</span>
        </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Switch checked={showEvents} onChange={setShowEvents} size="small" />
          <span style={{ fontSize: 13, color: "#888" }}>Events</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Switch checked={normalizeMode} onChange={setNormalizeMode} size="small" />
          <span style={{ fontSize: 13, color: "#888" }}>Normalized</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Switch checked={rebaseMode} onChange={setRebaseMode} size="small" />
          <span style={{ fontSize: 13, color: "#888" }}>Start at 0</span>
        </div>
        </div>
      </div>
      <Spin spinning={loading}>
        {dates.length > 0 && returns.length > 0 && effectiveIds.length > 0 ? (
          <>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
          <LineChart
            height={480}
            series={chartSeries}
            xAxis={[{
              data: dates,
              scaleType: "band",
              valueFormatter: (v, ctx) => {
                if (ctx.location === "tooltip") {
                  const [y, m, d] = v.split("-");
                  return `${d}.${m}.${y}`;
                }
                return v.slice(0, 7);
              },
              tickInterval: (_, i) => {
                const step = Math.max(1, Math.floor(dates.length / 12));
                return i % step === 0;
              },
            }]}
            yAxis={[{
              width: 50,
              valueFormatter: (v) => `${v}%`,
            }]}
            grid={{ horizontal: true }}
            tooltip={{ trigger: "axis" }}
            hideLegend
            sx={isCompareMode ? {
              "& .MuiLineElement-root": { strokeWidth: 2 },
              "& .MuiChartsGrid-horizontalLine": { stroke: "#e0e0e0", strokeWidth: 0.5 },
            } : {
              "& .MuiAreaElement-root": {
                fill: "url(#returnAreaGradient)",
                fillOpacity: 0.3,
              },
              "& .MuiLineElement-root": {
                stroke: "url(#returnLineGradient)",
                strokeWidth: 2,
              },
              "& .MuiChartsGrid-horizontalLine": { stroke: "#e0e0e0", strokeWidth: 0.5 },
            }}
          >
            {!isCompareMode && (
              <defs>
                <linearGradient id="returnAreaGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#52c41a" />
                  <stop offset={`${zeroStop}%`} stopColor="#52c41a" stopOpacity={0.1} />
                  <stop offset={`${zeroStop}%`} stopColor="#f5222d" stopOpacity={0.1} />
                  <stop offset="100%" stopColor="#f5222d" />
                </linearGradient>
                <linearGradient id="returnLineGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#52c41a" />
                  <stop offset={`${zeroStop}%`} stopColor="#a0d911" />
                  <stop offset={`${zeroStop}%`} stopColor="#fa8c16" />
                  <stop offset="100%" stopColor="#f5222d" />
                </linearGradient>
              </defs>
            )}
            {showEvents && visibleEvents.map(e => (
              <ChartsReferenceLine
                key={e.date}
                x={e.closestDate}
                label={e.description}
                labelAlign="start"
                lineStyle={{ stroke: "#bbb", strokeDasharray: "4 2", strokeWidth: 1 }}
                labelStyle={{ fill: "#bbb", fontSize: 10 }}
              />
            ))}
          </LineChart>
          </div>
          <ChartSideLegend items={legendItems} />
          </div>
          </>
        ) : (
          !loading && (
            <p style={{ color: "#888" }}>
              {effectiveIds.length === 0 ? "Select one or more assets to display the chart." : "No data yet. Make sure your stocks have tickers and movements recorded."}
            </p>
          )
        )}
      </Spin>
    </div>
  );
}
