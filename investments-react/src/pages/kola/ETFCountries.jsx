import React, { useState, useCallback, useEffect } from "react";
import { EditableTable } from "../../components/tables";
import axiosService from "../../helpers/axios";
import { createStringSorter, createNumberSorter } from "../../utils";
import { Button, message, Select } from "antd";
import SyncIcon from "@mui/icons-material/Sync";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";

dayjs.extend(relativeTime);

const API_ENDPOINTS = {
  list: "nala/api/etf-country-allocations/",
  create: "nala/api/etf-country-allocations/",
  update: "nala/api/etf-country-allocations/",
  delete: "nala/api/etf-country-allocations/",
};

const formatNumber = (value, decimals = 2) => {
  if (!value && value !== 0) return "";
  return Number(value).toLocaleString("it-IT", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
};

export default function ETFCountries() {
  const [data, setData] = useState([]);
  const [stocks, setStocks] = useState([]);
  const [sources, setSources] = useState([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncStockId, setSyncStockId] = useState(null);
  const [syncSource, setSyncSource] = useState("justetf");

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [allocationsRes, stocksRes, sourcesRes] = await Promise.all([
        axiosService.get(API_ENDPOINTS.list),
        axiosService.get("nala/api/stocks/"),
        axiosService.get("nala/api/sync-etf-allocations/"),
      ]);
      setData(allocationsRes.data);
      setStocks(stocksRes.data.filter((s) => s.stock_type === "ETF"));
      setSources(sourcesRes.data);
    } catch (error) {
      console.error("Failed to fetch data:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      const payload = { source: syncSource, ...(syncStockId && { stock_id: syncStockId }) };
      const response = await axiosService.post("nala/api/sync-etf-allocations/", payload);
      const { synced, errors } = response.data;
      if (synced.length > 0) {
        message.success(`Synced ${synced.length} ETF(s)`);
      }
      if (errors.length > 0) {
        errors.forEach((e) => message.warning(e));
      }
      fetchData();
    } catch (error) {
      console.error("Sync failed:", error);
      message.error("Sync failed");
    } finally {
      setSyncing(false);
    }
  };

  const columns = [
    {
      title: "ETF",
      dataIndex: "stock",
      key: "stock",
      inputType: "select",
      required: true,
      width: "12em",
      align: "left",
      options: stocks.map((s) => ({ value: s.id, label: s.name })),
      render: (_, record) => record.stock_name || "",
      sorter: createStringSorter("stock_name"),
      showSorterTooltip: false,
    },
    {
      title: "Country",
      dataIndex: "country",
      key: "country",
      inputType: "input",
      required: true,
      width: "12em",
      align: "left",
      sorter: createStringSorter("country"),
      showSorterTooltip: false,
    },
    {
      title: "%",
      dataIndex: "percentage",
      key: "percentage",
      inputType: "number",
      required: true,
      width: "8em",
      align: "right",
      suffix: "%",
      sorter: createNumberSorter("percentage"),
      showSorterTooltip: false,
      render: (value) => (value ? formatNumber(value, 2) + " %" : ""),
    },
  ];

  return (
    <div>
      <h1>ETF Country Allocations</h1>
      <div style={{ marginBottom: 16, display: "flex", alignItems: "center", gap: 8 }}>
        <Select
          allowClear
          placeholder="All ETFs"
          style={{ width: 200 }}
          value={syncStockId}
          onChange={(val) => setSyncStockId(val)}
          options={stocks.map((s) => ({
            value: s.id,
            label: `${s.name}${s.last_etf_sync ? ` (${dayjs(s.last_etf_sync).format("DD.MM.YYYY")})` : ""}`,
          }))}
        />
        <Select
          style={{ width: 140 }}
          value={syncSource}
          onChange={(val) => setSyncSource(val)}
          options={sources.map((s) => ({ value: s.value, label: s.label }))}
        />
        <Button
          icon={<SyncIcon sx={{ fontSize: 16 }} />}
          loading={syncing}
          onClick={handleSync}
        >
          Sync
        </Button>
      </div>
      {(() => {
        const synced = stocks.filter((s) => s.last_etf_sync).map((s) => s.last_etf_sync);
        const latest = synced.length ? synced.sort().reverse()[0] : null;
        return latest ? <p style={{ color: "#888", fontSize: 12, marginTop: -8 }}>Last sync {dayjs(latest).fromNow()}</p> : null;
      })()}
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
        />
      </div>
    </div>
  );
}
