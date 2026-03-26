import React, { useState, useCallback, useEffect, useMemo } from "react";
import axiosService from "../../helpers/axios";
import { Table, Tabs, Spin, Button, Select, Switch, Tooltip, InputNumber, message } from "antd";
import SyncIcon from "@mui/icons-material/Sync";
import ArrowDropUpIcon from "@mui/icons-material/ArrowDropUp";
import ArrowDropDownIcon from "@mui/icons-material/ArrowDropDown";
import PieChartIcon from "@mui/icons-material/PieChart";
import ScaleIcon from "@mui/icons-material/TuneOutlined";
import { useUserFilter } from "../../hooks/userFilterContext";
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

  // --- Scale panel state & logic ---
  const [scaleOpen, setScaleOpen] = useState(false);
  const [scaleTarget, setScaleTarget] = useState(null);
  const [scaleRows, setScaleRows] = useState([]);
  const [scaleSaving, setScaleSaving] = useState(false);

  const openScale = useCallback(async () => {
    try {
      const res = await axiosService.get("nala/api/stock-templates/", {
        params: { user_ids: userIdsParam.replace("user_ids=", "") },
      });
      const templates = res.data;
      const total = templates.reduce((s, t) => s + Number(t.value || 0), 0);
      setScaleRows(
        templates.map((t) => ({
          id: t.id,
          stock: t.stock,
          stock_name: t.stock_name || t.stock_ticker || "",
          originalValue: Number(t.value || 0),
          percentage: total ? (Number(t.value || 0) / total) * 100 : 0,
        })),
      );
      setScaleTarget(Math.round(total));
      setScaleOpen(true);
    } catch (error) {
      console.error("Failed to fetch templates:", error);
      message.error("Failed to load saving plan");
    }
  }, [userIdsParam]);

  const scaleTotal = useMemo(
    () => scaleRows.reduce((s, r) => s + r.percentage, 0),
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
        axiosService.patch(`nala/api/stock-templates/${r.id}/`, {
          value: r.newValue.toFixed(2),
        }),
      );
      await Promise.all(updates);
      message.success("Saving plan scaled successfully");
    } catch (error) {
      console.error("Scale save failed:", error);
      message.error("Failed to save scaled values");
    } finally {
      setScaleSaving(false);
    }
  }, [computedScaleRows]);

  // Compute ETF allocation from saving plan only (not existing portfolio)
  const scaledAllocation = useMemo(() => {
    if (!scaleOpen || !computedScaleRows.length || !countries.length) return null;

    // Build ETF allocation maps from current data
    const stockCountryPcts = {};
    const countryCodeMap = {};
    countries.forEach((c) => {
      countryCodeMap[c.country] = c.code;
      (c.stocks || []).forEach((s) => {
        if (!stockCountryPcts[s.name]) stockCountryPcts[s.name] = {};
        stockCountryPcts[s.name][c.country] = s.percentage;
      });
    });

    const countryToContinent = {};
    continents.forEach((cont) => {
      (cont.countries || []).forEach((cc) => {
        countryToContinent[cc.name] = cont.continent;
      });
    });

    const stockSectorPcts = {};
    sectors.forEach((s) => {
      (s.stocks || []).forEach((st) => {
        if (!stockSectorPcts[st.name]) stockSectorPcts[st.name] = {};
        stockSectorPcts[st.name][s.sector] = st.percentage;
      });
    });

    // Build stock values from saving plan only
    const planStockValues = {};
    computedScaleRows.forEach((r) => {
      planStockValues[r.stock_name] = (planStockValues[r.stock_name] || 0) + (r.newValue || 0);
    });
    const planTotal = Object.values(planStockValues).reduce((s, v) => s + v, 0);
    if (!planTotal) return null;

    // Compute country allocations — normalize by covered weight to handle assets with no allocation data
    const newCountryPcts = {};
    let countryCoveredWeight = 0;
    for (const [stockName, value] of Object.entries(planStockValues)) {
      const weight = value / planTotal;
      const cPcts = stockCountryPcts[stockName];
      if (!cPcts) continue;
      countryCoveredWeight += weight;
      for (const [country, pct] of Object.entries(cPcts)) {
        newCountryPcts[country] = (newCountryPcts[country] || 0) + pct * weight;
      }
    }
    // Normalize so percentages sum to 100% across covered assets
    const countryNorm = countryCoveredWeight > 0 ? countryCoveredWeight : 1;
    const scaledCountries = Object.entries(newCountryPcts)
      .map(([country, percentage]) => ({ country, percentage: percentage / countryNorm, code: countryCodeMap[country] }))
      .sort((a, b) => b.percentage - a.percentage);

    // Continent allocations
    const newContinentPcts = {};
    for (const [country, pct] of Object.entries(newCountryPcts)) {
      const cont = countryToContinent[country];
      if (cont) newContinentPcts[cont] = (newContinentPcts[cont] || 0) + pct;
    }
    const scaledContinents = Object.entries(newContinentPcts)
      .map(([continent, percentage]) => ({ continent, percentage: percentage / countryNorm }))
      .sort((a, b) => b.percentage - a.percentage);

    // Sector allocations — same normalization
    const newSectorPcts = {};
    let sectorCoveredWeight = 0;
    for (const [stockName, value] of Object.entries(planStockValues)) {
      const weight = value / planTotal;
      const sPcts = stockSectorPcts[stockName];
      if (!sPcts) continue;
      sectorCoveredWeight += weight;
      for (const [sector, pct] of Object.entries(sPcts)) {
        newSectorPcts[sector] = (newSectorPcts[sector] || 0) + pct * weight;
      }
    }
    const sectorNorm = sectorCoveredWeight > 0 ? sectorCoveredWeight : 1;
    const scaledSectors = Object.entries(newSectorPcts)
      .map(([sector, percentage]) => ({ sector, percentage: percentage / sectorNorm }))
      .sort((a, b) => b.percentage - a.percentage);

    return { countries: scaledCountries, continents: scaledContinents, sectors: scaledSectors };
  }, [scaleOpen, computedScaleRows, countries, continents, sectors]);

  // Use scaled data for sim columns when scale panel is open
  const effectiveShowSim = scaleOpen ? !!scaledAllocation : showSim;
  const effectiveSimCountries = scaleOpen ? scaledAllocation?.countries : simCountries;
  const effectiveSimContinents = scaleOpen ? scaledAllocation?.continents : simContinents;
  const effectiveSimSectors = scaleOpen ? scaledAllocation?.sectors : simSectors;

  const simCol = {
    title: "Sim %",
    dataIndex: "sim_percentage",
    key: "sim_percentage",
    width: "6em",
    align: "right",
    sorter: (a, b) => (a.sim_percentage || 0) - (b.sim_percentage || 0),
    showSorterTooltip: false,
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

  const countryData = effectiveShowSim ? mergeWithSim(countries, effectiveSimCountries, "country") : countries;
  const continentData = effectiveShowSim ? mergeWithSim(continents, effectiveSimContinents, "continent", "countries") : continents;
  const sectorData = effectiveShowSim ? mergeWithSim(sectors, effectiveSimSectors, "sector") : sectors;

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
      title: "%",
      dataIndex: "percentage",
      key: "percentage",
      width: "6em",
      align: "right",
      sorter: (a, b) => (a.percentage || 0) - (b.percentage || 0),
      showSorterTooltip: false,
      render: (value, record) => {
        if (!value) return "";
        const text = formatNumber(value, 2) + " %";
        if (!record.stocks || record.stocks.length === 0) return text;
        return withTooltip(text, stockTooltip(record.stocks));
      },
    },
    ...(effectiveShowSim ? [simCol, makeDiffCol(countryData)] : []),
  ];

  const continentColumns = [
    {
      title: "Continent",
      dataIndex: "continent",
      key: "continent",
      width: "8em",
      align: "left",
    },
    {
      title: "%",
      dataIndex: "percentage",
      key: "percentage",
      width: "6em",
      align: "right",
      sorter: (a, b) => (a.percentage || 0) - (b.percentage || 0),
      showSorterTooltip: false,
      render: (value, record) => {
        if (!value) return "";
        const text = formatNumber(value, 2) + " %";
        if (!record.countries || record.countries.length === 0) return text;
        return withTooltip(text, countryTooltip(record.countries));
      },
    },
    ...(effectiveShowSim ? [simCol, makeDiffCol(continentData)] : []),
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
      title: "%",
      dataIndex: "percentage",
      key: "percentage",
      width: "6em",
      align: "right",
      sorter: (a, b) => (a.percentage || 0) - (b.percentage || 0),
      showSorterTooltip: false,
      render: (value, record) => {
        if (!value) return "";
        const text = formatNumber(value, 2) + " %";
        if (!record.stocks || record.stocks.length === 0) return text;
        return withTooltip(text, stockTooltip(record.stocks));
      },
    },
    ...(effectiveShowSim ? [simCol, makeDiffCol(sectorData)] : []),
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
        <Button
          icon={<ScaleIcon sx={{ fontSize: 18 }} />}
          onClick={scaleOpen ? () => setScaleOpen(false) : openScale}
          type={scaleOpen ? "primary" : "default"}
        >
          Scale
        </Button>
      </div>
      {hasVirtual && !scaleOpen && (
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
      <div style={{ display: "flex", gap: 24 }}>
        <div style={{ flex: 1 }}>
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
        {scaleOpen && (
          <div
            style={{
              width: 380,
              flexShrink: 0,
              borderLeft: "1px solid #f0f0f0",
              paddingLeft: 24,
            }}
          >
            <h3>Scale Saving Plan</h3>
            <div style={{ marginBottom: 16 }}>
              <span style={{ marginRight: 8 }}>Target total (€):</span>
              <InputNumber
                value={scaleTarget}
                onChange={setScaleTarget}
                min={0}
                step={100}
                style={{ width: 140 }}
                formatter={(v) =>
                  v?.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")
                }
                parser={(v) => v?.replace(/\./g, "")}
              />
            </div>
            <Table
              dataSource={computedScaleRows}
              columns={[
                {
                  title: "Assets",
                  dataIndex: "stock_name",
                  key: "stock_name",
                  ellipsis: true,
                },
                {
                  title: "%",
                  dataIndex: "percentage",
                  key: "percentage",
                  align: "right",
                  width: 90,
                  render: (val, record) => (
                    <InputNumber
                      size="small"
                      min={0}
                      max={100}
                      step={1}
                      precision={2}
                      value={val}
                      onChange={(v) =>
                        handleScalePercentageChange(record.id, v)
                      }
                      suffix="%"
                      style={{ width: 80 }}
                      className="input-align-right"
                      controls={false}
                    />
                  ),
                },
                {
                  title: "Value (€)",
                  dataIndex: "newValue",
                  key: "newValue",
                  align: "right",
                  width: 100,
                  render: (v) =>
                    v != null ? "€ " + formatNumber(v, 2) : "",
                },
              ]}
              rowKey="id"
              pagination={false}
              size="small"
              summary={() => (
                <Table.Summary.Row
                  style={{
                    backgroundColor: "#fafafa",
                    fontWeight: "bold",
                  }}
                >
                  <Table.Summary.Cell index={0}>Total</Table.Summary.Cell>
                  <Table.Summary.Cell index={1} align="right">
                    {formatNumber(scaleTotal, 2)} %
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={2} align="right">
                    {"€ " +
                      formatNumber(
                        computedScaleRows.reduce(
                          (s, r) => s + (r.newValue || 0),
                          0,
                        ),
                        2,
                      )}
                  </Table.Summary.Cell>
                </Table.Summary.Row>
              )}
            />
            <div
              style={{
                marginTop: 16,
                display: "flex",
                gap: 8,
                justifyContent: "flex-end",
              }}
            >
              <Button onClick={() => setScaleOpen(false)}>Cancel</Button>
              <Button
                type="primary"
                loading={scaleSaving}
                onClick={handleScaleSave}
                disabled={!scaleTarget || scaleTotal === 0}
              >
                Save
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
