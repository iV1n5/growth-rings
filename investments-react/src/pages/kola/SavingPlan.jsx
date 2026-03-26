import React, { useState, useMemo, useCallback, useEffect } from "react";
import { EditableTable } from "../../components/tables";
import { Select, Modal, InputNumber, Table, Button, message } from "antd";
import axiosService from "../../helpers/axios";
import { createStringSorter, createNumberSorter } from "../../utils";
import { usePrivacy } from "../../hooks/privacyContext";
import { useUserFilter } from "../../hooks/userFilterContext";
import { usePortfolioFilter } from "../../hooks/portfolioFilterContext";
import PlaylistAddIcon from "@mui/icons-material/PlaylistAdd";
import ScaleIcon from "@mui/icons-material/TuneOutlined";

const API_ENDPOINTS = {
  list: "nala/api/stock-templates/",
  create: "nala/api/stock-templates/",
  update: "nala/api/stock-templates/",
  delete: "nala/api/stock-templates/",
};

const formatNumber = (value, decimals = 2) => {
  if (!value && value !== 0) return "";
  return Number(value).toLocaleString("it-IT", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
};

export default function SavingPlan() {
  const [data, setData] = useState([]);
  const [stocks, setStocks] = useState([]);
  const [platforms, setPlatforms] = useState([]);
  const [loading, setLoading] = useState(false);
  const { formatMoney } = usePrivacy();
  const { effectiveUserIds, users: allUsers, currentUserId } = useUserFilter();
  const { selectedPlatformIds, setSelectedPlatformIds } = usePortfolioFilter();

  const baseParams = useMemo(() => {
    const params = { user_ids: effectiveUserIds.join(",") };
    if (selectedPlatformIds.length > 0) {
      params.platform_ids = selectedPlatformIds.join(",");
    }
    return params;
  }, [effectiveUserIds, selectedPlatformIds]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [templatesRes, stocksRes, platformsRes] = await Promise.all([
        axiosService.get(API_ENDPOINTS.list, { params: baseParams }),
        axiosService.get("nala/api/stocks/"),
        axiosService.get("nala/api/trading-platforms/"),
      ]);
      setData(templatesRes.data);
      setStocks(stocksRes.data);
      setPlatforms(platformsRes.data);
    } catch (error) {
      console.error("Failed to fetch data:", error);
    } finally {
      setLoading(false);
    }
  }, [baseParams]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const totalValue = useMemo(
    () => data.reduce((sum, t) => sum + Number(t.value || 0), 0),
    [data],
  );

  // Group total value by stock_id for weight calculation
  const stockTotals = useMemo(() => {
    const totals = {};
    for (const t of data) {
      const sid = t.stock;
      totals[sid] = (totals[sid] || 0) + Number(t.value || 0);
    }
    return totals;
  }, [data]);

  // --- Scale modal state ---
  const [scaleOpen, setScaleOpen] = useState(false);
  const [scaleTarget, setScaleTarget] = useState(null);
  const [scaleRows, setScaleRows] = useState([]);
  const [scaleSaving, setScaleSaving] = useState(false);

  const openScaleModal = useCallback(() => {
    if (!data.length || !totalValue) return;
    setScaleTarget(Math.round(totalValue));
    setScaleRows(
      data.map((row) => ({
        id: row.id,
        stock_name: row.stock_name || row.stock_ticker || "",
        user_name: row.user_name || "",
        trading_platform_name: row.trading_platform_name || "",
        originalValue: Number(row.value || 0),
        percentage: totalValue ? (Number(row.value || 0) / totalValue) * 100 : 0,
      })),
    );
    setScaleOpen(true);
  }, [data, totalValue]);

  const scaleTotal = useMemo(
    () => scaleRows.reduce((sum, r) => sum + r.percentage, 0),
    [scaleRows],
  );

  const computedScaleRows = useMemo(() => {
    if (!scaleTarget || !scaleTotal) return scaleRows;
    return scaleRows.map((r) => ({
      ...r,
      newValue: (r.percentage / scaleTotal) * scaleTarget,
    }));
  }, [scaleRows, scaleTarget, scaleTotal]);

  const handleScalePercentageChange = useCallback((id, newPct) => {
    setScaleRows((prev) =>
      prev.map((r) => (r.id === id ? { ...r, percentage: newPct ?? 0 } : r)),
    );
  }, []);

  const handleScaleSave = useCallback(async () => {
    setScaleSaving(true);
    try {
      const updates = computedScaleRows.map((r) =>
        axiosService.patch(`${API_ENDPOINTS.update}${r.id}/`, {
          value: r.newValue.toFixed(2),
        }),
      );
      await Promise.all(updates);
      await fetchData();
      setScaleOpen(false);
      message.success("Saving plan scaled successfully");
    } catch (error) {
      console.error("Scale save failed:", error);
      message.error("Failed to save scaled values");
    } finally {
      setScaleSaving(false);
    }
  }, [computedScaleRows, fetchData]);

  const scaleColumns = [
    {
      title: "Stock",
      dataIndex: "stock_name",
      key: "stock_name",
    },
    {
      title: "User",
      dataIndex: "user_name",
      key: "user_name",
      width: 100,
    },
    {
      title: "Platform",
      dataIndex: "trading_platform_name",
      key: "trading_platform_name",
      width: 120,
    },
    {
      title: "Current (€)",
      dataIndex: "originalValue",
      key: "originalValue",
      align: "right",
      width: 110,
      render: (v) => "€ " + formatNumber(v, 2),
    },
    {
      title: "%",
      dataIndex: "percentage",
      key: "percentage",
      align: "right",
      width: 100,
      render: (val, record) => (
        <InputNumber
          size="small"
          min={0}
          max={100}
          step={0.1}
          precision={2}
          value={val}
          onChange={(v) => handleScalePercentageChange(record.id, v)}
          suffix="%"
          style={{ width: 80 }}
          className="input-align-right"
          controls={false}
        />
      ),
    },
    {
      title: "New Value (€)",
      dataIndex: "newValue",
      key: "newValue",
      align: "right",
      width: 120,
      render: (v) => (v != null ? "€ " + formatNumber(v, 2) : ""),
    },
  ];

  const summaryData = useMemo(() => ({
    value: formatMoney(totalValue, 2),
    percentage: formatNumber(100, 2) + " %",
  }), [totalValue, formatMoney]);

  const summaryRows = useMemo(
    () => [
      {
        label: "Total",
        columns: ["value", "percentage"],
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

  const tradeRepublicId = useMemo(
    () => platforms.find((p) => p.name === "Trade Republic")?.id,
    [platforms],
  );

  const columns = [
    {
      title: "Stock",
      dataIndex: "stock",
      key: "stock",
      inputType: "select",
      required: true,
      width: "12em",
      align: "left",
      options: stocks.map((s) => ({
        value: s.id,
        label: s.name || s.ticker,
      })),
      render: (_, record) => record.stock_name || record.stock_ticker || "",
      sorter: createStringSorter("stock_name"),
      showSorterTooltip: false,
    },
    {
      title: "User",
      dataIndex: "user",
      key: "user",
      inputType: "select",
      defaultValue: currentUserId,
      required: true,
      width: "8em",
      align: "center",
      options: allUsers.map((u) => ({
        value: u.id,
        label: u.name,
      })),
      render: (_, record) => record.user_name || "",
      sorter: createStringSorter("user_name"),
      showSorterTooltip: false,
    },
    {
      title: "Platform",
      dataIndex: "trading_platform",
      key: "trading_platform",
      inputType: "select",
      defaultValue: tradeRepublicId,
      required: true,
      width: "10em",
      align: "left",
      options: platforms.map((p) => ({
        value: p.id,
        label: p.name,
      })),
      render: (_, record) => record.trading_platform_name || "",
      sorter: createStringSorter("trading_platform_name"),
      showSorterTooltip: false,
    },
    {
      title: "Value (€)",
      dataIndex: "value",
      key: "value",
      inputType: "decimal",
      required: true,
      width: "10em",
      align: "right",
      sorter: createNumberSorter("value"),
      showSorterTooltip: false,
      render: (value) => (value ? formatMoney(value, 2) : ""),
    },
    {
      title: "Weight %",
      dataIndex: "percentage",
      key: "percentage",
      width: "8em",
      align: "right",
      sorter: (a, b) => {
        const pctA = totalValue ? (stockTotals[a.stock] || 0) / totalValue : 0;
        const pctB = totalValue ? (stockTotals[b.stock] || 0) / totalValue : 0;
        return pctA - pctB;
      },
      showSorterTooltip: false,
      render: (_, record) => {
        if (!totalValue || !record.stock) return "";
        const stockTotal = stockTotals[record.stock] || 0;
        const pct = (stockTotal / totalValue) * 100;
        return formatNumber(pct, 2) + " %";
      },
    },
  ];

  return (
    <div>
      <h1>
        <PlaylistAddIcon
          sx={{ fontSize: 28, verticalAlign: "middle", mr: 1, mb: "2px" }}
        />{" "}
        Saving Plan
      </h1>
      <div
        style={{
          marginBottom: 16,
          display: "flex",
          gap: 16,
          flexWrap: "wrap",
          alignItems: "center",
        }}
      >
        <Select
          mode="multiple"
          value={selectedPlatformIds}
          onChange={setSelectedPlatformIds}
          options={platforms.map((p) => ({ value: p.id, label: p.name }))}
          style={{ minWidth: 180 }}
          maxTagCount="responsive"
          placeholder="All platforms"
          optionFilterProp="label"
          allowClear
        />
        <Button
          icon={<ScaleIcon sx={{ fontSize: 18 }} />}
          onClick={openScaleModal}
          disabled={!data.length || !totalValue}
        >
          Scale
        </Button>
      </div>

      <Modal
        title="Scale Saving Plan"
        open={scaleOpen}
        onCancel={() => setScaleOpen(false)}
        width={800}
        footer={[
          <Button key="cancel" onClick={() => setScaleOpen(false)}>
            Cancel
          </Button>,
          <Button
            key="save"
            type="primary"
            loading={scaleSaving}
            onClick={handleScaleSave}
            disabled={!scaleTarget || scaleTotal === 0}
          >
            Save
          </Button>,
        ]}
      >
        <div style={{ marginBottom: 16 }}>
          <span style={{ marginRight: 8 }}>Target total (€):</span>
          <InputNumber
            value={scaleTarget}
            onChange={setScaleTarget}
            min={0}
            step={100}
            style={{ width: 160 }}
            formatter={(v) => v?.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")}
            parser={(v) => v?.replace(/\./g, "")}
          />
        </div>
        <Table
          dataSource={computedScaleRows}
          columns={scaleColumns}
          rowKey="id"
          pagination={false}
          size="small"
          summary={() => (
            <Table.Summary.Row
              style={{ backgroundColor: "#fafafa", fontWeight: "bold" }}
            >
              <Table.Summary.Cell index={0}>Total</Table.Summary.Cell>
              <Table.Summary.Cell index={1} />
              <Table.Summary.Cell index={2} />
              <Table.Summary.Cell index={3} align="right">
                {formatNumber(
                  computedScaleRows.reduce((s, r) => s + r.originalValue, 0),
                  2,
                )}
              </Table.Summary.Cell>
              <Table.Summary.Cell index={4} align="right">
                {formatNumber(scaleTotal, 2)} %
              </Table.Summary.Cell>
              <Table.Summary.Cell index={5} align="right">
                {formatNumber(
                  computedScaleRows.reduce((s, r) => s + (r.newValue || 0), 0),
                  2,
                )}
              </Table.Summary.Cell>
            </Table.Summary.Row>
          )}
        />
      </Modal>
      <div style={{ display: "inline-block" }}>
        <EditableTable
          columns={columns}
          apiEndpoints={API_ENDPOINTS}
          initialData={data}
          onDataChange={setData}
          loading={loading}
          showActions={true}
          permissions={{
            canAdd: true,
            canEdit: true,
            canDelete: true,
          }}
          pagination={false}
          showSearchBar={true}
          baseParams={baseParams}
          summaryRows={summaryRows}
          summaryLabelColumnIndex={0}
        />
      </div>
    </div>
  );
}
