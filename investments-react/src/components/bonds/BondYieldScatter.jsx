import React, { createContext, useContext, useMemo } from "react";
import dayjs from "dayjs";
import {
  ScatterChart,
  ChartsTooltipContainer,
  ChartsTooltipPaper,
  useItemTooltip,
  useXScale,
  useYScale,
  useDrawingArea,
} from "@mui/x-charts";
import ChartSideLegend from "../layout/ChartSideLegend";
import {
  formatNumber,
  formatDate,
  countryFlag,
  countryLabel,
  currencySymbol,
  ISSUER_TYPES,
} from "./marketBondUi";

// One series per issuer type, in the colours of the Gov / Supra / Corp tags
// (validated for colour-blind separation; orange darkened for contrast).
const TYPE_COLORS = { GOV: "#1677ff", SUPRA: "#722ed1", CORP: "#d46b08" };
const TREND_COLOR = "#262626";
const YEAR_MS = 365.25 * 24 * 3600 * 1000;

const signed = (v, decimals = 2) => `${v < 0 ? "−" : "+"}${formatNumber(Math.abs(v), decimals)}`;

// Time-axis ticks fall on whole years, or on months for short ranges.
const tickLabel = (v) => {
  const d = dayjs(v);
  return d.month() === 0 && d.date() === 1 ? d.format("YYYY") : d.format("MM/YYYY");
};

// Ordinary least squares y = intercept + slope·x, with R².
const ols = (xs, ys) => {
  const n = xs.length;
  const mx = xs.reduce((s, x) => s + x, 0) / n;
  const my = ys.reduce((s, y) => s + y, 0) / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  xs.forEach((x, i) => {
    const dx = x - mx;
    const dy = ys[i] - my;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  });
  if (!sxx) return null;
  const slope = sxy / sxx;
  return { slope, intercept: my - slope * mx, r2: syy ? (sxy * sxy) / (sxx * syy) : 0 };
};

// Trend of net yield against years to maturity: a straight line
// (yield = a + b·years) or a log curve (yield = a + b·ln years), whichever
// fits better (higher R²). Yields usually rise fast on short maturities and
// flatten later, which the log curve follows; over a narrow range the two are
// almost the same. Years are counted from `now` (> 0: the screener hides
// bonds maturing within months).
const trendFit = (years, ys) => {
  if (years.length < 3) return null;
  const linear = ols(years, ys);
  const log = years.every((x) => x > 0) ? ols(years.map(Math.log), ys) : null;
  const isLog = !!log && (!linear || log.r2 > linear.r2);
  const fit = isLog ? log : linear;
  if (!fit) return null;
  const { slope, intercept } = fit;
  return {
    kind: isLog ? "log" : "linear",
    slope,
    r2: fit.r2,
    otherR2: isLog ? linear?.r2 : log?.r2,
    xMin: Math.min(...years),
    xMax: Math.max(...years),
    at: isLog ? (x) => intercept + slope * Math.log(x) : (x) => intercept + slope * x,
  };
};

// seriesId → the bonds behind that series' points, plus the fit, for the tooltip.
const ChartContext = createContext(null);

function BondTooltipContent() {
  const item = useItemTooltip();
  const ctx = useContext(ChartContext);
  const b = item && ctx?.rowsBySeries.get(item.identifier.seriesId)?.[item.identifier.dataIndex];
  if (!b) return null;
  const vsTrend = ctx.fit ? b.net_yield - ctx.fit.at(ctx.yearsOf(b)) : null;
  return (
    <ChartsTooltipPaper sx={{ px: 1.5, py: 1, fontSize: 13, lineHeight: 1.6, maxWidth: 440 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 600 }}>
        <span
          style={{ width: 8, height: 8, borderRadius: "50%", background: item.color, flexShrink: 0 }}
        />
        {b.name}
      </div>
      <div style={{ color: "#8c8c8c" }}>
        {countryFlag(b.country)} {countryLabel(b.country)} · {ISSUER_TYPES[b.issuer_type]?.full} ·
        price {currencySymbol(b.currency)} {formatNumber(b.price, 2)}
      </div>
      <div>
        Ends <b>{formatDate(b.maturity_date)}</b>
        {b.years_to_maturity != null && ` · ${formatNumber(b.years_to_maturity, 1)} years`}
      </div>
      <div>
        Net yield <b>{formatNumber(b.net_yield, 2)} % / year</b>
        {b.net_total_pct != null && ` · ${signed(b.net_total_pct, 1)} % in total`}
      </div>
      {vsTrend != null && (
        <div>
          <b style={{ color: vsTrend >= 0 ? "#389e0d" : "#cf1322" }}>{signed(vsTrend)} pp</b>{" "}
          {vsTrend >= 0 ? "above" : "below"} the trend
        </div>
      )}
    </ChartsTooltipPaper>
  );
}

const BondTooltip = (props) => (
  <ChartsTooltipContainer {...props} trigger="item">
    <BondTooltipContent />
  </ChartsTooltipContainer>
);

