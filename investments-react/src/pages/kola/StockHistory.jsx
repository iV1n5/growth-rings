import React, { useState, useCallback, useEffect } from "react";
import axiosService from "../../helpers/axios";
import { Spin, Segmented, notification } from "antd";
import { LineChart } from "@mui/x-charts";
import AreaChartIcon from "@mui/icons-material/AreaChart";
import { useUserFilter } from "../../hooks/userFilterContext";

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

export default function StockHistory() {
  const [allDates, setAllDates] = useState([]);
  const [allSeries, setAllSeries] = useState([]);
  const [loading, setLoading] = useState(false);
  const [range, setRange] = useState("1Y");
  const [selectedStocks, setSelectedStocks] = useState(null); // null = all selected
  const [highlightedId, setHighlightedId] = useState(null);
  const { userIdsParam } = useUserFilter();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const response = await axiosService.get(`nala/api/stock-history/?${userIdsParam}`);
      setAllDates(response.data.dates || []);
      setAllSeries(response.data.series || []);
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
      setLoading(false);
    }
  }, [userIdsParam]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Initialize selectedStocks to all when data first loads
  useEffect(() => {
    if (allSeries.length > 0 && selectedStocks === null) {
      setSelectedStocks(allSeries.map((s) => s.id));
    }
  }, [allSeries, selectedStocks]);

  // Assign a fixed color to each stock based on its original position
  const colorMap = {};
  allSeries.forEach((s, i) => { colorMap[s.id] = COLORS[i % COLORS.length]; });

  // Filter by selected stocks, then sort by last value (largest first)
  const sortedSeries = [...allSeries]
    .filter((s) => selectedStocks === null || selectedStocks.includes(s.id))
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

  const total = dates.length > 0
    ? series.reduce((sum, s) => sum + (s.data[s.data.length - 1] || 0), 0)
    : 0;

  return (
    <div>
      <h1><AreaChartIcon sx={{ fontSize: 28, verticalAlign: "middle", mr: 1, mb: "2px" }} /> Portfolio History</h1>
      <div style={{ marginBottom: 8, display: "flex", alignItems: "center", gap: 16 }}>
        <Segmented
          options={RANGES.map((r) => r.label)}
          value={range}
          onChange={setRange}
        />
        {total > 0 && (
          <span style={{ color: "#888", fontSize: 13 }}>
            Current value:{" "}
            <strong>
              {total.toLocaleString("it-IT", { minimumFractionDigits: 0, maximumFractionDigits: 0 })} €
            </strong>
          </span>
        )}
      </div>
      <Spin spinning={loading}>
        {dates.length > 0 && series.length > 0 ? (
          <>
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
          />
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 8, justifyContent: "center" }}>
            {[...allSeries].sort((a, b) => (b.data[b.data.length - 1] || 0) - (a.data[a.data.length - 1] || 0)).map((s) => {
              const isActive = selectedStocks === null || selectedStocks.includes(s.id);
              const isHighlighted = highlightedId === String(s.id);
              return (
                <div
                  key={s.id}
                  onClick={() => {
                    setSelectedStocks((prev) => {
                      const current = prev === null ? allSeries.map((x) => x.id) : prev;
                      if (current.includes(s.id)) {
                        const next = current.filter((id) => id !== s.id);
                        return next.length > 0 ? next : current;
                      }
                      return [...current, s.id];
                    });
                  }}
                  onMouseEnter={() => isActive ? setHighlightedId(String(s.id)) : null}
                  onMouseLeave={() => setHighlightedId(null)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                    cursor: "pointer",
                    opacity: !isActive ? 0.3 : 1,
                    textDecoration: isHighlighted ? "underline" : "none",
                    fontSize: 13,
                    userSelect: "none",
                  }}
                >
                  <div style={{ width: 12, height: 12, borderRadius: 2, backgroundColor: colorMap[s.id] }} />
                  {s.name}
                </div>
              );
            })}
          </div>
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
