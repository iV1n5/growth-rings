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
  list: "nala/api/savings-performance/",
  create: "nala/api/savings-performance/",
  update: "nala/api/savings-performance/",
  delete: "nala/api/savings-performance/",
};

const formatNumber = (value, decimals = 2) => {
  if (!value && value !== 0) return "";
  return Number(value).toLocaleString('it-IT', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
};

export default function SavingsPerformance() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [includeVirtual, setIncludeVirtual] = useState(false);
  const [includeExpired, setIncludeExpired] = useState(false);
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
      console.error("Failed to fetch data:", error);
    } finally {
      setLoading(false);
    }
  }, [effectiveUserIds, includeVirtual, includeExpired]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Calculate summary data
  const summaryData = useMemo(() => {
    if (data.length === 0) return {};

    const totals = data.reduce(
      (acc, record) => ({
        amount: acc.amount + (record.amount || 0),
        interest_value_gross:
          acc.interest_value_gross + (record.interest_value_gross || 0),
        total_value_gross:
          acc.total_value_gross + (record.total_value_gross || 0),
        tax_value: acc.tax_value + (record.tax_value || 0),
        interest_value_net:
          acc.interest_value_net + (record.interest_value_net || 0),
        total_value_net:
          acc.total_value_net + (record.total_value_net || 0),
      }),
      {
        amount: 0,
        interest_value_gross: 0,
        total_value_gross: 0,
        tax_value: 0,
        interest_value_net: 0,
        total_value_net: 0,
      },
    );

    const avgInterestPercentageGross = totals.amount > 0
      ? (totals.interest_value_gross / totals.amount * 100)
      : 0;

    const avgInterestPercentageNet = totals.amount > 0
      ? (totals.interest_value_net / totals.amount * 100)
      : 0;

    return {
      amount: formatMoney(totals.amount, 2),
      interest_value_gross: <Text type={totals.interest_value_gross > 0 ? "success" : totals.interest_value_gross < 0 ? "danger" : undefined}>{formatMoney(totals.interest_value_gross, 2)}</Text>,
      total_value_gross: formatMoney(totals.total_value_gross, 2),
      tax_value: formatMoney(totals.tax_value, 2),
      interest_value_net: <Text type={totals.interest_value_net > 0 ? "success" : totals.interest_value_net < 0 ? "danger" : undefined}>{formatMoney(totals.interest_value_net, 2)}</Text>,
      total_value_net: formatMoney(totals.total_value_net, 2),
      interest_percentage_gross: <Text type={avgInterestPercentageGross > 0 ? "success" : avgInterestPercentageGross < 0 ? "danger" : undefined}>{formatNumber(avgInterestPercentageGross, 2)} %</Text>,
      interest_percentage_net: <Text type={avgInterestPercentageNet > 0 ? "success" : avgInterestPercentageNet < 0 ? "danger" : undefined}>{formatNumber(avgInterestPercentageNet, 2)} %</Text>,
    };
  }, [data, formatMoney]);

  const summaryRows = useMemo(
    () => [
      {
        label: "Total",
        columns: [
          "amount",
          "interest_percentage_gross",
          "interest_value_gross",
          "total_value_gross",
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

  const columns = [
    {
      title: "Name",
      dataIndex: "savings_account_name",
      key: "savings_account_name",
      width: "10em",
      align: "left",
      sorter: createStringSorter("savings_account_name"),
      showSorterTooltip: false,
      fixed: true,
    },
    {
      title: "Platform",
      dataIndex: "platform_name",
      key: "platform_name",
      width: "8em",
      align: "left",
      sorter: createStringSorter("platform_name"),
      showSorterTooltip: false,
    },
    {
      title: "Start Date",
      dataIndex: "start_date",
      key: "start_date",
      width: "8em",
      align: "center",
      sorter: createDateSorter("start_date"),
      showSorterTooltip: false,
      render: (value) => (value ? dayjs(value).format("DD.MM.YYYY") : ""),
    },
    {
      title: "End Date",
      dataIndex: "end_date",
      key: "end_date",
      width: "8em",
      align: "center",
      sorter: createDateSorter("end_date"),
      showSorterTooltip: false,
      render: (value) => (value ? dayjs(value).format("DD.MM.YYYY") : ""),
    },
    {
      title: "Duration",
      dataIndex: "duration_months",
      key: "duration_months",
      width: "6em",
      align: "center",
      sorter: createNumberSorter("duration_months"),
      showSorterTooltip: false,
      render: (value) => {
        if (!value) return "";
        const years = Math.floor(value / 12);
        const months = value % 12;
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
      render: (value, record) => (
        <Tooltip title={record.duration_display}>
          <Progress
            percent={value || 0}
            size="small"
            format={(pct) => `${pct.toFixed(0)}%`}
          />
        </Tooltip>
      ),
    },
    {
      title: "Amount",
      dataIndex: "amount",
      key: "amount",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("amount"),
      showSorterTooltip: false,
      render: (value) => (value ? formatMoney(value, 2) : ""),
    },
    {
      title: "Yearly %",
      dataIndex: "yearly_interest_percentage",
      key: "yearly_interest_percentage",
      width: "7em",
      align: "right",
      sorter: createNumberSorter("yearly_interest_percentage"),
      showSorterTooltip: false,
      render: (value) => (value ? formatNumber(value, 2) + " %" : ""),
    },
    {
      title: <div>Gross<br />Interest %</div>,
      dataIndex: "interest_percentage_gross",
      key: "interest_percentage_gross",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("interest_percentage_gross"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d9f0d0" } }),
      render: (value) => value ? <Text type={value > 0 ? "success" : value < 0 ? "danger" : undefined}>{formatNumber(value, 2)} %</Text> : "",
    },
    {
      title: <div>Gross<br />Yearly %</div>,
      dataIndex: "yearly_return_gross",
      key: "yearly_return_gross",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("yearly_return_gross"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d9f0d0" } }),
      render: (value) => value ? <Text type={value > 0 ? "success" : value < 0 ? "danger" : undefined}>{formatNumber(value, 2)} %</Text> : "",
    },
    {
      title: <div>Gross<br />Interest €</div>,
      dataIndex: "interest_value_gross",
      key: "interest_value_gross",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("interest_value_gross"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d9f0d0" } }),
      render: (value) => value ? <Text type={value > 0 ? "success" : value < 0 ? "danger" : undefined}>{formatMoney(value, 2)}</Text> : "",
    },
    {
      title: <div>Gross<br />€</div>,
      dataIndex: "total_value_gross",
      key: "total_value_gross",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("total_value_gross"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d9f0d0" } }),
      render: (value) => (value ? formatMoney(value, 2) : ""),
    },
    {
      title: <div>Tax<br />%</div>,
      dataIndex: "tax_percentage",
      key: "tax_percentage",
      width: "5em",
      align: "right",
      sorter: createNumberSorter("tax_percentage"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#f0d0d0" } }),
      render: (value) => (value ? formatNumber(value, 2) + " %" : ""),
    },
    {
      title: <div>Tax<br />€</div>,
      dataIndex: "tax_value",
      key: "tax_value",
      width: "7em",
      align: "right",
      sorter: createNumberSorter("tax_value"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#f0d0d0" } }),
      render: (value) => (value ? formatMoney(value, 2) : ""),
    },
    {
      title: <div>Net<br />Interest %</div>,
      dataIndex: "interest_percentage_net",
      key: "interest_percentage_net",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("interest_percentage_net"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d0e0f0" } }),
      render: (value) => value ? <Text type={value > 0 ? "success" : value < 0 ? "danger" : undefined}>{formatNumber(value, 2)} %</Text> : "",
    },
    {
      title: <div>Net<br />Yearly %</div>,
      dataIndex: "yearly_return_net",
      key: "yearly_return_net",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("yearly_return_net"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d0e0f0" } }),
      render: (value) => value ? <Text type={value > 0 ? "success" : value < 0 ? "danger" : undefined}>{formatNumber(value, 2)} %</Text> : "",
    },
    {
      title: <div>Net<br />Interest €</div>,
      dataIndex: "interest_value_net",
      key: "interest_value_net",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("interest_value_net"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d0e0f0" } }),
      render: (value) => value ? <Text type={value > 0 ? "success" : value < 0 ? "danger" : undefined}>{formatMoney(value, 2)}</Text> : "",
    },
    {
      title: <div>Net<br />€</div>,
      dataIndex: "total_value_net",
      key: "total_value_net",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("total_value_net"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d0e0f0" } }),
      render: (value) => (value ? formatMoney(value, 2) : ""),
    },
  ];

  return (
    <div>
      <h1><PercentIcon sx={{ fontSize: 28, verticalAlign: "middle", mr: 1, mb: "2px" }} /> Savings Performance</h1>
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
