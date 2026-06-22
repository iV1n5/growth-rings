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
        desc: "Broker commission paid on the purchase.",
      },
      {
        name: "Tax %",
        formula: "coupon tax rate",
        desc: "12,5% for sovereign / whitelist bonds, 26% for corporate.",
      },
      {
        name: "Tax €",
        formula: "Gross Interest € × Tax %",
        desc: "Gross tax on all coupons. The tax you actually pay is this minus the Accrued Tax Credit.",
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
        desc: "The net profit at maturity. Equivalently: coupons − tax + credit − premium − fees (the accrued nets out). Matches the calculator’s total cash-flow balance (Saldo).",
      },
      {
        name: "Net €",
        formula: "Nominal + Gross Interest € − Tax € − Fees",
        desc: "The final value: the Cost Base grown by the net profit (= Cost Base + Net Interest €).",
      },
    ],
  },
];

export default function BondPerformance() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [includeVirtual, setIncludeVirtual] = useState(false);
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
        },
      });
      setData(response.data);
    } catch (error) {
      console.error("Failed to fetch bond performance:", error);
    } finally {
      setLoading(false);
    }
  }, [effectiveUserIds, includeVirtual]);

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
          purchases are hidden).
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
