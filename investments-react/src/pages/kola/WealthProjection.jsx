import React, { useState, useEffect, useMemo, useCallback, useDeferredValue } from "react";
import axiosService from "../../helpers/axios";
import {
  Spin,
  Segmented,
  Select,
  Switch,
  InputNumber,
  Table,
  Tag,
  Tooltip,
  Button,
  Typography,
  Alert,
  Modal,
} from "antd";
import { QuestionCircleOutlined } from "@ant-design/icons";
import { LineChart } from "@mui/x-charts";
import TrendingUpIcon from "@mui/icons-material/TrendingUp";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import { usePrivacy } from "../../hooks/privacyContext";
import { useUserFilter } from "../../hooks/userFilterContext";
import {
  REFERENCE,
  FULL_CREDIBILITY_YEARS,
  typicalContribution,
  defaultAssumptions,
  projectWealth,
} from "../../utils/wealthProjection";

const { Text } = Typography;

const TYPE_LABELS = {
  ETF: "ETF",
  STOCK: "Stocks",
  CRYPTO: "Crypto",
  ETC: "ETC",
  BOND: "Bonds",
  SAVINGS: "Savings",
};
const TAG_COLORS = {
  STOCK: "red",
  ETF: "green",
  ETC: "gold",
  CRYPTO: "geekblue",
  SAVINGS: "purple",
  BOND: "magenta",
};

// Chart lines: central estimate and the two scenarios around it
const COLORS = {
  central: "#1677ff",
  optimistic: "#389e0d",
  pessimistic: "#cf1322",
};
const INK = "#1f1f1f";
const MUTED = "#8c8c8c";
const BORDER = "#f0f0f0";
const NOWRAP = { whiteSpace: "nowrap" };
const NUMBERS = { fontVariantNumeric: "tabular-nums" };

const HORIZONS = [5, 10, 20, 30, 40];
const TABLE_YEARS = [0, 1, 2, 3, 5, 10, 15, 20, 25, 30, 35, 40];
const CONTRIBUTION_WINDOWS = [3, 6, 12];

const pct = (value, decimals = 1) =>
  value == null
    ? "–"
    : `${Number(value).toLocaleString("it-IT", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })} %`;

const compactEuro = (value) => {
  const abs = Math.abs(value);
  const fmt = (v, d) => v.toLocaleString("it-IT", { maximumFractionDigits: d });
  if (abs >= 1e6) return `${fmt(value / 1e6, 1)} M €`;
  if (abs >= 1e3) return `${fmt(value / 1e3, 0)}k €`;
  return `${fmt(value, 0)} €`;
};

// Keep every table cell and header on one line
const nowrapColumns = (columns) =>
  columns.map((column) => ({
    ...column,
    onCell: () => ({ style: NOWRAP }),
    onHeaderCell: () => ({ style: NOWRAP }),
  }));

// Small line sample matching a chart series
function LineMark({ color, dashed }) {
  return (
    <svg width="20" height="8" aria-hidden="true" style={{ flexShrink: 0 }}>
      <line
        x1="0"
        y1="4"
        x2="20"
        y2="4"
        stroke={color}
        strokeWidth={dashed ? 1.5 : 2.5}
        strokeDasharray={dashed ? "4 3" : undefined}
      />
    </svg>
  );
}

// A labelled control: label above, control below
function Field({ label, tooltip, children }) {
  const text = <span style={{ fontSize: 12, color: MUTED, ...NOWRAP }}>{label}</span>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      {tooltip ? (
        <Tooltip title={tooltip}>
          <span style={{ cursor: "help" }}>{text}</span>
        </Tooltip>
      ) : (
        text
      )}
      <div style={{ display: "flex", alignItems: "center", gap: 8, ...NOWRAP }}>{children}</div>
    </div>
  );
}

