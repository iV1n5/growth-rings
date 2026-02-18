import React, { useState, useCallback, useEffect } from "react";
import axiosService from "../../helpers/axios";
import { Table, Spin, Button, Select, message } from "antd";
import SyncIcon from "@mui/icons-material/Sync";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";

dayjs.extend(relativeTime);

const formatNumber = (value, decimals = 2) => {
  if (!value && value !== 0) return "";
  return Number(value).toLocaleString("it-IT", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
};

const countryCodeToFlag = (code) => {
  if (!code) return "";
  return String.fromCodePoint(
    ...[...code.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65),
  );
};

export default function ETFAllocation() {
  const [countries, setCountries] = useState([]);
  const [continents, setContinents] = useState([]);
  const [sectors, setSectors] = useState([]);
  const [stocks, setStocks] = useState([]);
  const [sources, setSources] = useState([]);
  const [lastSync, setLastSync] = useState(null);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncStockId, setSyncStockId] = useState(null);
  const [syncSource, setSyncSource] = useState("justetf");

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [allocationRes, stocksRes, sourcesRes] = await Promise.all([
        axiosService.get("nala/api/etf-allocation/"),
        axiosService.get("nala/api/stocks/"),
        axiosService.get("nala/api/sync-etf-allocations/"),
      ]);
      setCountries(allocationRes.data.countries || []);
      setContinents(allocationRes.data.continents || []);
      setSectors(allocationRes.data.sectors || []);
      setLastSync(allocationRes.data.last_sync || null);
      setStocks(stocksRes.data.filter((s) => s.stock_type === "ETF"));
      setSources(sourcesRes.data);
    } catch (error) {
      console.error("Failed to fetch data:", error);
    } finally {
      setLoading(false);
    }
  }, []);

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

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const countryColumns = [
    {
      title: "Country",
      dataIndex: "country",
      key: "country",
      width: "10em",
      align: "left",
      render: (value, record) => (
        <span>
          <span style={{ marginRight: 6 }}>{record.code ? countryCodeToFlag(record.code) : "🏴"}</span>
          {value}
        </span>
      ),
    },
    {
      title: "Weighted %",
      dataIndex: "percentage",
      key: "percentage",
      width: "8em",
      align: "right",
      render: (value) => (value ? formatNumber(value, 2) + " %" : ""),
    },
  ];

  const continentColumns = [
    {
      title: "Continent",
      dataIndex: "continent",
      key: "continent",
      width: "10em",
      align: "left",
    },
    {
      title: "Weighted %",
      dataIndex: "percentage",
      key: "percentage",
      width: "8em",
      align: "right",
      render: (value) => (value ? formatNumber(value, 2) + " %" : ""),
    },
  ];

  const sectorColumns = [
    {
      title: "Sector",
      dataIndex: "sector",
      key: "sector",
      width: "14em",
      align: "left",
    },
    {
      title: "Weighted %",
      dataIndex: "percentage",
      key: "percentage",
      width: "8em",
      align: "right",
      render: (value) => (value ? formatNumber(value, 2) + " %" : ""),
    },
  ];

  return (
    <div>
      <h1>ETF Allocation</h1>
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
      {lastSync && (
        <p style={{ color: "#888", fontSize: 12, marginTop: -8 }}>
          Last sync {dayjs(lastSync).fromNow()}
        </p>
      )}
      <Spin spinning={loading}>
        <div style={{ display: "flex", gap: 48, flexWrap: "wrap" }}>
          <div>
            <h3>Countries</h3>
            <Table
              dataSource={countries}
              columns={countryColumns}
              rowKey="country"
              size="small"
              pagination={false}
            />
          </div>
          <div>
            <h3>Continents</h3>
            <Table
              dataSource={continents}
              columns={continentColumns}
              rowKey="continent"
              size="small"
              pagination={false}
            />
          </div>
          <div>
            <h3>Sectors</h3>
            <Table
              dataSource={sectors}
              columns={sectorColumns}
              rowKey="sector"
              size="small"
              pagination={false}
            />
          </div>
        </div>
      </Spin>
    </div>
  );
}
