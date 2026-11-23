import React from "react";

/**
 * Vertical legend rendered to the right of a chart, with a fixed width so the
 * chart keeps the same size whatever the legend contains.
 *
 * items: [{ key, name, color, value?, valueColor? }] — shown in the given order.
 * highlightedKey / onHighlight: optional hover-highlight wiring with the chart.
 */
export default function ChartSideLegend({
  items,
  width = 240,
  maxHeight = 480,
  highlightedKey = null,
  onHighlight = null,
}) {
  const hasValues = items.some((item) => item.value != null);

  return (
    <div
      style={{
        width,
        maxHeight,
        flexShrink: 0,
        overflowY: "auto",
        paddingTop: 16,
        display: "grid",
        gridTemplateColumns: hasValues ? "12px minmax(0, 1fr) auto" : "12px minmax(0, 1fr)",
        columnGap: 8,
        rowGap: 4,
        alignItems: "center",
        alignContent: "start",
        fontSize: 13,
      }}
    >
      {items.map((item) => {
        const hoverProps = onHighlight
          ? {
              onMouseEnter: () => onHighlight(item.key),
              onMouseLeave: () => onHighlight(null),
            }
          : {};
        const highlighted = highlightedKey != null && highlightedKey === item.key;
        return (
          <React.Fragment key={item.key}>
            <span
              style={{ width: 12, height: 12, borderRadius: 2, backgroundColor: item.color }}
              {...hoverProps}
            />
            <span
              title={item.name}
              style={{
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                cursor: "default",
                userSelect: "none",
                textDecoration: highlighted ? "underline" : "none",
              }}
              {...hoverProps}
            >
              {item.name}
            </span>
            {hasValues && (
              <span
                style={{
                  textAlign: "right",
                  fontWeight: 600,
                  whiteSpace: "nowrap",
                  color: item.value != null ? item.valueColor : "#888",
                }}
                {...hoverProps}
              >
                {item.value ?? "–"}
              </span>
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}
