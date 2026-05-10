import React, { useState, useMemo, useCallback, useEffect } from "react";
import { EditableTable } from "../../components/tables";
import axiosService from "../../helpers/axios";
import {
  createStringSorter,
  createNumberSorter,
  createDateSorter,
} from "../../utils";
import dayjs from "dayjs";
import { Progress, Tooltip, Typography, Switch } from "antd";
import { usePrivacy } from "../../hooks/privacyContext";
import { useUserFilter } from "../../hooks/userFilterContext";
import PercentIcon from "@mui/icons-material/Percent";

const { Text } = Typography;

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

export default function BondPerformance() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [includeVirtual, setIncludeVirtual] = useState(false);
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
        accrued_interest_paid:
          acc.accrued_interest_paid + (r.accrued_interest_paid || 0),
        commission: acc.commission + (r.commission || 0),
        interest_value_gross:
          acc.interest_value_gross + (r.interest_value_gross || 0),
        total_value_gross:
          acc.total_value_gross + (r.total_value_gross || 0),
        tax_value: acc.tax_value + (r.tax_value || 0),
        interest_value_net:
          acc.interest_value_net + (r.interest_value_net || 0),
        total_value_net: acc.total_value_net + (r.total_value_net || 0),
      }),
      {
        amount: 0,
        cash_paid_clean: 0,
        accrued_interest_paid: 0,
        commission: 0,
        interest_value_gross: 0,
        total_value_gross: 0,
        tax_value: 0,
        interest_value_net: 0,
        total_value_net: 0,
      },
    );

    const avgPctGross =
      totals.amount > 0
        ? (totals.interest_value_gross / totals.amount) * 100
        : 0;
    const avgPctNet =
      totals.amount > 0 ? (totals.interest_value_net / totals.amount) * 100 : 0;

    const colorize = (v) =>
      v > 0 ? "success" : v < 0 ? "danger" : undefined;

    return {
      amount: formatEuro(formatMoney, totals.amount),
      cash_paid_clean: formatEuro(formatMoney, totals.cash_paid_clean),
      interest_value_gross: (
        <Text type={colorize(totals.interest_value_gross)}>
          {formatEuro(formatMoney, totals.interest_value_gross)}
        </Text>
      ),
      total_value_gross: formatEuro(formatMoney, totals.total_value_gross),
      accrued_interest_paid: formatEuro(formatMoney, totals.accrued_interest_paid),
      commission: formatEuro(formatMoney, totals.commission),
      tax_value: formatEuro(formatMoney, totals.tax_value),
      interest_value_net: (
        <Text type={colorize(totals.interest_value_net)}>
          {formatEuro(formatMoney, totals.interest_value_net)}
        </Text>
      ),
      total_value_net: formatEuro(formatMoney, totals.total_value_net),
      interest_percentage_gross: (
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
          "interest_percentage_gross",
          "interest_value_gross",
          "total_value_gross",
          "accrued_interest_paid",
          "commission",
          "tax_value",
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
      width: "16em",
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
          Gross
          <br />
          Yearly %
        </div>
      ),
      dataIndex: "yearly_return_gross",
      key: "yearly_return_gross",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("yearly_return_gross"),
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
      dataIndex: "interest_percentage_gross",
      key: "interest_percentage_gross",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("interest_percentage_gross"),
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
      dataIndex: "interest_value_gross",
      key: "interest_value_gross",
      width: "9em",
      align: "right",
      sorter: createNumberSorter("interest_value_gross"),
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
      dataIndex: "total_value_gross",
      key: "total_value_gross",
      width: "9em",
      align: "right",
      sorter: createNumberSorter("total_value_gross"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d9f0d0" } }),
      render: (v) => formatEuro(formatMoney, v),
    },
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
      onHeaderCell: () => ({ style: { backgroundColor: "#f0d0d0" } }),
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
      dataIndex: "tax_value",
      key: "tax_value",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("tax_value"),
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
      </div>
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
