import React from "react";
import { Tooltip } from "antd";
import { usePrivacy } from "../../hooks/privacyContext";

export const DISTRIBUTION_COLORS = [
  "#52c41a", "#1677ff", "#faad14", "#722ed1", "#eb2f96",
  "#13c2c2", "#fa541c", "#2f54eb", "#a0d911", "#fa8c16",
];

const formatPct = (value) =>
  Number(value || 0).toLocaleString("it-IT", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

/**
 * Horizontal stacked bar(s) showing how the portfolio value is split across assets.
 *
 * `bars` is a list of `{ label?, items: [{ name, value, percentage, color }] }`.
 * With more than one bar they are stacked (e.g. current vs. simulated) and the
 * legend shows each asset's percentage per bar ("45,0% → 40,0%").
 */
export default function AssetDistributionBar({ bars, style }) {
  const { formatMoney } = usePrivacy();
  const visibleBars = (bars || []).filter((b) => b.items?.length);
  if (!visibleBars.length) return null;

  const hasLabels = visibleBars.some((b) => b.label);

  // Legend: union of assets in bar order, coloured by first occurrence
  const legend = [];
  const seen = new Set();
  visibleBars.forEach((bar) =>
    bar.items.forEach((item) => {
      if (seen.has(item.name)) return;
      seen.add(item.name);
      legend.push({ name: item.name, color: item.color });
    }),
  );
  const pctFor = (bar, name) => bar.items.find((i) => i.name === name)?.percentage || 0;

  return (
    <div style={{ marginBottom: 24, ...style }}>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: hasLabels ? "auto 1fr" : "1fr",
          alignItems: "center",
          columnGap: 12,
          rowGap: 6,
        }}
      >
        {visibleBars.map((bar, idx) => (
          <React.Fragment key={bar.label || idx}>
            {hasLabels && (
              <span style={{ fontSize: 13, color: "#888", whiteSpace: "nowrap" }}>{bar.label}</span>
            )}
            <div style={{ display: "flex", borderRadius: 6, overflow: "hidden", height: 24 }}>
              {bar.items.map((item) => (
                <Tooltip
                  key={item.name}
                  title={`${item.name}: ${formatMoney(item.value, 2)} (${formatPct(item.percentage)}%)`}
                >
                  <div
                    style={{
                      width: `${item.percentage}%`,
                      backgroundColor: item.color,
                      height: "100%",
                      transition: "width 0.3s",
                    }}
                  />
                </Tooltip>
              ))}
            </div>
          </React.Fragment>
        ))}
      </div>
      <div style={{ display: "flex", gap: 16, marginTop: 8, flexWrap: "wrap" }}>
        {legend.map((item) => (
          <div key={item.name} style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <div style={{ width: 12, height: 12, borderRadius: 2, backgroundColor: item.color }} />
            <span>
              {item.name}{" "}
              {visibleBars.map((bar) => `${formatPct(pctFor(bar, item.name))}%`).join(" → ")}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