// "today → in N years" card
function FromToCard({ label, from, to, toColor, fromCaption, toCaption, footer, hero }) {
  return (
    <div
      style={{
        flex: hero ? "2 1 440px" : "1 1 280px",
        padding: "16px 20px",
        borderRadius: 10,
        border: `1px solid ${hero ? "#d6e4ff" : BORDER}`,
        background: hero ? "#f5f9ff" : "#fff",
        ...NUMBERS,
      }}
    >
      <div style={{ fontSize: 13, color: MUTED, ...NOWRAP }}>{label}</div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "auto auto auto",
          justifyContent: "start",
          alignItems: "end",
          columnGap: 14,
          marginTop: 6,
        }}
      >
        <span style={{ fontSize: hero ? 22 : 18, color: "#595959", ...NOWRAP }}>{from}</span>
        <ArrowForwardIcon sx={{ fontSize: hero ? 24 : 20, color: "#bfbfbf", mb: "3px" }} />
        <span style={{ fontSize: hero ? 30 : 22, fontWeight: 600, color: toColor || INK, ...NOWRAP }}>
          {to}
        </span>
        <span style={{ fontSize: 12, color: MUTED, ...NOWRAP }}>{fromCaption}</span>
        <span />
        <span style={{ fontSize: 12, color: MUTED, ...NOWRAP }}>{toCaption}</span>
      </div>
      {footer && (
        <div
          style={{
            marginTop: 12,
            paddingTop: 10,
            borderTop: `1px solid ${hero ? "#d6e4ff" : BORDER}`,
            fontSize: 13,
            color: "#595959",
            display: "flex",
            gap: 16,
            flexWrap: "wrap",
          }}
        >
          {footer}
        </div>
      )}
    </div>
  );
}

function LineLegend({ title, items }) {
  return (
    <div style={{ width: 260, flexShrink: 0, paddingTop: 20, ...NUMBERS }}>
      <div style={{ fontSize: 12, color: MUTED, marginBottom: 8 }}>{title}</div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "20px auto 1fr",
          columnGap: 8,
          rowGap: 8,
          alignItems: "center",
          fontSize: 13,
        }}
      >
        {items.map((item) => (
          <React.Fragment key={item.key}>
            <LineMark color={item.color} dashed={item.dashed} />
            <span style={NOWRAP}>{item.name}</span>
            <span style={{ textAlign: "right", fontWeight: 600, ...NOWRAP }}>{item.value}</span>
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

function SectionTitle({ title, subtitle, extra }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "flex-end",
        justifyContent: "space-between",
        gap: 16,
        margin: "32px 0 12px",
      }}
    >
      <div>
        <h3 style={{ margin: 0 }}>{title}</h3>
        {subtitle && <div style={{ fontSize: 13, color: MUTED, marginTop: 2 }}>{subtitle}</div>}
      </div>
      {extra}
    </div>
  );
}

function HowItWorks() {
  const item = { marginBottom: 10 };
  return (
    <ul style={{ paddingLeft: "1.2em", margin: 0, lineHeight: 1.6 }}>
      <li style={item}>
        <strong>Net values</strong>: every amount is what you would have if you sold everything at
        that date, after the 26 % tax on the gains of ETF, stocks and ETC. Savings and bonds are
        projected after tax already. Fees are not included.
      </li>
      <li style={item}>
        <strong>Invested and gain</strong>: invested is the money you have put in and still hold,
        plus the future monthly investments. Gain is the rest of the value: what you have gained so
        far plus what the investments will earn.
      </li>
      <li style={item}>
        <strong>Starting point</strong>: today's market value of ETF, stocks and ETC; principal plus
        interest accrued so far for savings accounts; the buy-and-hold value of bonds.
      </li>
      <li style={item}>
        <strong>Monthly investment</strong>: "last 3 / 6 / 12 months" is your typical month in that
        period. For each type it takes the median month, so big one-off investments (a new position,
        a bond, money moved from a matured savings account) don't count and the figure follows your
        recurring pace. "Saving plan" uses your recurring amounts. Each type keeps its own amount,
        editable in the table.
      </li>
      <li style={item}>
        <strong>Returns</strong> are yearly rates before tax. "Historical" is your own annual return
        so far, weighted by when you invested (XIRR). "Long-term" uses broad long-run averages
        ({Object.entries(REFERENCE)
          .map(([t, r]) => `${TYPE_LABELS[t]} ${r.rate} %`)
          .join(", ")}
        ). "Blended" mixes the two by how long you have held each type: 2 years of history count
        20 %, {FULL_CREDIBILITY_YEARS} years or more count fully. Savings and bonds use their
        contractual yield and are renewed at the same rate when they mature.
      </li>
      <li style={item}>
        <strong>Optimistic and pessimistic</strong>: a thousand simulated market paths, using each
        type's volatility and the correlation measured between types. 8 in 10 outcomes end between
        the two lines; the blue line is the central estimate, close to the median outcome.
      </li>
      <li>It is an estimate from today's data, not a forecast.</li>
    </ul>
  );
}

