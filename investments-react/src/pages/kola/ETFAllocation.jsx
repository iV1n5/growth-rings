import React, { useState, useCallback, useEffect } from "react";
import axiosService from "../../helpers/axios";
import { Table, Tabs, Spin, Button, Select, Switch, Tooltip, message } from "antd";
import SyncIcon from "@mui/icons-material/Sync";
import ArrowDropUpIcon from "@mui/icons-material/ArrowDropUp";
import ArrowDropDownIcon from "@mui/icons-material/ArrowDropDown";
import PieChartIcon from "@mui/icons-material/PieChart";
import { useUserFilter } from "../../hooks/userFilterContext";
import { PieChart } from "@mui/x-charts";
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

const tooltipTable = (items, columns) => (
  <table style={{ fontSize: 12, borderCollapse: "collapse", width: "100%" }}>
    <thead>
      <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.3)" }}>
        {columns.map((col, i) => (
          <th key={i} style={{ textAlign: col.align || "left", padding: "2px 6px", fontWeight: 500 }}>
            {col.title}
          </th>
        ))}
      </tr>
    </thead>
    <tbody>
      {items.map((item, i) => (
        <tr key={i}>
          {columns.map((col, j) => (
            <td key={j} style={{ textAlign: col.align || "left", padding: "2px 6px", whiteSpace: "nowrap" }}>
              {col.render(item)}
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  </table>
);

const stockTooltip = (items) =>
  tooltipTable(items, [
    { title: "Asset", render: (s) => s.name },
    { title: "Portfolio", align: "right", render: (s) => formatNumber(s.weight, 1) + " %" },
    { title: "Weight", align: "right", render: (s) => formatNumber(s.percentage, 2) + " %" },
  ]);

const countryTooltip = (items) =>
  tooltipTable(items, [
    { title: "Country", render: (c) => c.name },
    { title: "Weighted", align: "right", render: (c) => formatNumber(c.percentage, 2) + " %" },
  ]);

const withTooltip = (text, content) => (
  <Tooltip title={content}>
    <span style={{ cursor: "help", borderBottom: "1px dotted #999" }}>{text}</span>
  </Tooltip>
);

// Merge real and simulated data by key field
const mergeWithSim = (real, sim, keyField, detailField = "stocks") => {
  const simMap = {};
  (sim || []).forEach((item) => {
    simMap[item[keyField]] = { percentage: item.percentage, details: item[detailField] };
  });
  // Start with all real entries
  const merged = real.map((item) => ({
    ...item,
    sim_percentage: simMap[item[keyField]]?.percentage ?? null,
    sim_details: simMap[item[keyField]]?.details ?? null,
  }));
  // Add entries only in sim (new from virtual movements)
  const realKeys = new Set(real.map((item) => item[keyField]));
  (sim || []).forEach((item) => {
    if (!realKeys.has(item[keyField])) {
      merged.push({ ...item, percentage: 0, sim_percentage: item.percentage, sim_details: item[detailField] });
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
  const [showSim, setShowSim] = useState(false);
  const [syncStockId, setSyncStockId] = useState(null);
  const [syncSource, setSyncSource] = useState("justetf");

  const { userIdsParam } = useUserFilter();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [allocationRes, stocksRes, sourcesRes] = await Promise.all([
        axiosService.get(`nala/api/etf-allocation/?${userIdsParam}`),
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
  }, [userIdsParam]);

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
    render: (value, record) => {
      if (value == null) return "";
      const text = formatNumber(value, 2) + " %";
      if (!record.sim_details || record.sim_details.length === 0) return text;
      const content = record.sim_details[0]?.weight != null
        ? stockTooltip(record.sim_details)
        : countryTooltip(record.sim_details);
      return withTooltip(text, content);
    },
  };

  const makeDiffCol = (data) => {
    const maxDiff = data.reduce((max, r) => {
      if (r.sim_percentage == null) return max;
      return Math.max(max, Math.abs(r.sim_percentage - (r.percentage || 0)));
    }, 0);

    return {
      title: "+/−",
      key: "diff",
      width: "5em",
      align: "right",
      onCell: (record) => {
        if (record.sim_percentage == null || maxDiff === 0) return {};
        const diff = record.sim_percentage - (record.percentage || 0);
        const diffAbs = Math.abs(diff);
        const intensity = diffAbs / maxDiff;
        const alpha = Math.round(intensity * 40) / 100;
        const color = diff > 0.005 ? `rgba(63, 134, 0, ${alpha})` : diff < -0.005 ? `rgba(207, 19, 34, ${alpha})` : undefined;
        return color ? { style: { backgroundColor: color } } : {};
      },
      render: (_, record) => {
        if (record.sim_percentage == null) return "";
        const diff = record.sim_percentage - (record.percentage || 0);
        const diffAbs = Math.abs(diff);
        if (diff > 0.005) {
          return (
            <span style={{ color: "#3f8600", whiteSpace: "nowrap" }}>
              <ArrowDropUpIcon sx={{ fontSize: 16, verticalAlign: "middle", marginBottom: "1px" }} />
              {formatNumber(diffAbs, 2)}
            </span>
          );
        }
        if (diff < -0.005) {
          return (
            <span style={{ color: "#cf1322", whiteSpace: "nowrap" }}>
              <ArrowDropDownIcon sx={{ fontSize: 16, verticalAlign: "middle", marginBottom: "1px" }} />
              {formatNumber(diffAbs, 2)}
            </span>
          );
        }
        return "";
      },
    };
  };

  const countryData = showSim ? mergeWithSim(countries, simCountries, "country") : countries;
  const continentData = showSim ? mergeWithSim(continents, simContinents, "continent", "countries") : continents;
  const sectorData = showSim ? mergeWithSim(sectors, simSectors, "sector") : sectors;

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
      title: showSim ? "Real %" : "%",
      dataIndex: "percentage",
      key: "percentage",
      width: "5em",
      align: "right",
      render: (value, record) => {
        if (!value) return "";
        const text = formatNumber(value, 2) + " %";
        if (!record.stocks || record.stocks.length === 0) return text;
        return withTooltip(text, stockTooltip(record.stocks));
      },
    },
    ...(showSim ? [simCol, makeDiffCol(countryData)] : []),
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
      title: showSim ? "Real %" : "%",
      dataIndex: "percentage",
      key: "percentage",
      width: "6em",
      align: "right",
      render: (value, record) => {
        if (!value) return "";
        const text = formatNumber(value, 2) + " %";
        if (!record.countries || record.countries.length === 0) return text;
        return withTooltip(text, countryTooltip(record.countries));
      },
    },
    ...(showSim ? [simCol, makeDiffCol(continentData)] : []),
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
      title: showSim ? "Real %" : "%",
      dataIndex: "percentage",
      key: "percentage",
      width: "6em",
      align: "right",
      render: (value, record) => {
        if (!value) return "";
        const text = formatNumber(value, 2) + " %";
        if (!record.stocks || record.stocks.length === 0) return text;
        return withTooltip(text, stockTooltip(record.stocks));
      },
    },
    ...(showSim ? [simCol, makeDiffCol(sectorData)] : []),
  ];

  return (
    <div>
      <h1><PieChartIcon sx={{ fontSize: 28, verticalAlign: "middle", mr: 1, mb: "2px" }} /> ETF Allocation</h1>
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
      {hasVirtual && (
        <div style={{ marginBottom: 16, display: "flex", alignItems: "center", gap: 8 }}>
          <Switch
            checked={showSim}
            onChange={(checked) => setShowSim(checked)}
            size="small"
          />
          <span style={{ fontSize: 13, color: "#888" }}>Compare with virtual</span>
        </div>
      )}
      {lastSync && (
        <p style={{ color: "#888", fontSize: 12, marginTop: -8 }}>
          Last sync {dayjs(lastSync).fromNow()}
        </p>
      )}
      <Spin spinning={loading}>
        <Tabs
          defaultActiveKey="geography"
          items={[
            {
              key: "geography",
              label: "Geography",
              children: (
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
                  {continentData.length > 0 && (
                    <div>
                      <PieChart
                        series={[
                          {
                            data: continentData.map((c, i) => ({
                              id: i,
                              value: c.percentage || 0,
                              label: c.continent,
                            })),
                            innerRadius: 40,
                            outerRadius: 100,
                            paddingAngle: 1,
                            cornerRadius: 3,
                            highlightScope: { fade: "global", highlight: "item" },
                            valueFormatter: (v) => `${formatNumber(v.value, 2)} %`,
                            arcLabel: (item) => item.label === "North America" ? "NA" : item.label,
                            arcLabelMinAngle: 30,
                            arcLabelRadius: "70%",
                          },
                        ]}
                        width={340}
                        height={280}
                        margin={{ top: 40, bottom: 40, left: 40, right: 40 }}
                        hideLegend
                        sx={{
                          "& .MuiChartsArcLabel-root": { fontSize: 11, fill: "#fff", fontWeight: 500 },
                        }}
                      />
                    </div>
                  )}
                </div>
              ),
            },
            {
              key: "sectors",
              label: "Sectors",
              children: (
                <div style={{ display: "inline-block" }}>
                  <Table
                    dataSource={sectorData}
                    columns={sectorColumns}
                    rowKey="sector"
                    size="small"
                    pagination={false}
                  />
                </div>
              ),
            },
          ]}
        />
      </Spin>
    </div>
  );
}
