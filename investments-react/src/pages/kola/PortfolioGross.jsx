import React, { useState, useCallback, useEffect, useMemo, useRef } from "react";
import axiosService from "../../helpers/axios";
import { Spin, Segmented, Select, Switch, Divider } from "antd";
import { LineChart, ChartsReferenceLine } from "@mui/x-charts";
import ShowChartIcon from "@mui/icons-material/ShowChart";
import { useUserFilter } from "../../hooks/userFilterContext";
import { usePortfolioFilter } from "../../hooks/portfolioFilterContext";
import ChartSideLegend from "../../components/layout/ChartSideLegend";
import { dateBandAxis, placeEvents, resolutionForRange } from "../../utils/dateAxis";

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

const fmtEur = (v) =>
  v.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtGross = (v) => (v != null ? `€ ${fmtEur(v)}` : "");
const fmtSignedGross = (v) => `${v >= 0 ? "+" : "-"}€ ${fmtEur(Math.abs(v))}`;
const valueColor = (v) => (v >= 0 ? "#52c41a" : "#f5222d");

const COLORS = ["#1890ff", "#52c41a", "#faad14", "#f5222d", "#722ed1", "#13c2c2", "#eb2f96", "#fa8c16", "#2f54eb", "#a0d911"];

export default function PortfolioGross() {
  const [allDates, setAllDates] = useState([]);
  const [allStocks, setAllStocks] = useState([]);
  const [worldEvents, setWorldEvents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [range, setRange] = useState("1Y");
  const [showEvents, setShowEvents] = useState(true);
  const [allPlatformSeries, setAllPlatformSeries] = useState([]);
  const [allStockPlatformSeries, setAllStockPlatformSeries] = useState([]);
  const [platforms, setPlatforms] = useState([]);
  const [compareAssets, setCompareAssets] = useState(false);
  const [comparePlatforms, setComparePlatforms] = useState(false);
  const { userIdsParam } = useUserFilter();
  const { selectedPlatformIds, setSelectedPlatformIds, selectedStockIds, setSelectedStockIds } = usePortfolioFilter();

  // Hourly points on the short ranges: switching between 1M and 3M (or among
  // the longer ranges) slices what is loaded, crossing over refetches.
  const resolution = resolutionForRange(range);
  const latestRequest = useRef(0);
  const fetchData = useCallback(async () => {
    const request = ++latestRequest.current;
    setLoading(true);
    try {
      const platformParam = selectedPlatformIds.length
        ? selectedPlatformIds.map((id) => `platform_ids=${id}`).join("&")
        : "";
      const [response, eventsResponse] = await Promise.all([
        axiosService.get(`nala/api/portfolio-gross-history/?${userIdsParam}${platformParam ? `&${platformParam}` : ""}&resolution=${resolution}`),
        axiosService.get("nala/api/world-events/"),
      ]);
      if (request !== latestRequest.current) return; // superseded by a newer request
      setAllDates(response.data.dates || []);
      setAllStocks(response.data.stocks || []);
      setAllPlatformSeries(response.data.platform_series || []);
      setAllStockPlatformSeries(response.data.stock_platform_series || []);
      setPlatforms(response.data.platforms || []);
      setWorldEvents(eventsResponse.data || []);
    } catch (error) {
      console.error("Failed to fetch portfolio gross:", error);
    } finally {
      if (request === latestRequest.current) setLoading(false);
    }
  }, [userIdsParam, selectedPlatformIds, resolution]);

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

  // Compute aggregated gross values from selected stocks
  const allValues = useMemo(() => {
    if (!allStocks.length || !effectiveIds.length) return [];
    const selected = allStocks.filter((s) => effectiveIds.includes(s.id));
    if (!selected.length) return [];

    const len = allDates.length;
    const values = [];
    for (let i = 0; i < len; i++) {
      let totalMv = 0;
      let totalNi = 0;
      for (const s of selected) {
        totalMv += s.market_values[i] || 0;
        totalNi += s.net_investments[i] || 0;
      }
      values.push(totalNi > 0 ? Math.round((totalMv - totalNi) * 100) / 100 : null);
    }
    return values;
  }, [allDates, allStocks, effectiveIds]);

  // Compute per-stock-platform gross values for dual compare mode
  const perStockPlatformValues = useMemo(() => {
    if (!compareAssets || !comparePlatforms || !allStockPlatformSeries.length) return [];
    const filtered = allStockPlatformSeries.filter((sp) => effectiveIds.includes(sp.stock_id));
    return filtered.map((sp) => {
      const len = allDates.length;
      const values = [];
      for (let i = 0; i < len; i++) {
        const mv = sp.market_values[i] || 0;
        const ni = sp.net_investments[i] || 0;
        values.push(ni > 0 ? Math.round((mv - ni) * 100) / 100 : null);
      }
      return { name: sp.name, values };
    });
  }, [compareAssets, comparePlatforms, allDates, allStockPlatformSeries, effectiveIds]);

  // Compute per-stock gross values for compare assets mode
  const perStockValues = useMemo(() => {
    if (!compareAssets || !allStocks.length || !effectiveIds.length) return [];
    const selected = allStocks.filter((s) => effectiveIds.includes(s.id));
    return selected.map((s) => {
      const len = allDates.length;
      const values = [];
      for (let i = 0; i < len; i++) {
        const mv = s.market_values[i] || 0;
        const ni = s.net_investments[i] || 0;
        values.push(ni > 0 ? Math.round((mv - ni) * 100) / 100 : null);
      }
      return { id: s.id, name: s.name, values };
    });
  }, [compareAssets, allDates, allStocks, effectiveIds]);

  // Compute per-platform gross values
  const perPlatformValues = useMemo(() => {
    if (!comparePlatforms || !allPlatformSeries.length) return [];
    return allPlatformSeries.map((p) => {
      const len = allDates.length;
      const values = [];
      for (let i = 0; i < len; i++) {
        const mv = p.market_values[i] || 0;
        const ni = p.net_investments[i] || 0;
        values.push(ni > 0 ? Math.round((mv - ni) * 100) / 100 : null);
      }
      return { id: p.id, name: p.name, values };
    });
  }, [comparePlatforms, allDates, allPlatformSeries]);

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
    return last + 1;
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

  const dates = allDates.slice(rangeStartIdx, selectionEndIdx);
  const values = allValues.slice(rangeStartIdx, selectionEndIdx);

  // World events on the first point of their day, within the visible range
  const visibleEvents = useMemo(() => placeEvents(worldEvents, dates), [dates, worldEvents]);

  const currentValue = values.length > 0 ? values[values.length - 1] : null;

  // Calculate where 0 sits in the data range for the gradient (aggregated mode only)
  const nonNullValues = values.filter((v) => v != null);
  const minVal = nonNullValues.length > 0 ? Math.min(...nonNullValues) : 0;
  const maxVal = nonNullValues.length > 0 ? Math.max(...nonNullValues) : 0;
  const range_ = maxVal - minVal || 1;
  const zeroStop = ((maxVal - 0) / range_) * 100;

  // Compare mode: one line per item, ranked by where it ends up in the visible range.
  // Colours are assigned before sorting so each item keeps its colour.
  const compareLines = useMemo(() => {
    let items = null;
    if (compareAssets && comparePlatforms && perStockPlatformValues.length > 0) items = perStockPlatformValues;
    else if (compareAssets && perStockValues.length > 0) items = perStockValues;
    else if (comparePlatforms && perPlatformValues.length > 0) items = perPlatformValues;
    if (!items) return [];
    return items
      .map((item, idx) => {
        const data = item.values.slice(rangeStartIdx, selectionEndIdx);
        return {
          key: idx,
          name: item.name,
          color: COLORS[idx % COLORS.length],
          data,
          last: [...data].reverse().find((v) => v != null) ?? null,
        };
      })
      .sort((a, b) => (b.last ?? -Infinity) - (a.last ?? -Infinity));
  }, [compareAssets, comparePlatforms, perStockPlatformValues, perStockValues, perPlatformValues, rangeStartIdx, selectionEndIdx]);

  const isCompareMode = compareLines.length > 0;

  // Build chart series
  const chartSeries = useMemo(() => {
    if (compareLines.length > 0) {
      return compareLines.map((line) => ({
        data: line.data,
        label: line.name,
        showMark: false,
        color: line.color,
        valueFormatter: fmtGross,
      }));
    }
    return [{
      data: values,
      label: "Total",
      area: true,
      showMark: false,
      color: "url(#grossLineGradient)",
      valueFormatter: fmtGross,
    }];
  }, [compareLines, values]);

  const legendItems = isCompareMode
    ? compareLines.map((line) => ({
        key: line.key,
        name: line.name,
        color: line.color,
        value: line.last != null ? fmtSignedGross(line.last) : null,
        valueColor: line.last != null ? valueColor(line.last) : undefined,
      }))
    : currentValue != null
      ? [{
          key: "total",
          name: "Total",
          color: valueColor(currentValue),
          value: fmtSignedGross(currentValue),
          valueColor: valueColor(currentValue),
        }]
      : [];

  return (
    <div>
      <h1><ShowChartIcon sx={{ fontSize: 28, verticalAlign: "middle", mr: 1, mb: "2px" }} /> Assets Interest €</h1>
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
        </div>
      </div>
      <Spin spinning={loading}>
        {dates.length > 0 && values.length > 0 && effectiveIds.length > 0 ? (
          <>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
          <LineChart
            key={`${compareAssets}-${comparePlatforms}`}
            height={480}
            series={chartSeries}
            xAxis={[dateBandAxis(dates)]}
            yAxis={[{
              width: 80,
              valueFormatter: (v) => `€ ${v.toLocaleString("it-IT")}`,
            }]}
            grid={{ horizontal: true }}
            hideLegend
            tooltip={{ trigger: "axis" }}
            sx={isCompareMode ? {
              "& .MuiLineElement-root": { strokeWidth: 2 },
              "& .MuiChartsGrid-horizontalLine": { stroke: "#e0e0e0", strokeWidth: 0.5 },
            } : {
              "& .MuiAreaElement-root": {
                fill: "url(#grossAreaGradient)",
                fillOpacity: 0.3,
              },
              "& .MuiLineElement-root": {
                stroke: "url(#grossLineGradient)",
                strokeWidth: 2,
              },
              "& .MuiChartsGrid-horizontalLine": { stroke: "#e0e0e0", strokeWidth: 0.5 },
            }}
          >
            {!isCompareMode && (
              <defs>
                <linearGradient id="grossAreaGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#52c41a" />
                  <stop offset={`${zeroStop}%`} stopColor="#52c41a" stopOpacity={0.1} />
                  <stop offset={`${zeroStop}%`} stopColor="#f5222d" stopOpacity={0.1} />
                  <stop offset="100%" stopColor="#f5222d" />
                </linearGradient>
                <linearGradient id="grossLineGradient" x1="0" y1="0" x2="0" y2="1">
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