export default function WealthProjection() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [horizon, setHorizon] = useState(30);
  const [returnMode, setReturnMode] = useState("blended");
  // A window from CONTRIBUTION_WINDOWS (typical month) or "plan"
  const [contributionSource, setContributionSource] = useState(6);
  const [contributionGrowth, setContributionGrowth] = useState(0);
  const [inflation, setInflation] = useState(2);
  const [realTerms, setRealTerms] = useState(false);
  // Per-type edits on top of the defaults: { ETF: { rate, monthly } }
  const [overrides, setOverrides] = useState({});

  const { formatMoney, privacyMode } = usePrivacy();
  const { effectiveUserIds } = useUserFilter();

  const money = useCallback((value) => formatMoney(value || 0, 0), [formatMoney]);
  const signedMoney = useCallback(
    (value) => (value > 0 && !privacyMode ? "+" : "") + money(value),
    [money, privacyMode],
  );
  const axisEuro = useCallback((value) => (privacyMode ? "" : compactEuro(value)), [privacyMode]);

  const userIdsKey = effectiveUserIds.join(",");
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    axiosService
      .get("nala/api/wealth-projection/", { params: userIdsKey ? { user_ids: userIdsKey } : {} })
      .then((res) => {
        if (cancelled) return;
        setData(res.data);
        setOverrides({});
      })
      .catch((error) => console.error("Failed to fetch projection inputs:", error))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [userIdsKey]);

  const classes = useMemo(() => data?.classes || [], [data]);
  const types = useMemo(() => classes.map((c) => c.type), [classes]);

  const typical = useMemo(
    () =>
      Object.fromEntries(
        CONTRIBUTION_WINDOWS.map((w) => [w, typicalContribution(data?.monthly_flows, data?.as_of, types, w)]),
      ),
    [data, types],
  );
  const planTotal = useMemo(
    () => classes.reduce((sum, c) => sum + (c.saving_plan_monthly || 0), 0),
    [classes],
  );

  const rows = useMemo(
    () =>
      classes.map((c) => {
        const defaults = defaultAssumptions(c, returnMode);
        const edits = overrides[c.type] || {};
        const monthlyDefault =
          contributionSource === "plan"
            ? c.saving_plan_monthly
            : typical[contributionSource]?.byType[c.type];
        return {
          ...c,
          key: c.type,
          rate: edits.rate ?? Math.round(defaults.rate * 10) / 10,
          vol: defaults.vol,
          monthly: edits.monthly ?? Math.round(monthlyDefault || 0),
          rateEdited: edits.rate != null,
          monthlyEdited: edits.monthly != null,
        };
      }),
    [classes, returnMode, contributionSource, typical, overrides],
  );

  // The simulation takes up to ~0.1 s: let inputs repaint first, chart after.
  const deferredRows = useDeferredValue(rows);
  const points = useMemo(
    () =>
      projectWealth(
        deferredRows.map((r) => ({
          type: r.type,
          value: r.current_value,
          basis: r.cost_basis,
          rate: r.rate ?? 0,
          vol: r.vol,
          monthly: r.monthly ?? 0,
          taxOnGains: r.tax_on_gains,
        })),
        {
          years: horizon,
          contributionGrowth: contributionGrowth || 0,
          inflation: inflation || 0,
          real: realTerms,
          correlations: data?.correlations,
        },
      ),
    [deferredRows, horizon, contributionGrowth, inflation, realTerms, data],
  );

  // Own figures from a short history, compounded for decades, run away.
  const shortHistoryWarning = useMemo(() => {
    if (returnMode !== "historical") return null;
    const short = rows.filter(
      (r) => r.kind === "market" && r.historical_return != null && r.history_years < 3 && !r.rateEdited,
    );
    if (!short.length) return null;
    return short
      .map(
        (r) =>
          `${TYPE_LABELS[r.type]} ${pct(r.historical_return)} / yr comes from ${Number(
            r.history_years,
          ).toLocaleString("it-IT", { maximumFractionDigits: 1 })} years`,
      )
      .join(", ");
  }, [returnMode, rows]);

  const setOverride = (type, field, value) =>
    setOverrides((prev) => ({ ...prev, [type]: { ...prev[type], [field]: value } }));

  const clearOverrides = (field) =>
    setOverrides((prev) => {
      const next = {};
      Object.entries(prev).forEach(([type, edits]) => {
        const { [field]: _dropped, ...rest } = edits;
        if (Object.keys(rest).length) next[type] = rest;
      });
      return next;
    });

  const startYear = data?.as_of ? Number(data.as_of.slice(0, 4)) : new Date().getFullYear();
  const endYear = startYear + horizon;
  const today = points[0];
  const final = points[points.length - 1];
  const hasRange = final ? final.p90 - final.p10 > 0.5 : false;
  const totalMonthly = rows.reduce((sum, r) => sum + (r.monthly || 0), 0);
  const realCaption = realTerms ? " · today's €" : "";

  // --- Chart ----------------------------------------------------------------
  const chartSeries = useMemo(() => {
    const line = (id, label, key, color) => ({
      id,
      label,
      color,
      data: points.map((p) => p[key]),
      showMark: false,
      valueFormatter: money,
    });
    const central = line("central", "Central estimate", "value", COLORS.central);
    if (!hasRange) return [central];
    return [
      line("p90", "Optimistic", "p90", COLORS.optimistic),
      central,
      line("p10", "Pessimistic", "p10", COLORS.pessimistic),
    ];
  }, [points, hasRange, money]);

  const legendItems = final
    ? [
        ...(hasRange
          ? [{ key: "p90", name: "Optimistic", color: COLORS.optimistic, dashed: true, value: money(final.p90) }]
          : []),
        { key: "central", name: "Central estimate", color: COLORS.central, value: money(final.value) },
        ...(hasRange
          ? [{ key: "p10", name: "Pessimistic", color: COLORS.pessimistic, dashed: true, value: money(final.p10) }]
          : []),
      ]
    : [];

  const tickStep = horizon <= 10 ? 1 : 5;

  // --- By type --------------------------------------------------------------
  const weightedRate = useMemo(() => {
    const total = rows.reduce((sum, r) => sum + r.current_value, 0);
    return total > 0 ? rows.reduce((sum, r) => sum + r.current_value * (r.rate || 0), 0) / total : null;
  }, [rows]);

  const editedStyle = (edited) => (edited ? { outline: "2px solid #91caff", borderRadius: 6 } : {});

  const typeColumns = nowrapColumns([
    {
      title: "Type",
      dataIndex: "type",
      render: (type) => <Tag color={TAG_COLORS[type]}>{TYPE_LABELS[type] || type}</Tag>,
    },
    {
      title: "Value today",
      key: "today",
      align: "right",
      render: (_, r) => money(today?.byType[r.type]),
    },
    { title: "Invested", dataIndex: "cost_basis", align: "right", render: money },
    {
      title: (
        <Tooltip title="ETF, stocks, ETC: your annual return so far, weighted by when you invested (XIRR), before tax. Savings and bonds: their contractual yield.">
          Return so far
        </Tooltip>
      ),
      dataIndex: "historical_return",
      align: "right",
      render: (value, r) => {
        if (value == null) return <span style={{ color: MUTED }}>–</span>;
        return (
          <span>
            <Text type={value > 0 ? "success" : value < 0 ? "danger" : undefined}>{pct(value)}</Text>
            <span style={{ color: MUTED, fontSize: 12 }}>
              {r.kind === "market"
                ? ` · ${Number(r.history_years).toLocaleString("it-IT", { maximumFractionDigits: 1 })} yr`
                : " · fixed"}
            </span>
          </span>
        );
      },
    },
    {
      title: (
        <Tooltip title="Annual volatility: how far the optimistic and pessimistic scenarios spread. Savings and bonds held to maturity have none.">
          Volatility
        </Tooltip>
      ),
      dataIndex: "vol",
      align: "right",
      render: (value) => <span style={{ color: MUTED }}>{value ? pct(value, 0) : "–"}</span>,
    },
    {
      title: (
        <Tooltip title="Yearly return used for the projection. Edit to try your own.">Expected / yr</Tooltip>
      ),
      dataIndex: "rate",
      align: "right",
      render: (value, r) => (
        <InputNumber
          value={value}
          onChange={(v) => setOverride(r.type, "rate", v ?? 0)}
          step={0.5}
          precision={1}
          min={-50}
          max={100}
          addonAfter="%"
          size="small"
          style={{ width: 104, ...editedStyle(r.rateEdited) }}
        />
      ),
    },
    {
      title: "Monthly",
      dataIndex: "monthly",
      align: "right",
      render: (value, r) =>
        privacyMode ? (
          money(value)
        ) : (
          <InputNumber
            value={value}
            onChange={(v) => setOverride(r.type, "monthly", v ?? 0)}
            step={50}
            precision={0}
            min={0}
            addonAfter="€"
            size="small"
            style={{ width: 118, ...editedStyle(r.monthlyEdited) }}
          />
        ),
    },
    {
      title: `In ${endYear}`,
      key: "final",
      align: "right",
      render: (_, r) => <strong>{money(final?.byType[r.type])}</strong>,
    },
  ]);

  // --- Year by year ---------------------------------------------------------
  const yearRows = useMemo(() => {
    const years = [...new Set([...TABLE_YEARS.filter((y) => y < horizon), horizon])];
    return years.filter((y) => points[y]).map((y) => ({ ...points[y], key: y }));
  }, [points, horizon]);

  const yearColumns = nowrapColumns([
    {
      title: "Year",
      dataIndex: "year",
      render: (y) =>
        y === 0 ? (
          <strong>Today</strong>
        ) : (
          <span>
            <strong>{startYear + y}</strong> <span style={{ color: MUTED, fontSize: 12 }}>+{y} yr</span>
          </span>
        ),
    },
    { title: "Invested", dataIndex: "contributed", align: "right", render: money },
    {
      title: "Gain",
      dataIndex: "gain",
      align: "right",
      render: (v) => <Text type={v >= 0 ? "success" : "danger"}>{signedMoney(v)}</Text>,
    },
    {
      title: (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <LineMark color={COLORS.central} /> Value
        </span>
      ),
      dataIndex: "value",
      align: "right",
      render: (v) => <strong>{money(v)}</strong>,
    },
    ...(hasRange
      ? [
          {
            title: (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <LineMark color={COLORS.pessimistic} dashed /> Pessimistic
              </span>
            ),
            dataIndex: "p10",
            align: "right",
            render: money,
          },
          {
            title: (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <LineMark color={COLORS.optimistic} dashed /> Optimistic
              </span>
            ),
            dataIndex: "p90",
            align: "right",
            render: money,
          },
        ]
      : []),
  ]);

  // Right after the data arrives the deferred projection is still empty for
  // one render: keep the spinner instead of flashing zeros.
  const projecting = classes.length > 0 && deferredRows.length === 0;
  const hasData = classes.length > 0 && deferredRows.length > 0 && final;
  const editedCount = Object.keys(overrides).length;

  const contributionOptions = [
    ...CONTRIBUTION_WINDOWS.map((w) => ({
      value: w,
      label: `Typical month, last ${w} months · ${money(typical[w].total)}`,
    })),
    { value: "plan", label: `Saving plan · ${money(planTotal)}` },
  ];

  return (
    <div style={{ maxWidth: 1280 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
        <h1 style={{ margin: "0.67em 0" }}>
          <TrendingUpIcon sx={{ fontSize: 28, verticalAlign: "middle", mr: 1, mb: "2px" }} /> Wealth
          Projection
        </h1>
        <Tooltip title="How the projection works">
          <Button
            type="text"
            shape="circle"
            aria-label="How the projection works"
            icon={<QuestionCircleOutlined style={{ fontSize: 18, color: MUTED }} />}
            onClick={() => setHelpOpen(true)}
          />
        </Tooltip>
      </div>
      <Modal
        title="How the projection works"
        open={helpOpen}
        onCancel={() => setHelpOpen(false)}
        footer={null}
        width={680}
      >
        <HowItWorks />
      </Modal>

      {/* Settings */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "16px 28px",
          padding: "14px 20px",
          background: "#fafafa",
          border: `1px solid ${BORDER}`,
          borderRadius: 10,
          marginBottom: 16,
        }}
      >
        <Field label="Horizon">
          <Segmented
            options={HORIZONS.map((y) => ({ label: `${y} yr`, value: y }))}
            value={horizon}
            onChange={setHorizon}
          />
        </Field>
        <Field label="Returns" tooltip="Which yearly return to assume for each type. Details under the ? icon.">
          <Segmented
            value={returnMode}
            onChange={(mode) => {
              setReturnMode(mode);
              clearOverrides("rate");
            }}
            options={[
              { value: "blended", label: "Blended" },
              { value: "historical", label: "Historical" },
              { value: "longterm", label: "Long-term" },
            ]}
          />
        </Field>
        <Field
          label="Monthly investment"
          tooltip="Your typical month (the median month of each type, so one-off big investments don't count), or your saving plan."
        >
          <Select
            value={contributionSource}
            onChange={(source) => {
              setContributionSource(source);
              clearOverrides("monthly");
            }}
            options={contributionOptions}
            style={{ width: 330 }}
          />
        </Field>
        <Field label="Yearly increase" tooltip="Raise the monthly investment by this much every year.">
          <InputNumber
            value={contributionGrowth}
            onChange={setContributionGrowth}
            min={0}
            max={20}
            step={1}
            addonAfter="%"
            style={{ width: 96 }}
          />
        </Field>
        <Field label="Inflation" tooltip="Switch on to show every amount in today's purchasing power.">
          <InputNumber
            value={inflation}
            onChange={setInflation}
            min={0}
            max={15}
            step={0.5}
            addonAfter="%"
            style={{ width: 96 }}
          />
          <Switch checked={realTerms} onChange={setRealTerms} size="small" />
          <span style={{ fontSize: 13, color: "#595959" }}>in today's €</span>
        </Field>
      </div>

      {shortHistoryWarning && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message={`${shortHistoryWarning} of history. Compounding a short track record for decades is unrealistic: consider Blended, or edit the expected return below.`}
        />
      )}

      <Spin spinning={loading || projecting}>
        {hasData ? (
          <>
            {/* Headline */}
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 8 }}>
              <FromToCard
                hero
                label="Net worth"
                from={money(today.value)}
                to={money(final.value)}
                fromCaption="today"
                toCaption={`in ${horizon} years · ${endYear}${realCaption}`}
                footer={
                  hasRange && (
                    <>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, ...NOWRAP }}>
                        <LineMark color={COLORS.pessimistic} dashed /> Pessimistic{" "}
                        <strong>{money(final.p10)}</strong>
                      </span>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, ...NOWRAP }}>
                        <LineMark color={COLORS.optimistic} dashed /> Optimistic{" "}
                        <strong>{money(final.p90)}</strong>
                      </span>
                    </>
                  )
                }
              />
              <FromToCard
                label="Invested"
                from={money(today.contributed)}
                to={money(final.contributed)}
                fromCaption="today"
                toCaption={`${endYear}${realCaption}`}
                footer={
                  <span style={NOWRAP}>
                    + <strong>{money(totalMonthly)}</strong> / month
                    {contributionGrowth > 0 ? `, growing ${contributionGrowth} % a year` : ""}
                  </span>
                }
              />
              <FromToCard
                label="Gain"
                from={signedMoney(today.gain)}
                to={signedMoney(final.gain)}
                toColor={final.gain >= 0 ? COLORS.optimistic : COLORS.pessimistic}
                fromCaption="so far"
                toCaption={`${endYear}${realCaption}`}
                footer={
                  final.contributed > 0 && (
                    <span style={NOWRAP}>
                      every € invested becomes{" "}
                      <strong>
                        {(final.value / final.contributed).toLocaleString("it-IT", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{" "}
                        €
                      </strong>
                    </span>
                  )
                }
              />
            </div>

            {/* Chart */}
            <div style={{ display: "flex", gap: 24, alignItems: "flex-start" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <LineChart
                  height={420}
                  series={chartSeries}
                  xAxis={[
                    {
                      data: points.map((p) => p.year),
                      scaleType: "point",
                      valueFormatter: (y, ctx) =>
                        ctx.location === "tooltip"
                          ? `${startYear + y}${y === 0 ? " · today" : ` · in ${y} years`}${realCaption}`
                          : String(startYear + y),
                      tickInterval: (y) => y % tickStep === 0,
                    },
                  ]}
                  yAxis={[{ width: 72, min: 0, valueFormatter: axisEuro }]}
                  hideLegend
                  tooltip={{ trigger: "axis" }}
                  grid={{ horizontal: true }}
                  margin={{ left: 8, right: 16 }}
                  sx={{
                    "& .MuiLineElement-series-central": { strokeWidth: 2.5 },
                    "& .MuiLineElement-series-p90, & .MuiLineElement-series-p10": {
                      strokeDasharray: "6 4",
                      strokeWidth: 1.75,
                    },
                    "& .MuiChartsGrid-horizontalLine": { stroke: BORDER, strokeWidth: 1 },
                    "& .MuiChartsAxis-tickLabel": { fill: MUTED },
                    "& .MuiChartsAxis-line, & .MuiChartsAxis-tick": { stroke: "#d9d9d9" },
                  }}
                />
              </div>
              <LineLegend title={`In ${endYear}${realCaption}`} items={legendItems} />
            </div>

            {/* By type */}
            <SectionTitle
              title="By type"
              subtitle="Edit the expected return or the monthly investment of a type to try your own scenario."
              extra={
                editedCount > 0 && (
                  <Button size="small" onClick={() => setOverrides({})}>
                    Reset edits
                  </Button>
                )
              }
            />
            <div style={{ display: "inline-block", maxWidth: "100%", ...NUMBERS }}>
              <Table
                size="middle"
                columns={typeColumns}
                dataSource={rows}
                pagination={false}
                scroll={{ x: "max-content" }}
                summary={() => (
                  <Table.Summary.Row style={{ background: "#fafafa", fontWeight: 600 }}>
                    <Table.Summary.Cell index={0}>Total</Table.Summary.Cell>
                    <Table.Summary.Cell index={1} align="right">
                      <span style={NOWRAP}>{money(today.value)}</span>
                    </Table.Summary.Cell>
                    <Table.Summary.Cell index={2} align="right">
                      <span style={NOWRAP}>{money(today.contributed)}</span>
                    </Table.Summary.Cell>
                    <Table.Summary.Cell index={3} />
                    <Table.Summary.Cell index={4} />
                    <Table.Summary.Cell index={5} align="right">
                      <Tooltip title="Weighted by today's value">
                        <span style={NOWRAP}>{pct(weightedRate)}</span>
                      </Tooltip>
                    </Table.Summary.Cell>
                    <Table.Summary.Cell index={6} align="right">
                      <span style={NOWRAP}>{money(totalMonthly)}</span>
                    </Table.Summary.Cell>
                    <Table.Summary.Cell index={7} align="right">
                      <span style={NOWRAP}>{money(final.value)}</span>
                    </Table.Summary.Cell>
                  </Table.Summary.Row>
                )}
              />
            </div>

            {/* Year by year */}
            <SectionTitle
              title="Year by year"
              subtitle={`Net values${realTerms ? " in today's €" : ""}. Gain includes what you have gained so far.`}
            />
            <div style={{ display: "inline-block", maxWidth: "100%", ...NUMBERS }}>
              <Table
                size="middle"
                columns={yearColumns}
                dataSource={yearRows}
                pagination={false}
                scroll={{ x: "max-content" }}
              />
            </div>
          </>
        ) : (
          !loading &&
          !projecting && (
            <p style={{ color: MUTED }}>
              Nothing to project yet: record some movements, savings accounts or bonds first.
            </p>
          )
        )}
      </Spin>
    </div>
  );
}
