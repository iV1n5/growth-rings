// Shared display helpers for the bond screener page and its detail modal.
import React from "react";
import dayjs from "dayjs";
import { Tag, Tooltip } from "antd";

export const formatNumber = (value, decimals = 2) => {
  if (value == null) return "";
  return Number(value).toLocaleString("it-IT", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    // Italian skips the separator on 4-digit numbers (9315,14 but
    // 12.948,51); always group so amounts side by side read alike.
    useGrouping: "always",
  });
};

export const formatEuro = (value, decimals = 2) =>
  value == null ? "" : `€ ${formatNumber(value, decimals)}`;

export const formatDate = (v) => (v ? dayjs(v).format("DD/MM/YYYY") : "");

// ---- countries -------------------------------------------------------------
// The API sends ISO codes, plus two pseudo-countries for supranationals:
// EU (EU, EIB, EFSF, ESM, EBRD) and INT (World Bank group).

const regionNames =
  typeof Intl !== "undefined" && Intl.DisplayNames
    ? new Intl.DisplayNames(["en"], { type: "region" })
    : null;

export const countryLabel = (code) => {
  if (code === "EU") return "European institutions";
  if (code === "INT") return "International";
  if (!code) return "Unknown";
  try {
    return regionNames?.of(code) || code;
  } catch {
    return code;
  }
};

export const countryFlag = (code) => {
  if (code === "INT") return "🌐";
  if (!code || code.length !== 2) return "🏳️";
  return String.fromCodePoint(
    ...[...code.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65),
  );
};

export const CountryName = ({ code }) => (
  <span style={{ whiteSpace: "nowrap" }}>
    <span style={{ marginRight: 6 }}>{countryFlag(code)}</span>
    {countryLabel(code)}
  </span>
);

// ---- categorical tags ------------------------------------------------------

export const ISSUER_TYPES = {
  GOV: { label: "Gov", full: "Government", color: "blue" },
  SUPRA: { label: "Supra", full: "Supranational", color: "purple" },
  CORP: { label: "Corp", full: "Corporate", color: "orange" },
};

export const COUPON_TYPES = {
  FIXED: { label: "Fixed", color: "default", help: "Fixed coupon" },
  STEP: {
    label: "Step",
    color: "geekblue",
    help: "Step-up / step-down: the coupon changes over time (already in the net yield)",
  },
  ZERO: {
    label: "Zero",
    color: "cyan",
    help: "Zero coupon: the whole return is the discount to redemption",
  },
  INDEXED: {
    label: "Inflation",
    color: "gold",
    help: "Inflation-linked (BTP Italia / BTP€i): projected without indexation, so the net yield is understated",
  },
};

export const MARKET_LABELS = { MOT: "MOT", EUROTLX: "EuroTLX" };

export const IssuerTypeTag = ({ type }) => {
  const meta = ISSUER_TYPES[type];
  if (!meta) return null;
  return (
    <Tooltip title={meta.full}>
      <Tag color={meta.color} bordered={false}>
        {meta.label}
      </Tag>
    </Tooltip>
  );
};

export const CouponTypeTag = ({ type }) => {
  const meta = COUPON_TYPES[type];
  if (!meta) return null;
  return (
    <Tooltip title={meta.help}>
      <Tag color={meta.color} bordered={false}>
        {meta.label}
      </Tag>
    </Tooltip>
  );
};

// Signal-strength bars, coloured by the rating itself: 1 red → 4 green.
const VOLUME_COLORS = { 1: "#ff4d4f", 2: "#fa8c16", 3: "#a0d911", 4: "#52c41a" };
const VOLUME_LABELS = { 0: "no trades", 1: "very low", 2: "low", 3: "good", 4: "high" };

export const VolumeBars = ({ value }) => {
  const level = value ?? 0;
  return (
    <Tooltip title={`Volume rating ${value ?? "–"} / 4 · ${VOLUME_LABELS[level] || ""} liquidity`}>
      <span
        style={{
          display: "inline-flex",
          alignItems: "flex-end",
          gap: 2,
          height: 14,
        }}
      >
        {[1, 2, 3, 4].map((i) => (
          <span
            key={i}
            style={{
              width: 4,
              height: 3 + i * 2.5,
              borderRadius: 1,
              background: level >= i ? VOLUME_COLORS[level] : "#e8e8e8",
            }}
          />
        ))}
      </span>
    </Tooltip>
  );
};

const CURRENCY_SYMBOLS = { EUR: "€", USD: "$", GBP: "£", CHF: "CHF", JPY: "¥" };
export const currencySymbol = (code) => CURRENCY_SYMBOLS[code] || code;

export const FREQUENCY_LABELS = {
  0: "zero coupon",
  1: "annual",
  2: "semiannual",
  4: "quarterly",
  12: "monthly",
};

// Green on the day of the sync, fading through amber to red at 7+ days old.
export const freshness = (iso) => {
  if (!iso) return { color: "#cf1322", days: null };
  const days = Math.max(
    0,
    dayjs().startOf("day").diff(dayjs(iso).startOf("day"), "day"),
  );
  const hue = 120 * (1 - Math.min(days, 7) / 7);
  return { color: `hsl(${hue}, 70%, 36%)`, days };
};
