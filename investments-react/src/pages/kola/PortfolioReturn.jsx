import React, { useState, useCallback, useEffect } from "react";
import axiosService from "../../helpers/axios";
import { Spin, Segmented } from "antd";
import { LineChart } from "@mui/x-charts";
import ShowChartIcon from "@mui/icons-material/ShowChart";

const RANGES = [
  { label: "1M", months: 1 },
  { label: "3M", months: 3 },
  { label: "6M", months: 6 },
  { label: "1Y", months: 12 },
  { label: "3Y", months: 36 },
  { label: "All", months: null },
];

export default function PortfolioReturn() {
  const [allDates, setAllDates] = useState([]);
  const [allReturns, setAllReturns] = useState([]);
  const [loading, setLoading] = useState(false);
  const [range, setRange] = useState("1Y");

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const response = await axiosService.get("nala/api/portfolio-return-history/");
      setAllDates(response.data.dates || []);
      setAllReturns(response.data.returns || []);
    } catch (error) {
      console.error("Failed to fetch portfolio return:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Filter by selected range
  const { dates, returns } = (() => {
    const months = RANGES.find((r) => r.label === range)?.months;
    if (!months || allDates.length === 0) {
      return { dates: allDates, returns: allReturns };
    }
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - months);
    const cutoffStr = cutoff.toISOString().slice(0, 10);
    const startIdx = allDates.findIndex((d) => d >= cutoffStr);
    if (startIdx === -1) return { dates: allDates, returns: allReturns };
    return {
      dates: allDates.slice(startIdx),
      returns: allReturns.slice(startIdx),
    };
  })();

  const currentReturn = returns.length > 0 ? returns[returns.length - 1] : null;

  // Calculate where 0% sits in the data range for the gradient
  const minVal = returns.length > 0 ? Math.min(...returns) : 0;
  const maxVal = returns.length > 0 ? Math.max(...returns) : 0;
  // SVG gradient goes top-to-bottom (0% = top = max, 100% = bottom = min)
  const range_ = maxVal - minVal || 1;
  const zeroStop = ((maxVal - 0) / range_) * 100;

  return (
    <div>
      <h1><ShowChartIcon sx={{ fontSize: 28, verticalAlign: "middle", mr: 1, mb: "2px" }} /> Assets Interest %</h1>
      <div style={{ marginBottom: 16, display: "flex", alignItems: "center", gap: 16 }}>
        <Segmented
          options={RANGES.map((r) => r.label)}
          value={range}
          onChange={setRange}
        />
        {currentReturn !== null && (
          <span style={{ color: currentReturn >= 0 ? "#52c41a" : "#f5222d", fontSize: 13 }}>
            Current:{" "}
            <strong>
              {currentReturn >= 0 ? "+" : ""}
              {currentReturn.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %
            </strong>
          </span>
        )}
      </div>
      <Spin spinning={loading}>
        {dates.length > 0 && returns.length > 0 ? (
          <LineChart
            height={480}
            series={[{
              data: returns,
              label: "Return %",
              area: true,
              showMark: false,
              color: "url(#returnLineGradient)",
              valueFormatter: (v) => v != null ? `${v.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %` : "",
            }]}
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
            tooltip={{ trigger: "axis" }}
            sx={{
              "& .MuiAreaElement-root": {
                fill: "url(#returnAreaGradient)",
                fillOpacity: 0.3,
              },
              "& .MuiLineElement-root": {
                stroke: "url(#returnLineGradient)",
                strokeWidth: 2,
              },
            }}
          >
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
          </LineChart>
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
