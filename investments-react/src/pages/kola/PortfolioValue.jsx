import React, { useState, useCallback, useEffect, useMemo } from "react";
import axiosService from "../../helpers/axios";
import { Spin, Segmented, Select, Switch, Divider } from "antd";
import { LineChart, ChartsReferenceLine } from "@mui/x-charts";
import StackedLineChartIcon from "@mui/icons-material/StackedLineChart";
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

const fmt = (v) =>
  v != null
    ? `€ ${v.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : "";

export default function PortfolioValue() {
  const [allDates, setAllDates] = useState([]);
  const [allStocks, setAllStocks] = useState([]);
  const [worldEvents, setWorldEvents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [range, setRange] = useState("1Y");
  const [selectedStockIds, setSelectedStockIds] = useState([]);
  const [showEvents, setShowEvents] = useState(true);
  const [zeroBase, setZeroBase] = useState(false);
  const [selectedPlatformIds, setSelectedPlatformIds] = useState([]);
  const [allPlatformSeries, setAllPlatformSeries] = useState([]);
  const [platforms, setPlatforms] = useState([]);
  const [compareAssets, setCompareAssets] = useState(false);
  const [comparePlatforms, setComparePlatforms] = useState(false);
  const { userIdsParam } = useUserFilter();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const platformParam = selectedPlatformIds.length
        ? selectedPlatformIds.map((id) => `platform_ids=${id}`).join("&")
        : "";
      const [grossRes, eventsRes] = await Promise.all([
        axiosService.get(`nala/api/portfolio-gross-history/?${userIdsParam}${platformParam ? `&${platformParam}` : ""}`),
        axiosService.get("nala/api/world-events/"),
      ]);
      setAllDates(grossRes.data.dates || []);
      setAllStocks(grossRes.data.stocks || []);
      setAllPlatformSeries(grossRes.data.platform_series || []);
      setPlatforms(grossRes.data.platforms || []);
      setWorldEvents(eventsRes.data || []);
    } catch (error) {
      console.error("Failed to fetch portfolio value:", error);
    } finally {
      setLoading(false);
    }
  }, [userIdsParam, selectedPlatformIds]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const effectiveIds = useMemo(
    () => selectedStockIds.length > 0 ? selectedStockIds : allStocks.map((s) => s.id),
    [selectedStockIds, allStocks]
  );

  const platformOptions = useMemo(
    () => platforms.map((p) => ({ label: p.name, value: p.id })),
    [platforms]
  );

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

  // Aggregate market_value and net_investment across selected stocks
  const { allMarketValues, allNetInvestments } = useMemo(() => {
    if (!allStocks.length || !effectiveIds.length)
      return { allMarketValues: [], allNetInvestments: [] };
    const selected = allStocks.filter((s) => effectiveIds.includes(s.id));
    const len = allDates.length;
    const mvs = [];
    const nis = [];
    for (let i = 0; i < len; i++) {
      let mv = 0;
      let ni = 0;
      for (const s of selected) {
        mv += s.market_values[i] || 0;
        ni += s.net_investments[i] || 0;
      }
      mvs.push(Math.round(mv * 100) / 100);
      nis.push(Math.round(ni * 100) / 100);
    }
    return { allMarketValues: mvs, allNetInvestments: nis };
  }, [allDates, allStocks, effectiveIds]);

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
    while (last > 0 && !selected.some((s) => (s.net_investments[last] || 0) > 0)) last--;
    return last + 1;
  }, [allDates, allStocks, effectiveIds]);

  // Filter by range
  const rangeStartIdx = useMemo(() => {
    const months = RANGES.find((r) => r.label === range)?.months;
    if (!months || allDates.length === 0) return selectionStartIdx;
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - months);
    const cutoffStr = cutoff.toISOString().slice(0, 10);
    const idx = allDates.findIndex((d) => d >= cutoffStr);
    return Math.max(selectionStartIdx, idx === -1 ? 0 : idx);
  }, [allDates, range, selectionStartIdx]);

  const dates = allDates.slice(rangeStartIdx, selectionEndIdx);
  const marketValues = allMarketValues.slice(rangeStartIdx, selectionEndIdx);
  const netInvestments = allNetInvestments.slice(rangeStartIdx, selectionEndIdx);

  // Split market value line into green (positive) and red (negative) segments.
  // At crossover points both series are pinned to ni (the grey baseline) so they
  // share the exact same y value — creating a seamless connection.
  const mvPositiveData = marketValues.map((mv, i) => {
    const ni = netInvestments[i];
    const isGreen = mv >= ni;
    const wasRed = i > 0 && marketValues[i - 1] < netInvestments[i - 1];
    const wasGreen = i > 0 && marketValues[i - 1] >= netInvestments[i - 1];
    if (isGreen) return wasRed ? ni : mv;       // entering green: start at baseline
    if (wasGreen) return ni;                    // leaving green: end at baseline
    return null;
  });
  const mvNegativeData = marketValues.map((mv, i) => {
    const ni = netInvestments[i];
    const isRed = mv < ni;
    const wasGreen = i > 0 && marketValues[i - 1] >= netInvestments[i - 1];
    const wasRed = i > 0 && marketValues[i - 1] < netInvestments[i - 1];
    if (isRed) return wasGreen ? ni : mv;       // entering red: start at baseline
    if (wasRed) return ni;                      // leaving red: end at baseline
    return null;
  });

  // Stacked fills: green above invested line, red below invested line
  const positiveInterest = marketValues.map((mv, i) =>
    Math.max(0, mv - netInvestments[i])
  );
  const negativeInterest = marketValues.map((mv, i) =>
    Math.min(0, mv - netInvestments[i])
  );

  const currentMV = marketValues.length > 0 ? marketValues[marketValues.length - 1] : null;
  const currentNI = netInvestments.length > 0 ? netInvestments[netInvestments.length - 1] : null;
  const currentInterest = currentMV != null && currentNI != null ? currentMV - currentNI : null;

  const yBounds = useMemo(() => {
    const allVals = [...netInvestments, ...marketValues].filter((v) => v > 0);
    if (!allVals.length) return { min: 0, max: 100000 };
    return {
      min: zeroBase ? 0 : Math.floor(Math.min(...allVals) * 0.97),
      max: Math.ceil(Math.max(...allVals) * 1.02),
    };
  }, [zeroBase, netInvestments, marketValues]);

  // World events snapped to visible range
  const visibleEvents = useMemo(() => {
    if (!dates.length || !worldEvents.length) return [];
    return worldEvents
      .filter((e) => e.date >= dates[0] && e.date <= dates[dates.length - 1])
      .map((e) => ({
        ...e,
        closestDate: dates.reduce((prev, curr) =>
          Math.abs(new Date(curr) - new Date(e.date)) <
          Math.abs(new Date(prev) - new Date(e.date))
            ? curr
            : prev
        ),
      }));
  }, [dates, worldEvents]);

  const COLORS = ["#1890ff", "#52c41a", "#faad14", "#f5222d", "#722ed1", "#13c2c2", "#eb2f96", "#fa8c16", "#2f54eb", "#a0d911"];

  const perStockSeries = useMemo(() => {
    if (!compareAssets || !allStocks.length || !effectiveIds.length) return [];
    const selected = allStocks.filter((s) => effectiveIds.includes(s.id));
    return selected.map((s, idx) => ({
      id: `stock-${s.id}`,
      label: s.name,
      data: s.market_values.slice(rangeStartIdx, selectionEndIdx).map((mv, i) => {
        const ni = s.net_investments[rangeStartIdx + i] || 0;
        return ni > 0 ? Math.round(mv * 100) / 100 : null;
      }),
      showMark: false,
      color: COLORS[idx % COLORS.length],
      valueFormatter: fmt,
    }));
  }, [compareAssets, allStocks, effectiveIds, rangeStartIdx, selectionEndIdx]);

  const perPlatformSeries = useMemo(() => {
    if (!comparePlatforms || !allPlatformSeries.length) return [];
    return allPlatformSeries.map((p, idx) => ({
      id: `platform-${p.id}`,
      label: p.name,
      data: p.market_values.slice(rangeStartIdx, selectionEndIdx).map((mv, i) => {
        const ni = p.net_investments[rangeStartIdx + i] || 0;
        return ni > 0 ? Math.round(mv * 100) / 100 : null;
      }),
      showMark: false,
      color: COLORS[idx % COLORS.length],
      valueFormatter: fmt,
    }));
  }, [comparePlatforms, allPlatformSeries, rangeStartIdx, selectionEndIdx]);

  const isCompareMode = (compareAssets && perStockSeries.length > 0) || (comparePlatforms && perPlatformSeries.length > 0);

  const chartSeries = useMemo(() => {
    if (compareAssets && perStockSeries.length > 0) return perStockSeries;
    if (comparePlatforms && perPlatformSeries.length > 0) return perPlatformSeries;
    return [
      {
        id: "invested",
        data: netInvestments,
        label: "Invested",
        area: true,
        stack: "composition",
        showMark: false,
        color: "#bfbfbf",
        valueFormatter: fmt,
      },
      {
        id: "gain",
        data: positiveInterest,
        area: true,
        stack: "composition",
        showMark: false,
        color: "#52c41a",
        valueFormatter: fmt,
      },
      {
        id: "loss",
        data: negativeInterest,
        area: true,
        stack: "composition",
        showMark: false,
        color: "#f5222d",
        valueFormatter: fmt,
      },
      {
        id: "mv-positive",
        data: mvPositiveData,
        color: "#52c41a",
        area: false,
        showMark: false,
        valueFormatter: fmt,
      },
      {
        id: "mv-negative",
        data: mvNegativeData,
        color: "#f5222d",
        area: false,
        showMark: false,
        valueFormatter: fmt,
      },
    ];
  }, [compareAssets, comparePlatforms, perStockSeries, perPlatformSeries, netInvestments, positiveInterest, negativeInterest, mvPositiveData, mvNegativeData]);

  const hasData = dates.length > 0 && netInvestments.length > 0 && effectiveIds.length > 0;

  return (
    <div>
      <h1>
        <StackedLineChartIcon
          sx={{ fontSize: 28, verticalAlign: "middle", mr: 1, mb: "2px" }}
        />{" "}
        Portfolio Value €
      </h1>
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
            onChange={(ids) => { setSelectedPlatformIds(ids); setSelectedStockIds([]); }}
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
            <Switch checked={zeroBase} onChange={setZeroBase} size="small" />
            <span style={{ fontSize: 13, color: "#888" }}>Start from zero</span>
          </div>
        </div>
      </div>
      <Spin spinning={loading}>
        {hasData ? (
          <>
            <LineChart
              key={`${yBounds.min}-${yBounds.max}-${zeroBase}-${compareAssets}-${comparePlatforms}`}
              height={480}
              series={chartSeries}
              xAxis={[
                {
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
                },
              ]}
              yAxis={[
                {
                  width: 80,
                  ...(isCompareMode
                    ? { min: zeroBase ? 0 : undefined }
                    : { min: yBounds.min, max: yBounds.max }),
                  valueFormatter: (v) => `€ ${v.toLocaleString("it-IT")}`,
                },
              ]}
              hideLegend={!isCompareMode}
              slotProps={isCompareMode
                ? { tooltip: { trigger: "axis" }, legend: { position: { vertical: "bottom", horizontal: "middle" }, padding: 0 } }
                : { tooltip: { trigger: "none" } }
              }
              grid={{ horizontal: true }}
              sx={isCompareMode ? {
                "& .MuiLineElement-root": { strokeWidth: 2 },
                "& .MuiChartsGrid-horizontalLine": { stroke: "#e0e0e0", strokeWidth: 0.5 },
              } : {
                "& .MuiAreaElement-series-invested": { fillOpacity: 0.2 },
                "& .MuiAreaElement-series-gain": { fillOpacity: 0.35 },
                "& .MuiAreaElement-series-loss": { fillOpacity: 0.5 },
                "& .MuiAreaElement-series-mv-positive": { display: "none" },
                "& .MuiAreaElement-series-mv-negative": { display: "none" },
                "& .MuiLineElement-series-invested": { strokeWidth: 1, stroke: "#aaa", strokeDasharray: "4 2" },
                "& .MuiLineElement-series-gain": { strokeWidth: 0 },
                "& .MuiLineElement-series-loss": { strokeWidth: 0 },
                "& .MuiLineElement-series-mv-positive": { strokeWidth: 2 },
                "& .MuiLineElement-series-mv-negative": { strokeWidth: 2 },
                "& .MuiChartsGrid-horizontalLine": {
                  stroke: "#e0e0e0",
                  strokeWidth: 0.5,
                },
              }}
            >
              {showEvents &&
                visibleEvents.map((e) => (
                  <ChartsReferenceLine
                    key={e.date}
                    x={e.closestDate}
                    label={e.description}
                    labelAlign="start"
                    lineStyle={{
                      stroke: "#bbb",
                      strokeDasharray: "4 2",
                      strokeWidth: 1,
                    }}
                    labelStyle={{ fill: "#bbb", fontSize: 10 }}
                  />
                ))}
            </LineChart>
            {!isCompareMode && currentMV != null && (
              <div style={{ textAlign: "center", marginTop: 8, fontSize: 13, color: "#888" }}>
                Invested:{" "}
                <strong>
                  € {currentNI.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </strong>
                {"  ·  "}
                Current value:{" "}
                <strong>
                  € {currentMV.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </strong>
                {"  ·  "}
                <span style={{ color: currentInterest >= 0 ? "#52c41a" : "#f5222d" }}>
                  {currentInterest >= 0 ? "+" : ""}
                  <strong>
                    € {currentInterest.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </strong>
                </span>
              </div>
            )}
          </>
        ) : (
          !loading && (
            <p style={{ color: "#888" }}>
              {effectiveIds.length === 0
                ? "Select one or more assets to display the chart."
                : "No data yet. Make sure your stocks have tickers and movements recorded."}
            </p>
          )
        )}
      </Spin>
    </div>
  );
}
