import React, { useState, useMemo, useCallback, useEffect } from "react";
import { EditableTable } from "../../components/tables";
import axiosService from "../../helpers/axios";
import {
  createStringSorter,
  createNumberSorter,
  createDateSorter,
} from "../../utils";
import dayjs from "dayjs";
import { Progress, Tooltip, Typography, Switch, Modal } from "antd";
import { usePrivacy } from "../../hooks/privacyContext";
import { useUserFilter } from "../../hooks/userFilterContext";
import PercentIcon from "@mui/icons-material/Percent";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";

const { Text, Title, Paragraph } = Typography;

const API_ENDPOINTS = {
  list: "nala/api/bond-performance/",
  create: "nala/api/bond-performance/",
  update: "nala/api/bond-performance/",
  delete: "nala/api/bond-performance/",
};

const FREQ_LABELS = {
  0: "Zero",
  1: "Annual",
  2: "Semi.",
  4: "Quart.",
  12: "Monthly",
};

const formatNumber = (value, decimals = 2) => {
  if (!value && value !== 0) return "";
  return Number(value).toLocaleString("it-IT", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
};

const formatEuro = (formatMoney, value, decimals = 2) => {
  if (!value && value !== 0) return "";
  return "€ " + formatMoney(value, decimals, "").trim();
};

// Field reference shown in the info modal. Keep this in sync with the columns
// below.
const FIELD_DOCS = [
  {
    group: "Purchase — what you put in (grey)",
    color: "#595959",
    fields: [
      {
        name: "Invested",
        formula: "nominal × purchase price ÷ 100",
        desc: "The clean price paid for the bond itself — the cash you hand the bank, before accrued interest and fees.",
      },
      {
        name: "Nominal",
        formula: "face value held",
        desc: "The face (par) value. Coupons and the final redemption are always computed on this, never on what you paid.",
      },
      {
        name: "Premium €",
        formula: "Invested − Nominal",
        desc: "Premium (red) or discount (green) paid versus par. A premium is a capital loss at maturity, since the bond is redeemed at par (100).",
      },
      {
        name: "Accrued €",
        formula: "nominal × coupon rate × (days since last coupon ÷ days in period)",
        desc: "Interest accrued since the last coupon, reimbursed to the seller at purchase. You get it back in full inside the next coupon, so it nets out — it is not a real cost.",
      },
      {
        name: "Accrued Tax Credit €",
        formula: "Accrued × Tax %",
        desc: "The tax rebate the accrued buys: the accrued you pay lowers the taxable coupon base, so the tax rate of it comes back (Italian “storno tassazione rateo”). Shown green.",
      },
      {
        name: "Cost Base €",
        formula: "Invested + Accrued − Accrued Tax Credit",
        desc: "The net cash actually withdrawn at purchase (the Italian “controvalore di regolamento”). Every net % is measured against this.",
      },
    ],
  },
  {
    group: "Gross — coupon income on nominal",
    color: "#389e0d",
    fields: [
      {
        name: "Gross Yearly %",
        formula: "the bond’s coupon rate",
        desc: "The annual coupon rate of the bond. For step-up bonds this is the current step's rate.",
      },
      {
        name: "Gross Interest %",
        formula: "Gross Interest € ÷ Nominal",
        desc: "Total coupon income over the remaining life as a share of nominal. Cumulative, not annualized.",
      },
      {
        name: "Gross Interest €",
        formula: "sum of all future gross coupons",
        desc: "Every coupon from purchase to maturity, each at its rate. For step-up bonds each coupon uses its step's rate; for fixed bonds it's simply Nominal × rate × remaining coupons.",
      },
      {
        name: "Gross €",
        formula: "Nominal + Gross Interest €",
        desc: "Par value plus all coupon income — the gross amount before any cost.",
      },
    ],
  },
  {
    group: "Costs",
    color: "#cf1322",
    fields: [
      {
        name: "Fees €",
        formula: "trading commission",
        desc: "Broker commission paid on the purchase. It is also part of the fiscal cost, so it lowers the taxable capital gain (see Tax €).",
      },
      {
        name: "Tax %",
        formula: "coupon tax rate",
        desc: "12,5% for sovereign / whitelist bonds, 26% for corporate.",
      },
      {
        name: "Tax €",
        formula: "coupon tax + capital-gain tax",
        desc: "Gross coupon tax (Gross Interest € × Tax %, before the Accrued Tax Credit) plus tax on any capital gain. Capital gain = Redemption − Invested − Fees − the issue discount accrued while you hold the bond: as for the bank (art. 68 TUIR, cost increased by related charges), the commission counts in the purchase cost, so it saves Tax % × Fees (e.g. 12,5% × €19 = €2,38). A loss (e.g. bought above par) is taxed 0. The selling side counts too — gain = (sale price − sale fee) − (purchase price + purchase fee) — but the app assumes you hold to maturity, where the redemption at par normally carries no commission, so only the purchase fee appears. If you sell before maturity, the selling commission (not projected here) lowers the taxable gain as well. The issue-discount tax is shown separately in the OID columns.",
      },
      {
        name: "OID Debit €",
        formula: "tax on the whole issue discount",
        desc: "Bonds issued below par carry an Original Issue Discount (OID — Italian “disaggio di emissione”), taxed as interest over the bond's life. This is the tax on the entire discount, debited at maturity. Net OID tax = Debit − Credit. Red; blank for bonds issued at par.",
      },
      {
        name: "OID Credit €",
        formula: "tax on the pre-purchase share of the issue discount",
        desc: "The slice of that discount which accrued before you bought, credited back at purchase. Green; blank for bonds issued at par.",
      },
    ],
  },
  {
    group: "Net — result, measured vs Cost Base",
    color: "#1677ff",
    fields: [
      {
        name: "Net Yearly %",
        formula: "(1 + Net Interest € ÷ Cost Base) ^ (1 ÷ years) − 1",
        desc: "Annualized (CAGR) net return over the holding period, assuming coupons are not reinvested.",
      },
      {
        name: "Net Interest %",
        formula: "Net Interest € ÷ Cost Base",
        desc: "Total net return over the whole life, relative to the cash you put in.",
      },
      {
        name: "Net Interest €",
        formula: "Net € − Cost Base",
        desc: "The net profit at maturity — coupons + redemption, minus every tax (coupon, capital-gain AND the net OID = OID Debit − OID Credit) and fees. Matches the calculator’s total cash-flow balance (Saldo).",
      },
      {
        name: "Net €",
        formula: "Nominal + Gross Interest € − Tax € − net OID − Fees",
        desc: "The final value: the Cost Base grown by the net profit (= Cost Base + Net Interest €). Net OID = OID Debit − OID Credit — it sits in its own columns but is still deducted here, just like Tax €.",
      },
    ],
  },
];

export default function BondPerformance() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [includeVirtual, setIncludeVirtual] = useState(false);
  const [includeExpired, setIncludeExpired] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const { formatMoney } = usePrivacy();
  const { effectiveUserIds } = useUserFilter();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const response = await axiosService.get(API_ENDPOINTS.list, {
        params: {
          user_ids: effectiveUserIds.join(","),
          include_virtual: includeVirtual,
          include_expired: includeExpired,
        },
      });
      setData(response.data);
    } catch (error) {
      console.error("Failed to fetch bond performance:", error);
    } finally {
      setLoading(false);
    }
  }, [effectiveUserIds, includeVirtual, includeExpired]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // ---- summary row ----

  const summaryData = useMemo(() => {
    if (data.length === 0) return {};

    const totals = data.reduce(
      (acc, r) => ({
        amount: acc.amount + (r.amount || 0),
        cash_paid_clean: acc.cash_paid_clean + (r.cash_paid_clean || 0),
        nominal_amount: acc.nominal_amount + (r.nominal_amount || 0),
        accrued_interest_paid:
          acc.accrued_interest_paid + (r.accrued_interest_paid || 0),
        accrued_tax_credit:
          acc.accrued_tax_credit + (r.accrued_tax_credit || 0),
        commission: acc.commission + (r.commission || 0),
        gross_interest_euro:
          acc.gross_interest_euro + (r.gross_interest_euro || 0),
        gross_value: acc.gross_value + (r.gross_value || 0),
        market_value_delta:
          acc.market_value_delta + (r.market_value_delta || 0),
        tax_interest_gross:
          acc.tax_interest_gross + (r.tax_interest_gross || 0),
        disaggio_credit: acc.disaggio_credit + (r.disaggio_credit || 0),
        disaggio_debit: acc.disaggio_debit + (r.disaggio_debit || 0),
        net_cost_base: acc.net_cost_base + (r.net_cost_base || 0),
        interest_value_net:
          acc.interest_value_net + (r.interest_value_net || 0),
        total_value_net: acc.total_value_net + (r.total_value_net || 0),
      }),
      {
        amount: 0,
        cash_paid_clean: 0,
        nominal_amount: 0,
        accrued_interest_paid: 0,
        accrued_tax_credit: 0,
        commission: 0,
        gross_interest_euro: 0,
        gross_value: 0,
        market_value_delta: 0,
        tax_interest_gross: 0,
        disaggio_credit: 0,
        disaggio_debit: 0,
        net_cost_base: 0,
        interest_value_net: 0,
        total_value_net: 0,
      },
    );

    const avgPctGross =
      totals.nominal_amount > 0
        ? (totals.gross_interest_euro / totals.nominal_amount) * 100
        : 0;
    const avgPctNet =
      totals.net_cost_base > 0
        ? (totals.interest_value_net / totals.net_cost_base) * 100
        : 0;

    const colorize = (v) =>
      v > 0 ? "success" : v < 0 ? "danger" : undefined;

    return {
      amount: formatEuro(formatMoney, totals.amount),
      cash_paid_clean: formatEuro(formatMoney, totals.cash_paid_clean),
      nominal_amount: formatEuro(formatMoney, totals.nominal_amount),
      gross_interest_euro: (
        <Text type={colorize(totals.gross_interest_euro)}>
          {formatEuro(formatMoney, totals.gross_interest_euro)}
        </Text>
      ),
      gross_value: formatEuro(formatMoney, totals.gross_value),
      market_value_delta: (
        <Text
          type={
            totals.market_value_delta > 0
              ? "danger"
              : totals.market_value_delta < 0
                ? "success"
                : undefined
          }
        >
          {formatEuro(formatMoney, totals.market_value_delta)}
        </Text>
      ),
      accrued_tax_credit: (
        <Text type="success">
          {formatEuro(formatMoney, totals.accrued_tax_credit)}
        </Text>
      ),
      accrued_interest_paid: (
        <Text type="danger">
          {formatEuro(formatMoney, totals.accrued_interest_paid)}
        </Text>
      ),
      commission: formatEuro(formatMoney, totals.commission),
      tax_interest_gross: formatEuro(formatMoney, totals.tax_interest_gross),
      disaggio_credit: totals.disaggio_credit ? (
        <Text type="success">
          {formatEuro(formatMoney, totals.disaggio_credit)}
        </Text>
      ) : (
        ""
      ),
      disaggio_debit: totals.disaggio_debit ? (
        <Text type="danger">
          {formatEuro(formatMoney, -totals.disaggio_debit)}
        </Text>
      ) : (
        ""
      ),
      net_cost_base: formatEuro(formatMoney, totals.net_cost_base),
      interest_value_net: (
        <Text type={colorize(totals.interest_value_net)}>
          {formatEuro(formatMoney, totals.interest_value_net)}
        </Text>
      ),
      total_value_net: formatEuro(formatMoney, totals.total_value_net),
      gross_interest_pct: (
        <Text type={colorize(avgPctGross)}>
          {formatNumber(avgPctGross, 2)} %
        </Text>
      ),
      interest_percentage_net: (
        <Text type={colorize(avgPctNet)}>
          {formatNumber(avgPctNet, 2)} %
        </Text>
      ),
    };
  }, [data, formatMoney]);

  const summaryRows = useMemo(
    () => [
      {
        label: "Total",
        columns: [
          "cash_paid_clean",
          "nominal_amount",
          "market_value_delta",
          "accrued_tax_credit",
          "accrued_interest_paid",
          "net_cost_base",
          "gross_interest_pct",
          "gross_interest_euro",
          "gross_value",
          "commission",
          "tax_interest_gross",
          "disaggio_debit",
          "disaggio_credit",
          "interest_percentage_net",
          "interest_value_net",
          "total_value_net",
        ],
        data: summaryData,
        style: {
          backgroundColor: "#fafafa",
          fontWeight: "bold",
          borderTop: "2px solid #d9d9d9",
        },
      },
    ],
    [summaryData],
  );

  // ---- columns ----

  const columns = [
    {
      title: "Bond",
      dataIndex: "bond_name",
      key: "bond_name",
      width: "20em",
      align: "left",
      sorter: createStringSorter("bond_name"),
      showSorterTooltip: false,
      fixed: true,
    },
    {
      title: "Platform",
      dataIndex: "platform_name",
      key: "platform_name",
      width: "10em",
      align: "left",
      sorter: createStringSorter("platform_name"),
      showSorterTooltip: false,
    },
    {
      title: "Purchase",
      dataIndex: "purchase_date",
      key: "purchase_date",
      width: "8em",
      align: "center",
      sorter: createDateSorter("purchase_date"),
      showSorterTooltip: false,
      render: (v) => (v ? dayjs(v).format("DD.MM.YYYY") : ""),
    },
    {
      title: "Maturity",
      dataIndex: "maturity_date",
      key: "maturity_date",
      width: "8em",
      align: "center",
      sorter: createDateSorter("maturity_date"),
      showSorterTooltip: false,
      render: (v) => (v ? dayjs(v).format("DD.MM.YYYY") : ""),
    },
    {
      title: "Duration",
      dataIndex: "duration_months",
      key: "duration_months",
      width: "6em",
      align: "center",
      sorter: createNumberSorter("duration_months"),
      showSorterTooltip: false,
      render: (v) => {
        if (!v) return "";
        const years = Math.floor(v / 12);
        const months = v % 12;
        if (years > 0 && months > 0) return `${years}y ${months}m`;
        if (years > 0) return `${years}y`;
        return `${months}m`;
      },
    },
    {
      title: "Progress",
      dataIndex: "progress_percentage",
      key: "progress_percentage",
      width: "12em",
      align: "center",
      sorter: createNumberSorter("progress_percentage"),
      showSorterTooltip: false,
      render: (v, r) => (
        <Tooltip title={r.duration_display}>
          <Progress
            percent={v || 0}
            size="small"
            format={(pct) => `${pct.toFixed(0)}%`}
          />
        </Tooltip>
      ),
    },
    {
      title: "Invested",
      dataIndex: "cash_paid_clean",
      key: "cash_paid_clean",
      width: "9em",
      align: "right",
      sorter: createNumberSorter("cash_paid_clean"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#ececec" } }),
      render: (v) => formatEuro(formatMoney, v),
    },
    {
      title: (
        <div>
          Premium
          <br />€
        </div>
      ),
      dataIndex: "market_value_delta",
      key: "market_value_delta",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("market_value_delta"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#ececec" } }),
      render: (v) =>
        v != null ? (
          <Text type={v > 0 ? "danger" : v < 0 ? "success" : undefined}>
            {formatEuro(formatMoney, v)}
          </Text>
        ) : (
          ""
        ),
    },
    {
      title: "Nominal",
      dataIndex: "nominal_amount",
      key: "nominal_amount",
      width: "9em",
      align: "right",
      sorter: createNumberSorter("nominal_amount"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#ececec" } }),
      render: (v) => formatEuro(formatMoney, v),
    },
    // {
    //   title: "Coupon %",
    //   dataIndex: "yearly_interest_percentage",
    //   key: "yearly_interest_percentage",
    //   width: "7em",
    //   align: "right",
    //   sorter: createNumberSorter("yearly_interest_percentage"),
    //   showSorterTooltip: false,
    //   render: (v, r) =>
    //     v != null
    //       ? `${formatNumber(v, 2)} % · ${FREQ_LABELS[r.coupon_frequency] || ""}`
    //       : "",
    // },    
    {
      title: (
        <div>
          Accrued
          <br />€
        </div>
      ),
      dataIndex: "accrued_interest_paid",
      key: "accrued_interest_paid",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("accrued_interest_paid"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#ececec" } }),
      render: (v) =>
        v != null ? (
          <Text type="danger">{formatEuro(formatMoney, v)}</Text>
        ) : (
          ""
        ),
    },
    {
      title: (
        <div>
          Accrued
          <br />
          Tax Credit €
        </div>
      ),
      dataIndex: "accrued_tax_credit",
      key: "accrued_tax_credit",
      width: "9em",
      align: "right",
      sorter: createNumberSorter("accrued_tax_credit"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#ececec" } }),
      render: (v) =>
        v != null ? (
          <Text type="success">{formatEuro(formatMoney, v)}</Text>
        ) : (
          ""
        ),
    },
    {
      title: (
        <div>
          Cost Base
          <br />
          €
        </div>
      ),
      dataIndex: "net_cost_base",
      key: "net_cost_base",
      width: "9em",
      align: "right",
      sorter: createNumberSorter("net_cost_base"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#ececec" } }),
      render: (v) => formatEuro(formatMoney, v),
    },
    {
      title: (
        <div>
          Gross
          <br />
          Yearly %
        </div>
      ),
      dataIndex: "yearly_interest_percentage",
      key: "yearly_interest_percentage",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("yearly_interest_percentage"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d9f0d0" } }),
      render: (v) =>
        v != null ? (
          <Text type={v > 0 ? "success" : v < 0 ? "danger" : undefined}>
            {formatNumber(v, 2)} %
          </Text>
        ) : (
          ""
        ),
    },
    {
      title: (
        <div>
          Gross
          <br />
          Interest %
        </div>
      ),
      dataIndex: "gross_interest_pct",
      key: "gross_interest_pct",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("gross_interest_pct"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d9f0d0" } }),
      render: (v) =>
        v != null ? (
          <Text type={v > 0 ? "success" : v < 0 ? "danger" : undefined}>
            {formatNumber(v, 2)} %
          </Text>
        ) : (
          ""
        ),
    },
    {
      title: (
        <div>
          Gross
          <br />
          Interest €
        </div>
      ),
      dataIndex: "gross_interest_euro",
      key: "gross_interest_euro",
      width: "9em",
      align: "right",
      sorter: createNumberSorter("gross_interest_euro"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d9f0d0" } }),
      render: (v) =>
        v != null ? (
          <Text type={v > 0 ? "success" : v < 0 ? "danger" : undefined}>
            {formatEuro(formatMoney, v)}
          </Text>
        ) : (
          ""
        ),
    },
    {
      title: (
        <div>
          Gross
          <br />
          €
        </div>
      ),
      dataIndex: "gross_value",
      key: "gross_value",
      width: "9em",
      align: "right",
      sorter: createNumberSorter("gross_value"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d9f0d0" } }),
      render: (v) => formatEuro(formatMoney, v),
    },   
    {
      title: (
        <div>
          Fees
          <br />€
        </div>
      ),
      dataIndex: "commission",
      key: "commission",
      width: "7em",
      align: "right",
      sorter: createNumberSorter("commission"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#f0d0d0" } }),
      render: (v) => formatEuro(formatMoney, v),
    },
    {
      title: (
        <div>
          Tax
          <br />%
        </div>
      ),
      dataIndex: "tax_percentage",
      key: "tax_percentage",
      width: "5em",
      align: "right",
      sorter: createNumberSorter("tax_percentage"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#f0d0d0" } }),
      render: (v) => (v != null ? formatNumber(v, 2) + " %" : ""),
    },
    {
      title: (
        <div>
          Tax
          <br />€
        </div>
      ),
      dataIndex: "tax_interest_gross",
      key: "tax_interest_gross",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("tax_interest_gross"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#f0d0d0" } }),
      render: (v) => formatEuro(formatMoney, v),
    },
    {
      title: (
        <div>
          OID
          <br />
          Debit €
        </div>
      ),
      dataIndex: "disaggio_debit",
      key: "disaggio_debit",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("disaggio_debit"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#ececec" } }),
      // Tax on the whole issue discount, debited at maturity ("addebito").
      render: (v) =>
        v ? <Text type="danger">{formatEuro(formatMoney, -v)}</Text> : "",
    },
    {
      title: (
        <div>
          OID
          <br />
          Credit €
        </div>
      ),
      dataIndex: "disaggio_credit",
      key: "disaggio_credit",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("disaggio_credit"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#ececec" } }),
      // Pre-purchase slice of the issue discount, credited back (Italian
      // "credito disaggio"). Only non-zero for bonds issued below par.
      render: (v) =>
        v ? <Text type="success">{formatEuro(formatMoney, v)}</Text> : "",
    },
    {
      title: (
        <div>
          Net
          <br />
          Yearly %
        </div>
      ),
      dataIndex: "yearly_return_net",
      key: "yearly_return_net",
      width: "8em",
      align: "right",
      fixed: "right",
      sorter: createNumberSorter("yearly_return_net"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d0e0f0" } }),
      render: (v) =>
        v != null ? (
          <Text type={v > 0 ? "success" : v < 0 ? "danger" : undefined}>
            {formatNumber(v, 2)} %
          </Text>
        ) : (
          ""
        ),
    },
    {
      title: (
        <div>
          Net
          <br />
          Interest %
        </div>
      ),
      dataIndex: "interest_percentage_net",
      key: "interest_percentage_net",
      width: "8em",
      align: "right",
      fixed: "right",
      sorter: createNumberSorter("interest_percentage_net"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d0e0f0" } }),
      render: (v) =>
        v != null ? (
          <Text type={v > 0 ? "success" : v < 0 ? "danger" : undefined}>
            {formatNumber(v, 2)} %
          </Text>
        ) : (
          ""
        ),
    },
    {
      title: (
        <div>
          Net
          <br />
          Interest €
        </div>
      ),
      dataIndex: "interest_value_net",
      key: "interest_value_net",
      width: "9em",
      align: "right",
      fixed: "right",
      sorter: createNumberSorter("interest_value_net"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d0e0f0" } }),
      render: (v) =>
        v != null ? (
          <Text type={v > 0 ? "success" : v < 0 ? "danger" : undefined}>
            {formatEuro(formatMoney, v)}
          </Text>
        ) : (
          ""
        ),
    },
    {
      title: (
        <div>
          Net
          <br />€
        </div>
      ),
      dataIndex: "total_value_net",
      key: "total_value_net",
      width: "9em",
      align: "right",
      fixed: "right",
      sorter: createNumberSorter("total_value_net"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d0e0f0" } }),
      render: (v) => formatEuro(formatMoney, v),
    },
  ];

  return (
    <div>
      <h1>
        <PercentIcon
          sx={{ fontSize: 28, verticalAlign: "middle", mr: 1, mb: "2px" }}
        />{" "}
        Bond Performance
      </h1>
      <div
        style={{
          marginBottom: 12,
          display: "flex",
          alignItems: "center",
          gap: 8,
        }}
      >
        <Switch
          checked={includeVirtual}
          onChange={setIncludeVirtual}
          size="small"
        />
        <span style={{ fontSize: 13, color: "#888" }}>Include Virtuals</span>
        <Switch
          checked={includeExpired}
          onChange={setIncludeExpired}
          size="small"
          style={{ marginLeft: 12 }}
        />
        <span style={{ fontSize: 13, color: "#888" }}>Show Expired</span>
        <Tooltip title="How these numbers are calculated">
          <InfoOutlinedIcon
            onClick={() => setInfoOpen(true)}
            sx={{
              fontSize: 18,
              color: "#888",
              cursor: "pointer",
              ml: 0.5,
            }}
          />
        </Tooltip>
      </div>
      <Modal
        title="How these numbers are calculated"
        open={infoOpen}
        onCancel={() => setInfoOpen(false)}
        footer={null}
        width={780}
      >
        <Paragraph type="secondary" style={{ marginTop: 0 }}>
          All figures are buy-and-hold projections to maturity (matured
          purchases are hidden unless Show Expired is on).
        </Paragraph>
        <Paragraph>
          <Text strong>Read it left to right:</Text> the grey purchase columns
          build up to the <Text strong>Cost Base</Text> (the cash the bank
          withdrew), then the green columns show gross coupon income, then the
          costs, then the net result — which is always measured back against the
          Cost Base. The accrued and its credit live <Text italic>inside</Text>{" "}
          the Cost Base, so don't add them again to reach Net €.
        </Paragraph>
        {FIELD_DOCS.map((g) => (
          <div key={g.group} style={{ marginBottom: 4 }}>
            <Title level={5} style={{ marginBottom: 8, color: g.color }}>
              {g.group}
            </Title>
            {g.fields.map((f) => (
              <div key={f.name} style={{ marginBottom: 12 }}>
                <Text strong>{f.name}</Text>
                <Text type="secondary"> = {f.formula}</Text>
                <div style={{ fontSize: 13 }}>{f.desc}</div>
              </div>
            ))}
          </div>
        ))}

        <div
          style={{
            marginTop: 8,
            padding: "10px 14px",
            background: "#fafafa",
            borderLeft: "3px solid #d9d9d9",
            borderRadius: 4,
            fontSize: 13,
          }}
        >
          <Title level={5} style={{ marginTop: 0, marginBottom: 8 }}>
            Note — Original Issue Discount (OID / “disaggio”) &amp; Fineco
          </Title>
          <Paragraph style={{ fontSize: 13 }}>
            A bond issued <Text strong>below par</Text> (e.g. the French zero
            25/05/2032, issued at 96,98 → redeemed at 100) carries an{" "}
            <Text strong>Original Issue Discount (OID)</Text> — in Italian the{" "}
            <Text italic>disaggio di emissione</Text>. Italy taxes it as{" "}
            <Text strong>interest</Text> (12,5%), accruing linearly over the
            bond's whole life; only the part accruing during your holding is
            yours. That's the <Text strong>OID Credit</Text> (the pre-purchase
            slice, credited back) and <Text strong>OID Debit</Text> (tax on the
            whole discount) columns — net of the two is your OID tax.
            Capital-gain tax (the rest of the gain, net of the commission,
            which counts in the fiscal cost) sits in Tax €.{" "}
            <Text strong>
              The net OID is a real cost — it's deducted in the Net columns just
              like Tax € and Fees, only shown on its own line, not folded into
              Tax €.
            </Text>{" "}
            On sovereign bonds OID and capital gain are both taxed at 12,5%, so
            the total tax is 12,5% of (redemption − price paid − commission)
            however it's split: a wrong issue price only moves money between the
            OID columns and Tax €, the Net columns don't change.
          </Paragraph>
          <Paragraph style={{ fontSize: 13 }}>
            <Text strong>Fineco's buy confirmation</Text> shows the same split.{" "}
            <Text italic>Disaggio di emissione</Text> is the OID accrued from
            issue to the settlement date (<Text italic>Valuta regolamento</Text>
            ), i.e. before you owned the bond;{" "}
            <Text italic>Ritenuta disaggio</Text> is 12,5% of it, credited back
            and subtracted from the <Text italic>Totale</Text> — that's our{" "}
            <Text strong>OID Credit</Text>. Its size depends on the issue price:
            cents on the 25/11/2031 zero (issued at 99,97, almost at par),
            ~€19 per 10.000 on the 25/05/2032 one (issued at 96,98). At{" "}
            <Text strong>maturity</Text> Fineco withholds, out of the par
            redemption, the tax on the <Text strong>whole</Text> OID (our OID
            Debit) plus the capital-gain tax. Our columns already include the
            credit — <Text strong>don't re-enter it</Text> (neither as accrued
            nor anywhere else, or you'd count it twice).
          </Paragraph>
          <Paragraph style={{ fontSize: 13 }}>
            <Text strong>Cost Base ≠ Fineco's Totale.</Text> Fineco nets the
            commission and the OID credit into what you pay today; here they
            stay in Net Interest € instead, so Cost Base is just the clean price
            (+ accrued, net of its credit). The net profit at maturity is the
            same either way. To match Fineco's OID Credit as closely as possible,
            enter the <Text italic>Valuta regolamento</Text> as the purchase
            date (Fineco accrues the OID up to settlement, not execution); a
            residual cent or two is normal, as Fineco uses its own issue data.
          </Paragraph>
          <Paragraph style={{ fontSize: 13, marginBottom: 0 }}>
            <Text strong>Entering a Fineco purchase:</Text> Invested is the
            bond's <Text strong>clean price</Text> (={" "}
            <Text italic>Quantità × Prezzo ÷ 100</Text>), never Fineco's{" "}
            <Text italic>Totale</Text>. To recover it from the Totale:{" "}
            <Text code>
              Invested = Totale − Rateo lordo − Commissioni + Ritenuta rateo +
              Ritenuta disaggio
            </Text>
            . For a zero-coupon bond the two rateo terms are 0, so it collapses
            to <Text code>Totale − Commissioni + Ritenuta disaggio</Text>. Then
            put the <Text strong>gross</Text> Rateo lordo in the Accrued field
            (not the net — the app works out the storno credit itself) and the
            Commissioni in the fee field. The disaggio comes from the bond's
            issue price, so there's nothing OID-related to enter per purchase.
          </Paragraph>
        </div>
      </Modal>
      <EditableTable
        columns={columns}
        apiEndpoints={API_ENDPOINTS}
        scroll={{ x: "max-content" }}
        initialData={data}
        onDataChange={setData}
        loading={loading}
        showActions={false}
        permissions={{
          canAdd: false,
          canEdit: false,
          canDelete: false,
        }}
        pagination={false}
        showSearchBar={false}
        summaryRows={summaryRows}
        summaryLabelColumnIndex={0}
      />
    </div>
  );
}
