import React, { useState, useMemo, useCallback, useEffect } from "react";
import { EditableTable } from "../../components/tables";
import ToolTipIcon from "../../components/layout/ToolTipIcon";

import axiosService from "../../helpers/axios";
import {
  createStringSorter,
  createNumberSorter,
  createDateSorter,
} from "../../utils";
import dayjs from "dayjs";
import { Switch, Tag, Tooltip, Typography } from "antd";
import { SparkLineChart } from "@mui/x-charts";
import { usePrivacy } from "../../hooks/privacyContext";
import { useUserFilter } from "../../hooks/userFilterContext";
import PercentIcon from "@mui/icons-material/Percent";

const { Text } = Typography;

const TAG_COLORS = {
  STOCK: "red",
  ETF: "green",
  ETC: "gold",
  CRYPTO: "geekblue",
  SAVINGS: "purple",
};

const STOCK_COLORS = [
  "#52c41a", "#1677ff", "#faad14", "#722ed1", "#eb2f96",
  "#13c2c2", "#fa541c", "#2f54eb", "#a0d911", "#fa8c16",
];

const API_ENDPOINTS = {
  list: "nala/api/performance/",
  create: "nala/api/performance/",
  update: "nala/api/performance/",
  delete: "nala/api/performance/",
};

const formatNumber = (value, decimals = 2) => {
  if (!value && value !== 0) return "";
  return Number(value).toLocaleString('it-IT', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
};

export default function Performance() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [byPlatform, setByPlatform] = useState(false);
  const [includeVirtual, setIncludeVirtual] = useState(false);
  const { formatMoney } = usePrivacy();
  const { effectiveUserIds } = useUserFilter();

  const fetchData = useCallback(async () => {
    setLoading(true);

    try {
      const response = await axiosService.get(API_ENDPOINTS.list, {
        params: { by_platform: byPlatform, include_virtual: includeVirtual, user_ids: effectiveUserIds.join(",") },
      });
      setData(response.data);
    } catch (error) {
      console.error("Failed to fetch data:", error);
    } finally {
      setLoading(false);
    }
  }, [byPlatform, includeVirtual, effectiveUserIds]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const totalCurrentValueNeat = useMemo(
    () => data.reduce((acc, record) => acc + (record.current_value_neat || 0), 0),
    [data],
  );

  const distribution = useMemo(() => {
    if (!totalCurrentValueNeat || data.length === 0) return [];
    const byStock = {};
    data.forEach((record) => {
      if (record.stock_type === "ETC") return;
      const name = record.stock_name || "Other";
      byStock[name] = (byStock[name] || 0) + (record.current_value_gross || 0);
    });
    const filteredTotal = Object.values(byStock).reduce((a, b) => a + b, 0);
    return Object.entries(byStock)
      .map(([name, value], index) => ({
        name,
        value,
        percentage: (value / filteredTotal) * 100,
        color: STOCK_COLORS[index % STOCK_COLORS.length],
      }))
      .sort((a, b) => b.value - a.value);
  }, [data, totalCurrentValueNeat]);

  // Calculate summary data
  const summaryData = useMemo(() => {
    if (data.length === 0) return {};

    const totals = data.reduce(
      (acc, record) => ({
        sum_bought: acc.sum_bought + (record.sum_bought || 0),
        sum_sold: acc.sum_sold + (record.sum_sold || 0),
        sum_fees: acc.sum_fees + (record.sum_fees || 0),
        remaining_quantity:
          acc.remaining_quantity + (record.remaining_quantity || 0),
        interest_value_gross:
          acc.interest_value_gross + (record.interest_value_gross || 0),
        current_value_gross:
          acc.current_value_gross + (record.current_value_gross || 0),
        sum_dividends:
          acc.sum_dividends + (record.sum_dividends || 0),
        total_value_gross:
          acc.total_value_gross + (record.total_value_gross || 0),
        tax_dividend:
          acc.tax_dividend + (record.tax_dividend || 0),
        net_dividends:
          acc.net_dividends + (record.net_dividends || 0),
        total_value_neat:
          acc.total_value_neat + (record.total_value_neat || 0),
        tax_value: acc.tax_value + (record.tax_value || 0),
        interest_value_neat:
          acc.interest_value_neat + (record.interest_value_neat || 0),
        current_value_neat:
          acc.current_value_neat + (record.current_value_neat || 0),
        interest_percentage_gross:
          ((acc.interest_value_gross + (record.interest_value_gross || 0)) /
            (acc.sum_bought +
              (record.sum_bought || 0) +
              acc.sum_sold +
              (record.sum_sold || 0))) *
          100, // interest percentage gross
        interest_percentage_neat:
          ((acc.interest_value_neat + (record.interest_value_neat || 0)) /
            (acc.sum_bought +
              (record.sum_bought || 0) +
              acc.sum_sold +
              (record.sum_sold || 0))) *
          100, // interest percentage neat
      }),
      {
        sum_bought: 0,
        sum_sold: 0,
        sum_fees: 0,
        remaining_quantity: 0,
        interest_value_gross: 0,
        current_value_gross: 0,
        sum_dividends: 0,
        total_value_gross: 0,
        tax_dividend: 0,
        net_dividends: 0,
        total_value_neat: 0,
        tax_value: 0,
        interest_value_neat: 0,
        current_value_neat: 0,
        interest_percentage_gross: 0,
        interest_percentage_neat: 0,
      },
    );

    return {
      sum_bought: formatMoney(totals.sum_bought, 2),
      sum_sold: formatMoney(totals.sum_sold, 2),
      sum_fees: formatMoney(totals.sum_fees, 2),
      interest_value_gross: <Text type={totals.interest_value_gross > 0 ? "success" : totals.interest_value_gross < 0 ? "danger" : undefined}>{formatMoney(totals.interest_value_gross, 2)}</Text>,
      current_value_gross: formatMoney(totals.current_value_gross, 2),
      sum_dividends: formatMoney(totals.sum_dividends, 2),
      total_percentage_gross: (() => { const v = (totals.sum_bought + totals.sum_sold) > 0 ? (totals.total_value_gross / (totals.sum_bought + totals.sum_sold)) * 100 : 0; return <Text type={v > 0 ? "success" : v < 0 ? "danger" : undefined}>{formatNumber(v, 2)} %</Text>; })(),
      total_value_gross: <Text type={totals.total_value_gross > 0 ? "success" : totals.total_value_gross < 0 ? "danger" : undefined}>{formatMoney(totals.total_value_gross, 2)}</Text>,
      tax_dividend: formatMoney(totals.tax_dividend, 2),
      net_dividends: formatMoney(totals.net_dividends, 2),
      total_percentage_neat: (() => { const v = (totals.sum_bought + totals.sum_sold) > 0 ? (totals.total_value_neat / (totals.sum_bought + totals.sum_sold)) * 100 : 0; return <Text type={v > 0 ? "success" : v < 0 ? "danger" : undefined}>{formatNumber(v, 2)} %</Text>; })(),
      total_value_neat: <Text type={totals.total_value_neat > 0 ? "success" : totals.total_value_neat < 0 ? "danger" : undefined}>{formatMoney(totals.total_value_neat, 2)}</Text>,
      tax_value: formatMoney(totals.tax_value, 2),
      interest_value_neat: <Text type={totals.interest_value_neat > 0 ? "success" : totals.interest_value_neat < 0 ? "danger" : undefined}>{formatMoney(totals.interest_value_neat, 2)}</Text>,
      current_value_neat: formatMoney(totals.current_value_neat, 2),
      interest_percentage_gross: <Text type={totals.interest_percentage_gross > 0 ? "success" : totals.interest_percentage_gross < 0 ? "danger" : undefined}>{formatNumber(totals.interest_percentage_gross, 2)} %</Text>,
      interest_percentage_neat: <Text type={totals.interest_percentage_neat > 0 ? "success" : totals.interest_percentage_neat < 0 ? "danger" : undefined}>{formatNumber(totals.interest_percentage_neat, 2)} %</Text>,
      allocation: "100,00 %",
    };
  }, [data, formatMoney]);

  const summaryRows = useMemo(
    () => [
      {
        label: "Total",
        columns: [
          "sum_bought",
          "sum_sold",
          "sum_fees",
          "interest_value_gross",
          "current_value_gross",
          "sum_dividends",
          "total_percentage_gross",
          "total_value_gross",
          "tax_dividend",
          "net_dividends",
          "total_percentage_neat",
          "total_value_neat",
          "tax_value",
          "interest_value_neat",
          "current_value_neat",
          "interest_percentage_gross",
          "interest_percentage_neat",
          "allocation",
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
      title: "Stock",
      dataIndex: "stock_name",
      key: "stock_name",
      width: "9em",
      align: "left",
      sorter: createStringSorter("stock_name"),
      showSorterTooltip: false,
      fixed: true,
    },
    {
      title: "Type",
      dataIndex: "stock_type",
      key: "stock_type",
      width: "6em",
      align: "center",
      sorter: createStringSorter("stock_type"),
      showSorterTooltip: false,
      render: (value) => {
        if (!value) return "";
        const color = TAG_COLORS[value] || "#8c8c8c";
        return <Tag color={color}>{value}</Tag>;
      },
    },
    {
      title: "Platform",
      dataIndex: "platform_name",
      key: "platform_name",
      width: "12em",
      align: "left",
      sorter: createStringSorter("platform_name"),
      showSorterTooltip: false,
    },
    {
      title: "Bought",
      dataIndex: "sum_bought",
      key: "sum_bought",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("sum_bought"),
      showSorterTooltip: false,
      render: (value) => (value ? formatMoney(value, 2) : ""),
    },
    {
      title: "Sold",
      dataIndex: "sum_sold",
      key: "sum_sold",
      width: "7em",
      align: "right",
      sorter: createNumberSorter("sum_sold"),
      showSorterTooltip: false,
      render: (value) => (value ? formatMoney(value, 2) : ""),
    },
    {
      title: "First Date",
      dataIndex: "first_date",
      key: "first_date",
      width: "7em",
      align: "center",
      sorter: createDateSorter("first_date"),
      showSorterTooltip: false,
      render: (value) => (value ? dayjs(value).format("DD.MM.YYYY") : ""),
    },
    {
      title: "Duration",
      dataIndex: "duration",
      key: "duration",
      width: "6em",
      align: "right",
      sorter: createNumberSorter("duration"),
      showSorterTooltip: false,
      render: (value) => {
        if (!value) return "";
        const match = String(value).match(/(\d+)y\s*(\d+)m\s*(\d+)d/);
        if (!match) return value;
        const [, years, months, days] = match.map(Number);
        const parts = [];
        if (years) parts.push(`${years}y`);
        if (months) parts.push(`${months}m`);
        if (days || parts.length === 0) parts.push(`${days}d`);
        return parts.join(" ");
      },
    },
    {
      title: "Quantity",
      dataIndex: "remaining_quantity",
      key: "remaining_quantity",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("remaining_quantity"),
      showSorterTooltip: false,
      render: (value) => (value ? formatNumber(value, 6) : ""),
    },
    {
      title: "Avg Unit Value",
      dataIndex: "average_unit_value",
      key: "average_unit_value",
      width: "10em",
      align: "right",
      sorter: createNumberSorter("average_unit_value"),
      showSorterTooltip: false,
      render: (value) => (value ? formatMoney(value, 3) : ""),
    },
    {
      title: "Current Unit Value",
      dataIndex: "current_unit_value",
      key: "current_unit_value",
      width: "12em",
      align: "right",
      sorter: createNumberSorter("current_unit_value"),
      showSorterTooltip: false,
      render: (value) => (value ? formatMoney(value, 3) : ""),
    },
    {
      title: "Trend",
      dataIndex: "sparkline",
      key: "sparkline",
      width: "8em",
      align: "center",
      render: (value) => {
        if (!value || value.length < 2) return "";
        const color = value[value.length - 1] >= value[0] ? "#3f8600" : "#cf1322";
        return (
    <SparkLineChart
      data={value}
      height={30}
      width={100}
      showTooltip
      showHighlight
      // Use singular "color" (string) for MUI X v8 Sparklines!
      color={color} 
      valueFormatter={(v) => `€ ${v.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
      slotProps={{
        tooltip: {
          sx: {
            // Adjust the size of the tooltip mark here
            '& .MuiChartsTooltip-mark': {
              width: '8px',       // Makes the line shorter
              height: '3px',      // Makes the line thinner
              marginTop: '2px',   // Fine-tunes vertical alignment
            },
            // Hides the legend mark in the tooltip
            '& .MuiChartsTooltip-mark': {
               display: 'none',
            },
            // Optionally hide the label cell entirely if it's empty
            '& .MuiChartsTooltip-labelCell': {
               display: 'none',
            },
            '& .MuiChartsTooltip-valueCell': {
              fontSize: '0.75rem', // You can adjust this value (e.g., '12px' or '0.8rem')
            },
          },
        },
      }}
    />
  );
      },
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
      title: <div>Gross<br />Value €</div>,
      dataIndex: "current_value_gross",
      key: "current_value_gross",
      width: "9em",
      align: "right",
      sorter: createNumberSorter("current_value_gross"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d9f0d0" } }),
      render: (value) => (value ? formatMoney(value, 2) : ""),
    },
    {
      title: <div>Gross<br />Dividend €</div>,
      dataIndex: "sum_dividends",
      key: "sum_dividends",
      width: "9em",
      align: "right",
      sorter: createNumberSorter("sum_dividends"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d9f0d0" } }),
      render: (value) => (value ? formatMoney(value, 2) : ""),
    },
    {
      title: <div><ToolTipIcon title="Sum of interest and dividends" /> Gross<br />Total %</div>,
      dataIndex: "total_percentage_gross",
      key: "total_percentage_gross",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("total_percentage_gross"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d9f0d0" } }),
      render: (value) => value ? <Text type={value > 0 ? "success" : value < 0 ? "danger" : undefined}>{formatNumber(value, 2)} %</Text> : "",
    },
    {
      title: <div><ToolTipIcon title="Sum of interest and dividends" /> Gross<br />Total €</div>,
      dataIndex: "total_value_gross",
      key: "total_value_gross",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("total_value_gross"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d9f0d0" } }),
      render: (value) => value ? <Text type={value > 0 ? "success" : value < 0 ? "danger" : undefined}>{formatMoney(value, 2)}</Text> : "",
    },
    {
      title: <div>Fees<br />€</div>,
      dataIndex: "sum_fees",
      key: "sum_fees",
      width: "5em",
      align: "right",
      sorter: createNumberSorter("sum_fees"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#f0d0d0" } }),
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
      title: <div>Tax<br />Interest €</div>,
      dataIndex: "tax_value",
      key: "tax_value",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("tax_value"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#f0d0d0" } }),
      render: (value) => (value ? formatMoney(value, 2) : ""),
    },
    {
      title: <div>Tax<br />Dividend €</div>,
      dataIndex: "tax_dividend",
      key: "tax_dividend",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("tax_dividend"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#f0d0d0" } }),
      render: (value) => (value ? formatMoney(value, 2) : ""),
    },
    {
      title: <div>Net<br />Interest %</div>,
      dataIndex: "interest_percentage_neat",
      key: "interest_percentage_neat",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("interest_percentage_neat"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d0e0f0" } }),
      render: (value) => value ? <Text type={value > 0 ? "success" : value < 0 ? "danger" : undefined}>{formatNumber(value, 2)} %</Text> : "",
    },
    {
      title: <div>Net<br />Interest €</div>,
      dataIndex: "interest_value_neat",
      key: "interest_value_neat",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("interest_value_neat"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d0e0f0" } }),
      render: (value) => value ? <Text type={value > 0 ? "success" : value < 0 ? "danger" : undefined}>{formatMoney(value, 2)}</Text> : "",
    },
    {
      title: <div>Net<br />Dividend €</div>,
      dataIndex: "net_dividends",
      key: "net_dividends",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("net_dividends"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d0e0f0" } }),
      render: (value) => (value ? formatMoney(value, 2) : ""),
    },
    {
      title: <div><ToolTipIcon title="Sum of interest and dividends after taxes and fees" /> Net<br />%</div>,
      dataIndex: "total_percentage_neat",
      key: "total_percentage_neat",
      width: "8em",
      align: "right",
      fixed: "right",
      sorter: createNumberSorter("total_percentage_neat"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d0e0f0" } }),
      render: (value) => value ? <Text type={value > 0 ? "success" : value < 0 ? "danger" : undefined}>{formatNumber(value, 2)} %</Text> : "",
    },
    {
      title: <div><ToolTipIcon title="Sum of interest and dividends after taxes and fees" /> Net<br />€</div>,
      dataIndex: "total_value_neat",
      key: "total_value_neat",
      width: "8em",
      align: "right",
      fixed: "right",
      sorter: createNumberSorter("total_value_neat"),
      defaultSortOrder: "descend",
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d0e0f0" } }),
      render: (value) => value ? <Text type={value > 0 ? "success" : value < 0 ? "danger" : undefined}>{formatMoney(value, 2)}</Text> : "",
    },
    {
      title: (
        <div>
          <ToolTipIcon title="Current total value after taxes minus fees" /> Net<br /> Total €
        </div>
      ),
      dataIndex: "current_value_neat",
      key: "current_value_neat",
      width: "8em",
      align: "right",
      fixed: "right",
      sorter: createNumberSorter("current_value_neat"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d0e0f0" } }),
      render: (value) => (value ? formatMoney(value, 2) : ""),
    },
    {
      title: "Allocation",
      dataIndex: "allocation",
      key: "allocation",
      width: "7em",
      fixed: "right",
      align: "right",
      sorter: createNumberSorter("current_value_neat"),
      showSorterTooltip: false,
      onHeaderCell: () => ({ style: { backgroundColor: "#d0e0f0" } }),
      render: (_, record) => {
        if (!record.current_value_neat || !totalCurrentValueNeat) return "";
        return formatNumber((record.current_value_neat / totalCurrentValueNeat) * 100, 2) + " %";
      },
    },
  ];

  const customSave = useCallback((record) => {
    const savedRecord = { ...record };

    // Check if both value and quantity are provided
    if (savedRecord.value && savedRecord.quantity) {
      throw new Error("Cannot provide both total value and quantity");
    }

    // If value exists and unit_value exists, calculate quantity
    if (savedRecord.value && savedRecord.unit_value) {
      savedRecord.quantity =
        Number(savedRecord.value) / Number(savedRecord.unit_value);
    }

    if (savedRecord.fee == undefined || savedRecord.fee === null) {
      savedRecord.fee = 0;
    }

    // Always delete value field before saving
    delete savedRecord.value;

    return savedRecord;
  }, []);

  return (
    <div>
      <h1><PercentIcon sx={{ fontSize: 28, verticalAlign: "middle", mr: 1, mb: "2px" }} /> Performance</h1>
      <div style={{ marginBottom: 16, display: "flex", gap: 24, alignItems: "center" }}>
        <span>
          <Switch
            checked={byPlatform}
            onChange={(checked) => setByPlatform(checked)}
            size="small"
          />{" "}
          <span style={{ fontSize: 13, color: "#888" }}>Trading Platforms</span>
        </span>
        <span>
          <Switch
            checked={includeVirtual}
            onChange={(checked) => setIncludeVirtual(checked)}
            size="small"
          />{" "}
          <span style={{ fontSize: 13, color: "#888" }}>Include Virtuals</span>
        </span>
      </div>
      {distribution.length > 0 && (
        <div style={{ marginBottom: 24 }}>
          <div style={{ display: "flex", borderRadius: 6, overflow: "hidden", height: 24 }}>
            {distribution.map((item) => (
              <Tooltip
                key={item.name}
                title={`${item.name}: ${formatMoney(item.value, 2)} (${formatNumber(item.percentage, 1)}%)`}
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
          <div style={{ display: "flex", gap: 16, marginTop: 8, flexWrap: "wrap" }}>
            {distribution.map((item) => (
              <div key={item.name} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <div style={{ width: 12, height: 12, borderRadius: 2, backgroundColor: item.color }} />
                <span>{item.name} {formatNumber(item.percentage, 1)}%</span>
              </div>
            ))}
          </div>
        </div>
      )}
      <EditableTable
        columns={columns}
        apiEndpoints={{
          list: API_ENDPOINTS.list,
          create: API_ENDPOINTS.create,
          update: API_ENDPOINTS.update,
          delete: API_ENDPOINTS.delete,
        }}
        scroll={{ x: "max-content" }}
        initialData={data}
        onDataChange={setData}
        loading={loading}
        showActions={false}
        customSave={customSave}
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
