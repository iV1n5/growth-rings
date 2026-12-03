import React, { useState, useMemo, useCallback, useEffect } from "react";
import { EditableTable } from "../../components/tables";
import axiosService from "../../helpers/axios";
import { createStringSorter, createNumberSorter } from "../../utils";
import { Tag, Typography, Tooltip, Switch, Select } from "antd";
import { usePrivacy } from "../../hooks/privacyContext";
import { useUserFilter } from "../../hooks/userFilterContext";
import { usePortfolioFilter } from "../../hooks/portfolioFilterContext";
import DashboardIcon from "@mui/icons-material/Dashboard";

const { Text } = Typography;

const API_ENDPOINTS = {
  list: "nala/api/portfolio/",
  create: "nala/api/portfolio/",
  update: "nala/api/portfolio/",
  delete: "nala/api/portfolio/",
};

// Granular bar (lower) — one slice per stock_type, fixed display order.
const TYPE_ORDER = ["ETF", "STOCK", "CRYPTO", "ETC", "BOND", "SAVINGS"];
const TYPE_HEX = {
  ETF: "#52c41a", // antd green (matches ETF tag)
  STOCK: "#f5222d", // antd red (matches STOCK tag)
  CRYPTO: "#2f54eb", // antd geekblue (matches CRYPTO tag)
  ETC: "#faad14", // antd gold (matches ETC tag)
  BOND: "#eb2f96", // antd magenta (matches BOND tag)
  SAVINGS: "#722ed1", // antd purple (matches SAVINGS tag)
};
const TYPE_LABELS = {
  ETF: "ETF",
  STOCK: "Stocks",
  CRYPTO: "Crypto",
  ETC: "ETC",
  BOND: "Bonds",
  SAVINGS: "Savings",
};

// Macro bar (upper) — Stocks, ETF & Crypto together (green), ETC standalone
// (gold), Bonds & Savings together (purple).
const MACRO_GROUPS = {
  STOCK: "Stocks & ETF",
  ETF: "Stocks & ETF",
  CRYPTO: "Stocks & ETF",
  ETC: "ETC",
  BOND: "Bonds & Savings",
  SAVINGS: "Bonds & Savings",
};
const MACRO_ORDER = ["Stocks & ETF", "ETC", "Bonds & Savings"];
const MACRO_HEX = {
  "Stocks & ETF": "#52c41a",
  ETC: "#faad14",
  "Bonds & Savings": "#722ed1",
};

const TAG_COLORS = {
  STOCK: "red",
  ETF: "green",
  ETC: "gold",
  CRYPTO: "geekblue",
  SAVINGS: "purple",
  BOND: "magenta",
};

