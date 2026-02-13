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
import { Switch, Tooltip, Typography } from "antd";

const { Text } = Typography;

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

// Helper function to format currency with thousands separator
const formatCurrency = (value, decimals = 2) => {
  if (!value && value !== 0) return "";
  return Number(value).toLocaleString('it-IT', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
};

export default function Performance() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [byPlatform, setByPlatform] = useState(true);

  const fetchData = useCallback(async () => {
    setLoading(true);

    try {
      const response = await axiosService.get(API_ENDPOINTS.list, {
        params: { by_platform: byPlatform },
      });
      setData(response.data);
    } catch (error) {
      console.error("Failed to fetch data:", error);
    } finally {
      setLoading(false);
    }
  }, [byPlatform]);

  useEffect(() => {
    fetchData();
  }, [fetchData, byPlatform]);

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
      byStock[name] = (byStock[name] || 0) + (record.current_value_neat || 0);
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
        tax_value: 0,
        interest_value_neat: 0,
        current_value_neat: 0,
        interest_percentage_gross: 0,
        interest_percentage_neat: 0,
      },
    );

    return {
      sum_bought: formatCurrency(totals.sum_bought, 2) + " €",
      sum_sold: formatCurrency(totals.sum_sold, 2) + " €",
      sum_fees: formatCurrency(totals.sum_fees, 2) + " €",
      interest_value_gross: <Text type={totals.interest_value_gross > 0 ? "success" : totals.interest_value_gross < 0 ? "danger" : undefined}>{formatCurrency(totals.interest_value_gross, 2)} €</Text>,
      current_value_gross: formatCurrency(totals.current_value_gross, 2) + " €",
      tax_value: formatCurrency(totals.tax_value, 2) + " €",
      interest_value_neat: <Text type={totals.interest_value_neat > 0 ? "success" : totals.interest_value_neat < 0 ? "danger" : undefined}>{formatCurrency(totals.interest_value_neat, 2)} €</Text>,
      current_value_neat: formatCurrency(totals.current_value_neat, 2) + " €",
      interest_percentage_gross: <Text type={totals.interest_percentage_gross > 0 ? "success" : totals.interest_percentage_gross < 0 ? "danger" : undefined}>{formatCurrency(totals.interest_percentage_gross, 2)} %</Text>,
      interest_percentage_neat: <Text type={totals.interest_percentage_neat > 0 ? "success" : totals.interest_percentage_neat < 0 ? "danger" : undefined}>{formatCurrency(totals.interest_percentage_neat, 2)} %</Text>,
      allocation: "100,00 %",
    };
  }, [data]);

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
      width: "8em",
      align: "center",
      sorter: createStringSorter("stock_type"),
      showSorterTooltip: false,
    },
    {
      title: "Platform",
      dataIndex: "platform_name",
      key: "platform_name",
      width: "15em",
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
      render: (value) => (value ? formatCurrency(value, 2) + " €" : ""),
    },
    {
      title: "Sold",
      dataIndex: "sum_sold",
      key: "sum_sold",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("sum_sold"),
      showSorterTooltip: false,
      render: (value) => (value ? formatCurrency(value, 2) + " €" : ""),
    },

    {
      title: "First Date",
      dataIndex: "first_date",
      key: "first_date",
      width: "10em",
      align: "center",
      sorter: createDateSorter("first_date"),
      showSorterTooltip: false,
      render: (value) => (value ? dayjs(value).format("DD.MM.YYYY") : ""),
    },
    {
      title: "Duration",
      dataIndex: "duration",
      key: "duration",
      width: "10em",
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
      title: "Current Unit Value",
      dataIndex: "current_unit_value",
      key: "current_unit_value",
      width: "12em",
      align: "right",
      sorter: createNumberSorter("current_unit_value"),
      showSorterTooltip: false,
      render: (value) => (value ? formatCurrency(value, 3) + " €" : ""),
    },
    {
      title: "Avg Unit Value",
      dataIndex: "average_unit_value",
      key: "average_unit_value",
      width: "12em",
      align: "right",
      sorter: createNumberSorter("average_unit_value"),
      showSorterTooltip: false,
      render: (value) => (value ? formatCurrency(value, 3) + " €" : ""),
    },
    {
      title: "Quantity",
      dataIndex: "remaining_quantity",
      key: "remaining_quantity",
      width: "10em",
      align: "right",
      sorter: createNumberSorter("remaining_quantity"),
      showSorterTooltip: false,
      render: (value) => (value ? formatCurrency(value, 6) : ""),
    },
    {
      title: "Interest % (Gross)",
      dataIndex: "interest_percentage_gross",
      key: "interest_percentage_gross",
      width: "12em",
      align: "right",
      sorter: createNumberSorter("interest_percentage_gross"),
      showSorterTooltip: false,
      render: (value) => value ? <Text type={value > 0 ? "success" : value < 0 ? "danger" : undefined}>{formatCurrency(value, 2)} %</Text> : "",
    },
    {
      title: "Interest € (Gross)",
      dataIndex: "interest_value_gross",
      key: "interest_value_gross",
      width: "12em",
      align: "right",
      sorter: createNumberSorter("interest_value_gross"),
      showSorterTooltip: false,
      render: (value) => value ? <Text type={value > 0 ? "success" : value < 0 ? "danger" : undefined}>{formatCurrency(value, 2)} €</Text> : "",
    },
    {
      title: "Current Value (Gross)",
      dataIndex: "current_value_gross",
      key: "current_value_gross",
      width: "14em",
      align: "right",
      sorter: createNumberSorter("current_value_gross"),
      showSorterTooltip: false,
      render: (value) => (value ? formatCurrency(value, 2) + " €" : ""),
    },
    {
      title: "Fees",
      dataIndex: "sum_fees",
      key: "sum_fees",
      width: "5em",
      align: "right",
      sorter: createNumberSorter("sum_fees"),
      showSorterTooltip: false,
      render: (value) => (value ? formatCurrency(value, 2) + " €" : ""),
    },
    {
      title: "Tax %",
      dataIndex: "tax_percentage",
      key: "tax_percentage",
      width: "6em",
      align: "right",
      sorter: createNumberSorter("tax_percentage"),
      showSorterTooltip: false,
      render: (value) => (value ? formatCurrency(value, 2) + " %" : ""),
    },
    {
      title: "Tax €",
      dataIndex: "tax_value",
      key: "tax_value",
      width: "7em",
      align: "right",
      sorter: createNumberSorter("tax_value"),
      showSorterTooltip: false,
      render: (value) => (value ? formatCurrency(value, 2) + " €" : ""),
    },
    {
      title: "Interest % (Net)",
      dataIndex: "interest_percentage_neat",
      key: "interest_percentage_neat",
      width: "12em",
      align: "right",
      sorter: createNumberSorter("interest_percentage_neat"),
      showSorterTooltip: false,
      render: (value) => value ? <Text type={value > 0 ? "success" : value < 0 ? "danger" : undefined}>{formatCurrency(value, 2)} %</Text> : "",
    },
    {
      title: "Interest € (Net)",
      dataIndex: "interest_value_neat",
      key: "interest_value_neat",
      width: "12em",
      align: "right",
      sorter: createNumberSorter("interest_value_neat"),
      showSorterTooltip: false,
      render: (value) => value ? <Text type={value > 0 ? "success" : value < 0 ? "danger" : undefined}>{formatCurrency(value, 2)} €</Text> : "",
    },
    {
      title: (
        <>
          Current Value (Net)
          <ToolTipIcon title="Current total value after taxes minus fees" />
        </>
      ),
      dataIndex: "current_value_neat",
      key: "current_value_neat",
      width: "14em",
      align: "right",
      sorter: createNumberSorter("current_value_neat"),
      showSorterTooltip: false,
      render: (value) => (value ? formatCurrency(value, 2) + " €" : ""),
    },
    {
      title: "Allocation",
      dataIndex: "allocation",
      key: "allocation",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("current_value_neat"),
      showSorterTooltip: false,
      render: (_, record) => {
        if (!record.current_value_neat || !totalCurrentValueNeat) return "";
        return formatCurrency((record.current_value_neat / totalCurrentValueNeat) * 100, 2) + " %";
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
      <h1>Performance</h1>
      <div style={{ marginBottom: 16 }}>
        <Switch
          checked={byPlatform}
          onChange={(checked) => setByPlatform(checked)}
        />{" "}
        Trading Platforms
      </div>
      {distribution.length > 0 && (
        <div style={{ marginBottom: 24 }}>
          <div style={{ display: "flex", borderRadius: 6, overflow: "hidden", height: 24 }}>
            {distribution.map((item) => (
              <Tooltip
                key={item.name}
                title={`${item.name}: ${formatCurrency(item.value, 2)} € (${formatCurrency(item.percentage, 1)}%)`}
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
                <span>{item.name} {formatCurrency(item.percentage, 1)}%</span>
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
