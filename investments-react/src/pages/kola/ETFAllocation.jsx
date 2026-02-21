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

// Merge real and simulated data by key field
const mergeWithSim = (real, sim, keyField) => {
  const simMap = {};
  (sim || []).forEach((item) => { simMap[item[keyField]] = item.percentage; });
  // Start with all real entries
  const merged = real.map((item) => ({
    ...item,
    sim_percentage: simMap[item[keyField]] ?? null,
  }));
  // Add entries only in sim (new from virtual movements)
  const realKeys = new Set(real.map((item) => item[keyField]));
  (sim || []).forEach((item) => {
    if (!realKeys.has(item[keyField])) {
      merged.push({ ...item, percentage: 0, sim_percentage: item.percentage });
    }
  });
  return merged;
};

export default function ETFAllocation() {
  const [countries, setCountries] = useState([]);
  const [continents, setContinents] = useState([]);
  const [sectors, setSectors] = useState([]);
  const [simCountries, setSimCountries] = useState(null);
  const [simContinents, setSimContinents] = useState(null);
  const [simSectors, setSimSectors] = useState(null);
  const [hasVirtual, setHasVirtual] = useState(false);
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
      setHasVirtual(!!allocationRes.data.has_virtual);
      setSimCountries(allocationRes.data.sim_countries || null);
      setSimContinents(allocationRes.data.sim_continents || null);
      setSimSectors(allocationRes.data.sim_sectors || null);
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

  const simCol = {
    title: "Sim %",
    dataIndex: "sim_percentage",
    key: "sim_percentage",
    width: "6em",
    align: "right",
    render: (value) => (value != null ? formatNumber(value, 2) + " %" : ""),
  };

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
      title: hasVirtual ? "Real %" : "Weighted %",
      dataIndex: "percentage",
      key: "percentage",
      width: "5em",
      align: "right",
      render: (value) => (value ? formatNumber(value, 2) + " %" : ""),
    },
    ...(hasVirtual ? [simCol] : []),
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
      title: hasVirtual ? "Real %" : "Weighted %",
      dataIndex: "percentage",
      key: "percentage",
      width: "6em",
      align: "right",
      render: (value) => (value ? formatNumber(value, 2) + " %" : ""),
    },
    ...(hasVirtual ? [simCol] : []),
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
      title: hasVirtual ? "Real %" : "Weighted %",
      dataIndex: "percentage",
      key: "percentage",
      width: "6em",
      align: "right",
      render: (value) => (value ? formatNumber(value, 2) + " %" : ""),
    },
    ...(hasVirtual ? [simCol] : []),
  ];

  const countryData = hasVirtual ? mergeWithSim(countries, simCountries, "country") : countries;
  const continentData = hasVirtual ? mergeWithSim(continents, simContinents, "continent") : continents;
  const sectorData = hasVirtual ? mergeWithSim(sectors, simSectors, "sector") : sectors;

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
              dataSource={countryData}
              columns={countryColumns}
              rowKey="country"
              size="small"
              pagination={false}
            />
          </div>
          <div>
            <h3>Continents</h3>
            <Table
              dataSource={continentData}
              columns={continentColumns}
              rowKey="continent"
              size="small"
              pagination={false}
            />
          </div>
          <div>
            <h3>Sectors</h3>
            <Table
              dataSource={sectorData}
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