// The trend across the plotted maturities, clipped to the plot.
function TrendLine({ fit, now }) {
  const xScale = useXScale();
  const yScale = useYScale();
  const { left, top, width, height } = useDrawingArea();
  const steps = fit.kind === "log" ? 80 : 1;
  const d = Array.from({ length: steps + 1 }, (_, i) => {
    const years = fit.xMin + ((fit.xMax - fit.xMin) * i) / steps;
    return `${i ? "L" : "M"}${xScale(new Date(now + years * YEAR_MS))},${yScale(fit.at(years))}`;
  }).join(" ");
  return (
    <g pointerEvents="none">
      <clipPath id="bond-trend-clip">
        <rect x={left} y={top} width={width} height={height} />
      </clipPath>
      <g clipPath="url(#bond-trend-clip)" fill="none">
        {/* white halo keeps the dashes readable over dense dots */}
        <path d={d} stroke="#fff" strokeOpacity={0.8} strokeWidth={4} />
        <path d={d} stroke={TREND_COLOR} strokeWidth={1.5} strokeDasharray="7 4" />
      </g>
    </g>
  );
}

/**
 * Net yield against maturity date for the bonds passed in (the screener's
 * filtered list, all pages), with a trend through them. Click a dot to open
 * that bond.
 */
export default function BondYieldScatter({ bonds, onSelect, height = 460 }) {
  const { series, ctx, legendItems, missing, now, spanYears } = useMemo(() => {
    const now = Date.now();
    const yearsOf = (b) => (dayjs(b.maturity_date).valueOf() - now) / YEAR_MS;
    const byType = new Map(Object.keys(ISSUER_TYPES).map((t) => [t, []]));
    const plotted = [];
    bonds.forEach((b) => {
      if (b.net_yield == null || !b.maturity_date) return;
      plotted.push(b);
      (byType.get(b.issuer_type) || byType.get("CORP")).push(b);
    });
    const types = [...byType.entries()].filter(([, rows]) => rows.length);
    const years = plotted.map(yearsOf);
    return {
      now,
      spanYears: years.length ? Math.max(...years) - Math.min(...years) : 0,
      missing: bonds.length - plotted.length,
      ctx: {
        rowsBySeries: new Map(types),
        yearsOf,
        fit: trendFit(plotted.map(yearsOf), plotted.map((b) => b.net_yield)),
      },
      series: types.map(([type, rows]) => ({
        id: type,
        label: ISSUER_TYPES[type].full,
        color: TYPE_COLORS[type],
        markerSize: 4,
        data: rows.map((b) => ({
          id: b.isin,
          x: dayjs(b.maturity_date).valueOf(),
          y: b.net_yield,
        })),
        highlightScope: { highlight: "item", fade: "global" },
      })),
      legendItems: types.map(([type, rows]) => ({
        key: type,
        name: ISSUER_TYPES[type].full,
        color: TYPE_COLORS[type],
        value: rows.length,
        valueColor: "#595959",
      })),
    };
  }, [bonds]);

  if (!series.length) {
    return <div style={{ padding: 48, textAlign: "center", color: "#888" }}>No bonds to plot.</div>;
  }
  const { fit } = ctx;

  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <ChartContext.Provider value={ctx}>
          <ScatterChart
            height={height}
            series={series}
            xAxis={[
              {
                scaleType: "time",
                label: "Maturity (when the investment ends)",
                valueFormatter: tickLabel,
                // Yearly ticks unless the maturities span only a few years.
                tickMinStep: spanYears > 3 ? YEAR_MS : undefined,
              },
            ]}
            yAxis={[
              {
                label: "Net yield / year",
                width: 60,
                valueFormatter: (v) => `${v.toLocaleString("it-IT")}%`,
              },
            ]}
            grid={{ horizontal: true, vertical: true }}
            hideLegend
            slots={{ tooltip: BondTooltip }}
            onItemClick={(_e, item) => {
              const isin = series.find((s) => s.id === item?.seriesId)?.data[item.dataIndex]?.id;
              if (isin) onSelect(isin);
            }}
            sx={{
              "& .MuiChartsGrid-line": { stroke: "#e0e0e0", strokeWidth: 0.5 },
              "& .MuiChartsAxis-label": { fill: "#888" },
              "& circle": { stroke: "#fff", strokeWidth: 1, cursor: "pointer" },
            }}
          >
            {fit && <TrendLine fit={fit} now={now} />}
          </ScatterChart>
        </ChartContext.Provider>
      </div>
      <div style={{ width: 190, fontSize: 13 }}>
        <ChartSideLegend items={legendItems} width={190} />
        {fit && (
          <div style={{ marginTop: 16, lineHeight: 1.6 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <svg width={20} height={12} aria-hidden>
                <line x1={0} y1={6} x2={20} y2={6} stroke={TREND_COLOR} strokeWidth={1.5} strokeDasharray="7 4" />
              </svg>
              Trend: {fit.kind === "log" ? "log curve" : "straight line"}
            </div>
            <div style={{ color: "#8c8c8c" }}>
              {fit.kind === "log"
                ? `${signed(fit.slope * Math.LN2)} pp each time the years to maturity double`
                : `${signed(fit.slope)} pp per extra year to maturity`}
              <br />
              R² {formatNumber(fit.r2, 2)}
              {fit.otherR2 != null &&
                ` (${fit.kind === "log" ? "straight line" : "log curve"} ${formatNumber(fit.otherR2, 2)})`}
            </div>
          </div>
        )}
        {missing > 0 && (
          <div style={{ fontSize: 12, color: "#888", marginTop: 12 }}>
            {missing} without a projection not shown
          </div>
        )}
      </div>
    </div>
  );
}
