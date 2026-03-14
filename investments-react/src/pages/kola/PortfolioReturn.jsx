import React, { useState, useCallback, useEffect, useMemo } from "react";
import axiosService from "../../helpers/axios";
import { Spin, Segmented, Select, Switch } from "antd";
import { LineChart, ChartsReferenceLine } from "@mui/x-charts";
import ShowChartIcon from "@mui/icons-material/ShowChart";
import { useUserFilter } from "../../hooks/userFilterContext";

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
};

export default function PortfolioReturn() {
  const [allDates, setAllDates] = useState([]);
  const [allStocks, setAllStocks] = useState([]);
  const [worldEvents, setWorldEvents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [range, setRange] = useState("1Y");
  const [selectedStockIds, setSelectedStockIds] = useState([]);
  const [compareMode, setCompareMode] = useState(false);
  const [showEvents, setShowEvents] = useState(true);
  const [normalizeMode, setNormalizeMode] = useState(false);
  const { userIdsParam } = useUserFilter();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [portfolioResponse, eventsResponse] = await Promise.all([
        axiosService.get(`nala/api/portfolio-return-history/?${userIdsParam}`),
        axiosService.get("nala/api/world-events/"),
      ]);
      setAllDates(portfolioResponse.data.dates || []);
      setAllStocks(portfolioResponse.data.stocks || []);
      const events = eventsResponse.data || [];
      console.log("PortfolioReturn: Fetched events", events);
      setWorldEvents(events);
    } catch (error) {
      console.error("Failed to fetch portfolio return:", error);
    } finally {
      setLoading(false);
    }
  }, [userIdsParam]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const effectiveIds = selectedStockIds.length > 0 ? selectedStockIds : allStocks.map((s) => s.id);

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
      return denominator > 0 ? Math.round(((mv - ni) / denominator) * 10000) / 100 : 0;
    });
  }, [allDates, allStocks, effectiveIds, normalizeMode]);

  // Compute per-stock returns for compare mode
  const perStockReturns = useMemo(() => {
    if (!compareMode || !allStocks.length || !effectiveIds.length) return [];
    const selected = allStocks.filter((s) => effectiveIds.includes(s.id));
    return selected.map((s) => {
      const len = allDates.length;
      const lastNi = s.net_investments[len - 1] || 1;
      const returns = [];
      for (let i = 0; i < len; i++) {
        const mv = s.market_values[i] || 0;
        const ni = s.net_investments[i] || 0;
        const denominator = normalizeMode ? lastNi : ni;
        returns.push(denominator > 0 ? Math.round(((mv - ni) / denominator) * 10000) / 100 : 0);
      }
      return { id: s.id, name: s.name, returns };
    });
  }, [compareMode, allDates, allStocks, effectiveIds, normalizeMode]);

  // Filter by selected range
  const rangeStartIdx = useMemo(() => {
    const months = RANGES.find((r) => r.label === range)?.months;
    if (!months || allDates.length === 0) return 0;
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - months);
    const cutoffStr = cutoff.toISOString().slice(0, 10);
    const idx = allDates.findIndex((d) => d >= cutoffStr);
    return idx === -1 ? 0 : idx;
  }, [allDates, range]);

  const dates = allDates.slice(rangeStartIdx);
  const returns = allReturns.slice(rangeStartIdx);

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
  const COLORS = ["#1890ff", "#52c41a", "#faad14", "#f5222d", "#722ed1", "#13c2c2", "#eb2f96", "#fa8c16", "#2f54eb", "#a0d911"];
  const chartSeries = useMemo(() => {
    const baseSeries = compareMode && perStockReturns.length > 0
      ? perStockReturns.map((s, idx) => ({
          data: s.returns.slice(rangeStartIdx),
          label: s.name,
          showMark: false,
          color: COLORS[idx % COLORS.length],
          valueFormatter: (v) => v != null ? `${v.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %` : "",
        }))
      : [{
          data: returns,
          label: "Return %",
          area: true,
          showMark: false,
          color: "url(#returnLineGradient)",
          valueFormatter: (v) => v != null ? `${v.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %` : "",
        }];

    return baseSeries;
  }, [compareMode, perStockReturns, returns, rangeStartIdx]);

  return (
    <div>
      <h1><ShowChartIcon sx={{ fontSize: 28, verticalAlign: "middle", mr: 1, mb: "2px" }} /> Assets Interest %</h1>
      <div style={{ marginBottom: 16, display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
        <Segmented
          options={RANGES.map((r) => r.label)}
          value={range}
          onChange={setRange}
        />
        <Select
          mode="multiple"
          value={selectedStockIds}
          onChange={setSelectedStockIds}
          options={selectOptions}
          style={{ minWidth: 250 }}
          placeholder="All assets"
          optionFilterProp="label"
          allowClear
          maxTagCount="responsive"
        />
        <div>
          <Switch
            checked={compareMode}
            onChange={setCompareMode}
            size="small"
          />{" "}
          <span style={{ fontSize: 13, color: "#888" }}>Compare</span>
        </div>
        <div>
          <Switch
            checked={showEvents}
            onChange={setShowEvents}
            size="small"
          />{" "}
          <span style={{ fontSize: 13, color: "#888" }}>Events</span>
        </div>
        <div>
          <Switch
            checked={normalizeMode}
            onChange={setNormalizeMode}
            size="small"
          />{" "}
          <span style={{ fontSize: 13, color: "#888" }}>Normalized</span>
        </div>
      </div>
      <Spin spinning={loading}>
        {dates.length > 0 && returns.length > 0 && effectiveIds.length > 0 ? (
          <>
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
            hideLegend={!compareMode}
            sx={compareMode ? {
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
            {!compareMode && (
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
          {!compareMode && currentReturn !== null && (
            <div style={{ textAlign: "center", marginTop: 8 }}>
              <span style={{ color: currentReturn >= 0 ? "#52c41a" : "#f5222d", fontSize: 13 }}>
                Current:{" "}
                <strong>
                  {currentReturn >= 0 ? "+" : ""}
                  {currentReturn.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %
                </strong>
              </span>
            </div>
          )}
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
