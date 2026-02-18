import React, { useState, useCallback, useEffect } from "react";
import axiosService from "../../helpers/axios";
import { Spin, Segmented } from "antd";
import { LineChart } from "@mui/x-charts";

const STOCK_COLORS = [
  "#52c41a", "#1677ff", "#faad14", "#722ed1", "#eb2f96",
  "#13c2c2", "#fa541c", "#2f54eb", "#a0d911", "#fa8c16",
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

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const response = await axiosService.get("nala/api/stock-history/");
      setAllDates(response.data.dates || []);
      setAllSeries(response.data.series || []);
    } catch (error) {
      console.error("Failed to fetch stock history:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Sort series by last value (largest first) and assign stable colors
  const sortedSeries = [...allSeries]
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
      <h1>Portfolio History</h1>
      <div style={{ marginBottom: 16, display: "flex", alignItems: "center", gap: 16 }}>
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
          <LineChart
            height={480}
            // margin={{ left: 0 }}
            series={series.map((s, i) => ({
              id: String(s.id),
              data: s.data,
              label: s.name,
              stack: "total",
              area: true,
              showMark: false,
              color: STOCK_COLORS[i % STOCK_COLORS.length],
            }))}
            xAxis={[{
              data: dates,
              scaleType: "band",
              valueFormatter: (v) => v.slice(0, 7),
              tickInterval: (_, i) => {
                const step = Math.max(1, Math.floor(dates.length / 12));
                return i % step === 0;
              },
            }]}
            yAxis={[{ width: 60 }]}
            tooltip={{ trigger: "axis" }}
            sx={{
              "& .MuiAreaElement-root": { fillOpacity: 0.8 },
              "& .MuiChartsAxis-left .MuiChartsAxis-tickLabel": {
                textOverflow: "clip",
              },
            }}
          />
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
