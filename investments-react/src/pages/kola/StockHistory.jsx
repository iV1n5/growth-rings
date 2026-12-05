import React, { useState, useCallback, useEffect, useMemo, useRef } from "react";
import axiosService from "../../helpers/axios";
import { Spin, Segmented, Switch, Select, Divider, notification } from "antd";
import { LineChart, ChartsReferenceLine } from "@mui/x-charts";
import AreaChartIcon from "@mui/icons-material/AreaChart";
import { useUserFilter } from "../../hooks/userFilterContext";
import { usePortfolioFilter } from "../../hooks/portfolioFilterContext";
import ChartSideLegend from "../../components/layout/ChartSideLegend";
import { dateBandAxis, placeEvents, resolutionForRange } from "../../utils/dateAxis";

const COLORS = [
  "#2196f3", "#e91e63", "#4caf50", "#ff9800", "#9c27b0",
  "#00bcd4", "#ff5722", "#3f51b5", "#8bc34a", "#ffc107",
  "#795548", "#607d8b", "#009688", "#cddc39", "#f44336",
  "#673ab7", "#03a9f4", "#ffeb3b", "#9e9e9e", "#ff4081",
];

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

export default function StockHistory() {
  const [allDates, setAllDates] = useState([]);
  const [allSeries, setAllSeries] = useState([]);
  const [worldEvents, setWorldEvents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [range, setRange] = useState("1Y");
  const [highlightedId, setHighlightedId] = useState(null);
  const [showEvents, setShowEvents] = useState(true);
  const [platforms, setPlatforms] = useState([]);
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
        axiosService.get(`nala/api/stock-history/?${userIdsParam}${platformParam ? `&${platformParam}` : ""}&resolution=${resolution}`),
        axiosService.get("nala/api/world-events/"),
      ]);
      if (request !== latestRequest.current) return; // superseded by a newer request
      setAllDates(response.data.dates || []);
      setAllSeries(response.data.series || []);
      setPlatforms(response.data.platforms || []);
      setWorldEvents(eventsResponse.data || []);
      if (response.data.data_quality_warnings?.length) {
        response.data.data_quality_warnings.forEach((w) => {
          notification.warning({
            message: "Data Quality Warning",
            description: `${w.stock}${w.date ? ` (${w.date})` : ""}: ${w.message}`,
            duration: 0,
          });
        });
      }
    } catch (error) {
      console.error("Failed to fetch stock history:", error);
    } finally {
      if (request === latestRequest.current) setLoading(false);
    }
  }, [userIdsParam, selectedPlatformIds, resolution]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const platformOptions = useMemo(
    () => platforms.map((p) => ({ label: p.name, value: p.id })),
    [platforms]
  );

  const selectOptions = useMemo(() => {
    const groups = {};
    allSeries.forEach((s) => {
      const type = s.stock_type || "Other";
      if (!groups[type]) groups[type] = [];
      groups[type].push({ label: s.name, value: s.id });
    });
    return Object.entries(groups).map(([type, options]) => ({
      label: TYPE_LABELS[type] || type,
      options,
    }));
  }, [allSeries]);

  const effectiveIds = useMemo(
    () => selectedStockIds.length > 0 ? selectedStockIds : allSeries.map((s) => s.id),
    [selectedStockIds, allSeries]
  );

  // Assign a fixed color to each stock based on its original position
  const colorMap = {};
  allSeries.forEach((s, i) => { colorMap[s.id] = COLORS[i % COLORS.length]; });

  // Filter by selected stocks, then sort by last value (largest first)
  const sortedSeries = [...allSeries]
    .filter((s) => effectiveIds.includes(s.id))
    .sort((a, b) => (b.data[b.data.length - 1] || 0) - (a.data[a.data.length - 1] || 0));

  // Filter dates/data by selected range
  const { dates, series } = (() => {
    const months = RANGES.find((r) => r.label === range)?.months;
    if (!months || allDates.length === 0) {
      return { dates: allDates, series: sortedSeries };
    }
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - months);
    const cutoffStr = cutoff.toISOString().slice(0, 10);
    const startIdx = allDates.findIndex((d) => d >= cutoffStr);
    if (startIdx === -1) return { dates: allDates, series: sortedSeries };
    return {
      dates: allDates.slice(startIdx),
      series: sortedSeries.map((s) => ({ ...s, data: s.data.slice(startIdx) })),
    };
  })();

  // World events on the first point of their day, within the visible range
  const visibleEvents = useMemo(() => placeEvents(worldEvents, dates), [dates, worldEvents]);

  // The first series is drawn at the bottom of the stack, so list them top-down
  // in reverse to mirror the bands as they appear on the chart
  const legendItems = [...sortedSeries].reverse().map((s) => ({
    key: String(s.id),
    name: s.name,
    color: colorMap[s.id],
  }));

  const total = dates.length > 0
    ? series.reduce((sum, s) => sum + (s.data[s.data.length - 1] || 0), 0)
    : 0;

  return (
    <div>
      <h1><AreaChartIcon sx={{ fontSize: 28, verticalAlign: "middle", mr: 1, mb: "2px" }} /> Portfolio History</h1>
      <div style={{ marginBottom: 8, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", justifyContent: "space-between" }}>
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
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Switch
            checked={showEvents}
            onChange={setShowEvents}
            size="small"
          />
          <span style={{ fontSize: 13, color: "#888" }}>Events</span>
        </div>
      </div>
      <Spin spinning={loading}>
        {dates.length > 0 && series.length > 0 ? (
          <>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
          <LineChart
            height={480}
            series={series.map((s) => ({
              id: String(s.id),
              data: s.data,
              label: s.name,
              stack: "total",
              area: true,
              showMark: false,
              color: colorMap[s.id],
              highlightScope: { highlight: "series", fade: "global" },
              valueFormatter: (v) => v != null ? `€ ${v.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "",
            }))}
            xAxis={[dateBandAxis(dates)]}
            yAxis={[{ width: 80, valueFormatter: (v) => `€ ${v.toLocaleString("it-IT")}` }]}
            grid={{ horizontal: true }}
            tooltip={{ trigger: "axis" }}
            highlightedItem={highlightedId ? { seriesId: highlightedId } : null}
            onHighlightChange={(item) => setHighlightedId(item?.seriesId || null)}
            hideLegend
            sx={{
              "& .MuiAreaElement-root": {
                fillOpacity: 0.3,
              },
              "& .MuiLineElement-root": {
                strokeWidth: 2,
              },
              "& .MuiChartsGrid-horizontalLine": { stroke: "#e0e0e0", strokeWidth: 0.5 },
            }}
          >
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
          <ChartSideLegend
            items={legendItems}
            highlightedKey={highlightedId}
            onHighlight={setHighlightedId}
          />
          </div>
          {total > 0 && (
            <div style={{ textAlign: "center", marginTop: 25 }}>
              <span style={{ color: "#888", fontSize: 13 }}>
                Current value:{" "}
                <strong>
                  {total.toLocaleString("it-IT", { minimumFractionDigits: 0, maximumFractionDigits: 0 })} €
                </strong>
              </span>
            </div>
          )}
          </>
        ) : (
          !loading && (
            <p style={{ color: "#888" }}>
              No data yet. Make sure your stocks have tickers and movements recorded.
            </p>
          )
        )}
      </Spin>
    </div>
  );
}