const formatNumber = (value, decimals = 2) => {
  if (!value && value !== 0) return "";
  return Number(value).toLocaleString("it-IT", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
};

export default function Portfolio() {
  const [data, setData] = useState([]);
  const [platforms, setPlatforms] = useState([]);
  const [loading, setLoading] = useState(false);
  const [includeVirtual, setIncludeVirtual] = useState(false);
  const { formatMoney } = usePrivacy();
  const { effectiveUserIds } = useUserFilter();
  const { selectedPlatformIds, setSelectedPlatformIds, selectedTypes, setSelectedTypes } = usePortfolioFilter();

  useEffect(() => {
    axiosService.get("nala/api/trading-platforms/").then((res) => {
      setPlatforms(res.data);
    });
  }, []);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = { include_virtual: includeVirtual, user_ids: effectiveUserIds.join(",") };
      if (selectedPlatformIds.length > 0) {
        params.platform_ids = selectedPlatformIds.join(",");
      }
      const response = await axiosService.get(API_ENDPOINTS.list, { params });
      setData(response.data);
    } catch (error) {
      console.error("Failed to fetch data:", error);
    } finally {
      setLoading(false);
    }
  }, [includeVirtual, effectiveUserIds, selectedPlatformIds]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Type filter is applied client-side: every row already carries its `type`.
  const filteredData = useMemo(
    () => (selectedTypes.length > 0 ? data.filter((record) => selectedTypes.includes(record.type)) : data),
    [data, selectedTypes],
  );

  const totalCurrentValue = useMemo(
    () => filteredData.reduce((acc, record) => acc + (record.current_value || 0), 0),
    [filteredData],
  );

  const granularDistribution = useMemo(() => {
    if (!totalCurrentValue || filteredData.length === 0) return [];
    const byType = {};
    filteredData.forEach((record) => {
      const type = record.type || "Other";
      byType[type] = (byType[type] || 0) + (record.current_value || 0);
    });
    return TYPE_ORDER.filter((type) => (byType[type] || 0) > 0).map((type) => ({
      type: TYPE_LABELS[type] || type,
      value: byType[type],
      percentage: (byType[type] / totalCurrentValue) * 100,
      color: TYPE_HEX[type] || "#8c8c8c",
    }));
  }, [filteredData, totalCurrentValue]);

  const macroDistribution = useMemo(() => {
    if (!totalCurrentValue || filteredData.length === 0) return [];
    const byGroup = {};
    filteredData.forEach((record) => {
      const group = MACRO_GROUPS[record.type] || "Other";
      byGroup[group] = (byGroup[group] || 0) + (record.current_value || 0);
    });
    return MACRO_ORDER.filter((g) => (byGroup[g] || 0) > 0).map((group) => ({
      type: group,
      value: byGroup[group],
      percentage: (byGroup[group] / totalCurrentValue) * 100,
      color: MACRO_HEX[group] || "#8c8c8c",
    }));
  }, [filteredData, totalCurrentValue]);

  const summaryData = useMemo(() => {
    if (filteredData.length === 0) return {};

    const totals = filteredData.reduce(
      (acc, record) => ({
        invested: acc.invested + (record.invested || 0),
        interest_value_net:
          acc.interest_value_net + (record.interest_value_net || 0),
        current_value: acc.current_value + (record.current_value || 0),
        weighted_return: acc.weighted_return + ((record.invested || 0) * (record.annualized_return || 0)),
        weighted_gross: acc.weighted_gross + ((record.invested || 0) * (record.interest_percentage_gross || 0)),
      }),
      { invested: 0, interest_value_net: 0, current_value: 0, weighted_return: 0, weighted_gross: 0 },
    );

    const totalInterestGross =
      totals.invested > 0
        ? totals.weighted_gross / totals.invested
        : 0;

    const totalInterestPercentage =
      totals.invested > 0
        ? (totals.interest_value_net / totals.invested) * 100
        : 0;

    const totalAnnualizedReturn =
      totals.invested > 0 ? totals.weighted_return / totals.invested : null;

    return {
      invested: formatMoney(totals.invested, 2),
      interest_percentage_gross: <Text type={totalInterestGross > 0 ? "success" : totalInterestGross < 0 ? "danger" : undefined}>{formatNumber(totalInterestGross, 2)} %</Text>,
      interest_percentage_net: <Text type={totalInterestPercentage > 0 ? "success" : totalInterestPercentage < 0 ? "danger" : undefined}>{formatNumber(totalInterestPercentage, 2)} %</Text>,
      interest_value_net: <Text type={totals.interest_value_net > 0 ? "success" : totals.interest_value_net < 0 ? "danger" : undefined}>{formatMoney(totals.interest_value_net, 2)}</Text>,
      current_value: formatMoney(totals.current_value, 2),
      annualized_return: totalAnnualizedReturn != null ? <Text type={totalAnnualizedReturn > 0 ? "success" : totalAnnualizedReturn < 0 ? "danger" : undefined}>{formatNumber(totalAnnualizedReturn, 2)} %</Text> : "",
      allocation: "100,00 %",
    };
  }, [filteredData, formatMoney]);

  const summaryRows = useMemo(
    () => [
      {
        label: "Total",
        columns: [
          "invested",
          "interest_percentage_gross",
          "interest_percentage_net",
          "interest_value_net",
          "current_value",
          "annualized_return",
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
      title: "Type",
      dataIndex: "type",
      key: "type",
      width: "8em",
      align: "center",
      sorter: createStringSorter("type"),
      showSorterTooltip: false,
      render: (value) => {
        if (!value) return "";
        const color = TAG_COLORS[value] || "#8c8c8c";
        return <Tag color={color}>{value}</Tag>;
      },
    },
    {
      title: "Name",
      dataIndex: "name",
      key: "name",
      width: "15em",
      align: "left",
      sorter: createStringSorter("name"),
      showSorterTooltip: false,
      fixed: true,
    },
    {
      title: "Invested",
      dataIndex: "invested",
      key: "invested",
      width: "9em",
      align: "right",
      sorter: createNumberSorter("invested"),
      showSorterTooltip: false,
      render: (value) => (value ? formatMoney(value, 2) : ""),
    },
    {
      title: "€ (Net)",
      dataIndex: "interest_value_net",
      key: "interest_value_net",
      width: "9em",
      align: "right",
      sorter: createNumberSorter("interest_value_net"),
      showSorterTooltip: false,
      render: (value) => value ? <Text type={value > 0 ? "success" : value < 0 ? "danger" : undefined}>{formatMoney(value, 2)}</Text> : "",
    },
    {
      title: "Current €",
      dataIndex: "current_value",
      key: "current_value",
      width: "9em",
      align: "right",
      sorter: createNumberSorter("current_value"),
      showSorterTooltip: false,
      render: (value) => (value ? formatMoney(value, 2) : ""),
    },
    {
      title: "Duration",
      dataIndex: "duration_years",
      key: "duration_years",
      width: "6em",
      align: "center",
      sorter: createNumberSorter("duration_years"),
      showSorterTooltip: false,
      render: (value) => {
        if (!value && value !== 0) return "";
        if (value < 1) return formatNumber(Math.round(value * 12), 0) + " mo";
        return formatNumber(value, 1) + " yr";
      },
    },
    {
      title: "% (Gross)",
      dataIndex: "interest_percentage_gross",
      key: "interest_percentage_gross",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("interest_percentage_gross"),
      showSorterTooltip: false,
      render: (value) => value ? <Text type={value > 0 ? "success" : value < 0 ? "danger" : undefined}>{formatNumber(value, 2)} %</Text> : "",
    },
    {
      title: "% (Net)",
      dataIndex: "interest_percentage_net",
      key: "interest_percentage_net",
      width: "7em",
      align: "right",
      sorter: createNumberSorter("interest_percentage_net"),
      showSorterTooltip: false,
      render: (value) => value ? <Text type={value > 0 ? "success" : value < 0 ? "danger" : undefined}>{formatNumber(value, 2)} %</Text> : "",
    },
    {
      title: "Yearly %",
      dataIndex: "annualized_return",
      key: "annualized_return",
      width: "9em",
      align: "right",
      sorter: createNumberSorter("annualized_return"),
      showSorterTooltip: false,
      render: (value) => value != null ? <Text type={value > 0 ? "success" : value < 0 ? "danger" : undefined}>{formatNumber(value, 2)} %</Text> : "",
    },
    {
      title: "Allocation",
      dataIndex: "allocation",
      key: "allocation",
      width: "7em",
      align: "right",
      sorter: createNumberSorter("current_value"),
      showSorterTooltip: false,
      render: (_, record) => {
        if (!record.current_value || !totalCurrentValue) return "";
        return formatNumber((record.current_value / totalCurrentValue) * 100, 2) + " %";
      },
    },
  ];

  return (
    <div>
      <h1><DashboardIcon sx={{ fontSize: 28, verticalAlign: "middle", mr: 1, mb: "2px" }} /> Portfolio</h1>
      <div style={{ marginBottom: 16, display: "flex", alignItems: "center", gap: 16 }}>
        <Select
          mode="multiple"
          allowClear
          placeholder="All platforms"
          value={selectedPlatformIds}
          onChange={setSelectedPlatformIds}
          style={{ minWidth: 400 }}
          options={platforms.map((p) => ({ value: p.id, label: p.name }))}
          maxTagCount="responsive"
        />
        <Select
          mode="multiple"
          allowClear
          placeholder="All types"
          value={selectedTypes}
          onChange={setSelectedTypes}
          style={{ minWidth: 250 }}
          options={TYPE_ORDER.map((type) => ({ value: type, label: TYPE_LABELS[type] }))}
          tagRender={({ value, label, closable, onClose }) => (
            <Tag
              color={TAG_COLORS[value]}
              closable={closable}
              onClose={onClose}
              onMouseDown={(e) => e.preventDefault()}
              style={{ marginInlineEnd: 4 }}
            >
              {label}
            </Tag>
          )}
          maxTagCount="responsive"
        />
        <div>
          <Switch
            checked={includeVirtual}
            onChange={(checked) => setIncludeVirtual(checked)}
            size="small"
          />{" "}
          <span style={{ fontSize: 13, color: "#888" }}>Include Virtuals</span>
        </div>
      </div>
      {macroDistribution.length > 0 && (
        <div style={{ marginBottom: 16, width: "85em" }}>
          <div style={{ display: "flex", borderRadius: 6, overflow: "hidden", height: 24 }}>
            {macroDistribution.map((item) => (
              <Tooltip
                key={item.type}
                title={`${item.type}: ${formatMoney(item.value, 2)} (${formatNumber(item.percentage, 1)}%)`}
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
            {macroDistribution.map((item) => (
              <div key={item.type} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <div style={{ width: 12, height: 12, borderRadius: 2, backgroundColor: item.color }} />
                <span>{item.type} {formatNumber(item.percentage, 1)}%</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {granularDistribution.length > 0 && (
        <div style={{ marginBottom: 24, width: "85em" }}>
          <div style={{ display: "flex", borderRadius: 6, overflow: "hidden", height: 24 }}>
            {granularDistribution.map((item) => (
              <Tooltip
                key={item.type}
                title={`${item.type}: ${formatMoney(item.value, 2)} (${formatNumber(item.percentage, 1)}%)`}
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
            {granularDistribution.map((item) => (
              <div key={item.type} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <div style={{ width: 12, height: 12, borderRadius: 2, backgroundColor: item.color }} />
                <span>{item.type} {formatNumber(item.percentage, 1)}%</span>
              </div>
            ))}
          </div>
        </div>
      )}
      <div style={{ display: "inline-block" }}>
      <EditableTable
        columns={columns}
        apiEndpoints={API_ENDPOINTS}
        initialData={filteredData}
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
    </div>
  );
}
