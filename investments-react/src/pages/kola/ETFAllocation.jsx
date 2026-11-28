import React, { useState, useCallback, useEffect, useMemo, useRef } from "react";
import axiosService from "../../helpers/axios";
import { Table, Tabs, Spin, Button, Select, Segmented, Tooltip, InputNumber, Tag, Slider, Checkbox, message } from "antd";
import SyncIcon from "@mui/icons-material/Sync";
import ArrowDropUpIcon from "@mui/icons-material/ArrowDropUp";
import ArrowDropDownIcon from "@mui/icons-material/ArrowDropDown";
import PieChartIcon from "@mui/icons-material/PieChart";
import { LockOutlined, UnlockOutlined } from "@ant-design/icons";
import { useUserFilter } from "../../hooks/userFilterContext";
import { usePrivacy } from "../../hooks/privacyContext";
import { roundDecimal, useMovementValueDerivation } from "../../hooks/useMovementValueDerivation";
import { EditableTable } from "../../components/tables";
import AssetDistributionBar, { DISTRIBUTION_COLORS } from "../../components/layout/AssetDistributionBar";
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

// The page remembers its mode (and the last saving-plan user) in this browser;
// the Scale form itself is saved per plan user on the backend (UserPreference)
const MODE_STORAGE_KEY = "etfAllocation.mode";
const SCALE_USER_STORAGE_KEY = "etfAllocation.scaleUserId";
const SCALE_DRAFT_VERSION = 1;
const scaleDraftUrl = (userId) => `nala/api/preferences/etf-scale-draft-${userId}/`;
const buildScaleDraft = (rows, n, planOnly) => ({
  version: SCALE_DRAFT_VERSION,
  n,
  planOnly,
  rows: Object.fromEntries(rows.map((r) => [r.id, { value: r.value, locked: r.locked }])),
});

const readStorage = (key) => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};
const writeStorage = (key, value) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // storage unavailable (private mode, quota): just don't remember
  }
};

const euroInputFormatter = (v) => {
  if (v === undefined || v === null || v === "") return "";
  const [int, dec] = String(v).split(".");
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + (dec !== undefined ? `,${dec}` : "");
};
const euroInputParser = (v) => (v || "").replace(/\./g, "").replace(",", ".");

// Split an integer `amount` across `weights` proportionally, as integers that add up
// exactly to `amount` (largest remainder). All-zero weights → equal split.
const distributeInteger = (amount, weights) => {
  const n = weights.length;
  if (!n || amount <= 0) return weights.map(() => 0);
  let w = weights.map((x) => Math.max(0, x || 0));
  let sum = w.reduce((a, b) => a + b, 0);
  if (sum <= 0) {
    w = w.map(() => 1);
    sum = n;
  }
  const raw = w.map((x) => (x / sum) * amount);
  const result = raw.map(Math.floor);
  const rest = amount - result.reduce((a, b) => a + b, 0);
  raw
    .map((r, i) => [r - result[i], i])
    .sort((a, b) => b[0] - a[0])
    .slice(0, rest)
    .forEach(([, i]) => {
      result[i] += 1;
    });
  return result;
};

// Saving-plan rows hold integer € amounts that always add up to `target`.
// Locked rows keep their amount; the other unlocked rows absorb the difference,
// in proportion to their current amounts. Optionally sets row `editedId` first.
const rebalanceScaleRows = (rows, target, editedId = null, editedValue = 0) => {
  const lockedSum = rows
    .filter((r) => r.locked && r.id !== editedId)
    .reduce((sum, r) => sum + r.value, 0);
  const free = rows.filter((r) => !r.locked && r.id !== editedId);
  const available = Math.max(0, target - lockedSum);
  const values = {};
  let remaining = available;
  if (editedId != null) {
    // With no other unlocked row to absorb the difference, the edited row takes what is left
    const edited = free.length
      ? Math.min(Math.max(0, Math.round(editedValue || 0)), available)
      : available;
    values[editedId] = edited;
    remaining = available - edited;
  }
  distributeInteger(remaining, free.map((r) => r.value)).forEach((v, i) => {
    values[free[i].id] = v;
  });
  return rows.map((r) => (r.id in values ? { ...r, value: values[r.id] } : r));
};

// InputNumber that applies its value shortly after the user stops typing (or
// pressing ↑/↓), and immediately on Enter / blur. `onEditStart` / `onEditEnd`
// bracket one editing session so the caller can compute every intermediate
// value from the same starting point.
function CommitInputNumber({ value, onCommit, onEditStart, onEditEnd, delay = 250, ...props }) {
  const [draft, setDraft] = useState(undefined);
  const draftRef = useRef(undefined);
  const lastCommitted = useRef(undefined);
  const editing = useRef(false);
  const timer = useRef(null);
  // Always call the latest callbacks, even from a pending timer
  const callbacks = useRef({});
  callbacks.current = { onCommit, onEditStart, onEditEnd };

  useEffect(() => () => clearTimeout(timer.current), []);

  const commit = (v) => {
    if (v === undefined || v === lastCommitted.current) return;
    lastCommitted.current = v;
    callbacks.current.onCommit(v ?? 0);
  };

  const handleChange = (v) => {
    if (!editing.current) {
      editing.current = true;
      lastCommitted.current = undefined;
      callbacks.current.onEditStart?.();
    }
    draftRef.current = v;
    setDraft(v);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => commit(v), delay);
  };

  const finish = () => {
    clearTimeout(timer.current);
    const next = draftRef.current;
    draftRef.current = undefined;
    setDraft(undefined);
    if (next !== undefined && next !== value) commit(next);
    if (editing.current) {
      editing.current = false;
      callbacks.current.onEditEnd?.();
    }
  };

  return (
    <InputNumber
      {...props}
      value={draft === undefined ? value : draft}
      onChange={handleChange}
      onBlur={finish}
      onPressEnter={finish}
    />
  );
}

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
  const [assets, setAssets] = useState([]);
  const [simAssets, setSimAssets] = useState(null);
  const [hasVirtual, setHasVirtual] = useState(false);
  const [allStocks, setAllStocks] = useState([]);
  const [platforms, setPlatforms] = useState([]);
  const [sources, setSources] = useState([]);
  const [virtualMovements, setVirtualMovements] = useState([]);
  const [virtualLoading, setVirtualLoading] = useState(false);
  const [lastSync, setLastSync] = useState(null);
  const [loading, setLoading] = useState(false);
  // Scale works on one user at a time: while it is open the whole allocation follows that user
  const [scaleOpen, setScaleOpen] = useState(false);
  const [scaleUserId, setScaleUserId] = useState(null);
  const [syncing, setSyncing] = useState(false);
  // What the "Sim %" side shows: nothing, the virtual movements, or N recurring purchases
  const [mode, setMode] = useState("current");
  const [syncStockId, setSyncStockId] = useState(null);
  const [syncSource, setSyncSource] = useState("justetf");

  const { userIdsParam, effectiveUserIds, selectedUserIds, currentUserId, users: allUsers, loaded: usersLoaded } = useUserFilter();
  const userIdsCsv = effectiveUserIds.join(",");
  const { formatMoney } = usePrivacy();
  const { computeDerived, resetEditOrder } = useMovementValueDerivation();

  const allocationUserIdsParam =
    scaleOpen && scaleUserId ? `user_ids=${scaleUserId}` : userIdsParam;

  const fetchAllocation = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await axiosService.get(`nala/api/etf-allocation/?${allocationUserIdsParam}`);
      setCountries(data.countries || []);
      setContinents(data.continents || []);
      setSectors(data.sectors || []);
      setLastSync(data.last_sync || null);
      setHasVirtual(!!data.has_virtual);
      setSimCountries(data.sim_countries || null);
      setSimContinents(data.sim_continents || null);
      setSimSectors(data.sim_sectors || null);
      setAssets(data.assets || []);
      setSimAssets(data.sim_assets || null);
    } catch (error) {
      console.error("Failed to fetch allocation:", error);
    } finally {
      setLoading(false);
    }
  }, [allocationUserIdsParam]);

  const fetchStocks = useCallback(async () => {
    try {
      const { data } = await axiosService.get("nala/api/stocks/");
      setAllStocks(data);
    } catch (error) {
      console.error("Failed to fetch stocks:", error);
    }
  }, []);

  const fetchVirtualMovements = useCallback(async () => {
    setVirtualLoading(true);
    try {
      const { data } = await axiosService.get("nala/api/movements/", {
        params: { user_ids: userIdsCsv, virtual: "true" },
      });
      setVirtualMovements(data);
    } catch (error) {
      console.error("Failed to fetch virtual movements:", error);
    } finally {
      setVirtualLoading(false);
    }
  }, [userIdsCsv]);

  useEffect(() => {
    fetchStocks();
    Promise.all([
      axiosService.get("nala/api/sync-etf-allocations/"),
      axiosService.get("nala/api/trading-platforms/"),
    ])
      .then(([sourcesRes, platformsRes]) => {
        setSources(sourcesRes.data);
        setPlatforms(platformsRes.data);
      })
      .catch((error) => console.error("Failed to fetch lookups:", error));
  }, [fetchStocks]);

  useEffect(() => {
    fetchAllocation();
  }, [fetchAllocation]);

  useEffect(() => {
    fetchVirtualMovements();
  }, [fetchVirtualMovements]);

  const etfStocks = useMemo(() => allStocks.filter((s) => s.stock_type === "ETF"), [allStocks]);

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
      fetchAllocation();
      fetchStocks();
    } catch (error) {
      console.error("Sync failed:", error);
      message.error("Sync failed");
    } finally {
      setSyncing(false);
    }
  };

  // --- Scale panel state & logic ---
  const [scaleTarget, setScaleTarget] = useState(null);
  const [scaleRows, setScaleRows] = useState([]);
  const [scaleSaving, setScaleSaving] = useState(false);

  const [scaleN, setScaleN] = useState(1);
  const [scalePlanOnly, setScalePlanOnly] = useState(false);

  // Scale draft persistence: which user's draft is loaded, the JSON last saved,
  // and the change waiting for the debounce
  const scaleDraftLoadedFor = useRef(null);
  const scaleDraftSaved = useRef(null);
  const scaleDraftPending = useRef(null);

  const flushScaleDraft = useCallback(() => {
    const pending = scaleDraftPending.current;
    scaleDraftPending.current = null;
    if (!pending || pending.json === scaleDraftSaved.current) return;
    scaleDraftSaved.current = pending.json;
    axiosService.put(pending.url, { value: pending.value }).catch((error) => {
      console.error("Failed to save the saving-plan draft:", error);
      scaleDraftSaved.current = null;
    });
  }, []);

  // Rows carry the saved template amount (`current`) and the draft amount (`value`);
  // the draft, if any, is restored from the backend
  const loadScaleTemplates = useCallback(async (userId) => {
    try {
      const [templatesRes, draftRes] = await Promise.all([
        axiosService.get("nala/api/stock-templates/", { params: { user_ids: String(userId) } }),
        axiosService.get(scaleDraftUrl(userId)).catch(() => null),
      ]);
      const saved = draftRes?.data?.value;
      const draft = saved?.version === SCALE_DRAFT_VERSION ? saved : null;
      const rows = templatesRes.data.map((t) => {
        const current = Math.round(Number(t.value || 0));
        const draftRow = draft?.rows?.[t.id];
        return {
          id: t.id,
          stock: t.stock,
          stock_name: t.stock_name || t.stock_ticker || "",
          platform_name: t.trading_platform_name || "",
          current,
          value: draftRow ? Math.max(0, Math.round(Number(draftRow.value) || 0)) : current,
          locked: draftRow ? !!draftRow.locked : false,
        };
      });
      const n = draft?.n ?? null;
      const planOnly = draft?.planOnly ?? null;
      setScaleRows(rows);
      setScaleTarget(rows.reduce((sum, r) => sum + r.value, 0));
      if (n != null) setScaleN(n);
      if (planOnly != null) setScalePlanOnly(planOnly);
      scaleDraftSaved.current = draft
        ? JSON.stringify(buildScaleDraft(rows, n ?? 1, !!planOnly))
        : null;
      scaleDraftLoadedFor.current = userId;
      return true;
    } catch (error) {
      console.error("Failed to fetch templates:", error);
      message.error("Failed to load saving plan");
      return false;
    }
  }, []);

  const openScale = useCallback(async () => {
    // The user picked in the global filter if exactly one, else the last one used here, else me
    const remembered = Number(readStorage(SCALE_USER_STORAGE_KEY));
    const userId =
      selectedUserIds.length === 1
        ? selectedUserIds[0]
        : allUsers.some((u) => u.id === remembered)
          ? remembered
          : currentUserId;
    if (!userId || !(await loadScaleTemplates(userId))) return false;
    setScaleUserId(userId);
    writeStorage(SCALE_USER_STORAGE_KEY, String(userId));
    setScaleOpen(true);
    return true;
  }, [selectedUserIds, allUsers, currentUserId, loadScaleTemplates]);

  const changeMode = useCallback(
    async (next) => {
      if (next === "recurring") {
        if (!(await openScale())) return;
      } else {
        flushScaleDraft();
        setScaleOpen(false);
      }
      setMode(next);
      writeStorage(MODE_STORAGE_KEY, next);
    },
    [openScale, flushScaleDraft],
  );

  // Back on the page: restore the mode left last time (once the users are known)
  const modeRestored = useRef(false);
  useEffect(() => {
    if (modeRestored.current || !usersLoaded) return;
    modeRestored.current = true;
    const saved = readStorage(MODE_STORAGE_KEY);
    if (saved === "virtual" || saved === "recurring") changeMode(saved);
  }, [usersLoaded, changeMode]);

  const changeScaleUser = useCallback(
    (userId) => {
      flushScaleDraft();
      setScaleUserId(userId);
      writeStorage(SCALE_USER_STORAGE_KEY, String(userId));
      loadScaleTemplates(userId);
    },
    [flushScaleDraft, loadScaleTemplates],
  );

  // Same stock on several platforms → show the platform to tell the rows apart
  const scaleDuplicatedStocks = useMemo(() => {
    const counts = {};
    scaleRows.forEach((r) => {
      counts[r.stock] = (counts[r.stock] || 0) + 1;
    });
    return new Set(Object.keys(counts).filter((k) => counts[k] > 1).map(Number));
  }, [scaleRows]);

  // Amounts are the source of truth; percentages are derived from them
  const computedScaleRows = useMemo(() => {
    const sum = scaleRows.reduce((acc, r) => acc + r.value, 0);
    return scaleRows.map((r) => ({
      ...r,
      newValue: r.value,
      percentage: sum ? (r.value / sum) * 100 : 0,
    }));
  }, [scaleRows]);

  const scaleTotal = computedScaleRows.reduce((sum, r) => sum + r.percentage, 0);
  const scaleLockedSum = scaleRows.filter((r) => r.locked).reduce((sum, r) => sum + r.value, 0);
  const scaleHasFreeRows = scaleRows.some((r) => !r.locked);

  // While an input is being edited, every intermediate value is applied to the rows
  // as they were when the edit started, so integer rounding never piles up
  // (e.g. a target briefly at "2" on the way to "2000" doesn't flatten the plan)
  const scaleEditBase = useRef(null);
  const startScaleEdit = useCallback(() => {
    scaleEditBase.current = { rows: scaleRows, target: scaleTarget || 0 };
  }, [scaleRows, scaleTarget]);
  const endScaleEdit = useCallback(() => {
    scaleEditBase.current = null;
  }, []);
  const scaleBase = () => scaleEditBase.current ?? { rows: scaleRows, target: scaleTarget || 0 };

  const handleScaleValueChange = (id, value) => {
    const { rows, target } = scaleBase();
    setScaleRows(rebalanceScaleRows(rows, target, id, value));
  };

  const handleScalePercentageChange = (id, pct) => {
    const { rows, target } = scaleBase();
    setScaleRows(rebalanceScaleRows(rows, target, id, Math.round(((pct || 0) / 100) * target)));
  };

  const handleScaleTargetChange = (value) => {
    const { rows } = scaleBase();
    // Locked amounts can't shrink, so the target can't go below their sum
    const lockedSum = rows.filter((r) => r.locked).reduce((sum, r) => sum + r.value, 0);
    const target = Math.max(Math.round(value || 0), lockedSum);
    setScaleTarget(target);
    setScaleRows(rebalanceScaleRows(rows, target));
  };

  const toggleScaleLock = useCallback((id) => {
    setScaleRows((prev) => prev.map((r) => (r.id === id ? { ...r, locked: !r.locked } : r)));
  }, []);

  const scaleIsModified = scaleRows.some((r) => r.value !== r.current || r.locked);

  // Back to the saving plan as it is saved (draft amounts and locks dropped)
  const handleScaleReset = useCallback(() => {
    const rows = scaleRows.map((r) => ({ ...r, value: r.current, locked: false }));
    setScaleRows(rows);
    setScaleTarget(rows.reduce((sum, r) => sum + r.value, 0));
  }, [scaleRows]);

  const handleScaleSave = useCallback(async () => {
    setScaleSaving(true);
    try {
      const updates = computedScaleRows.map((r) =>
        axiosService.patch(`nala/api/stock-templates/${r.id}/`, {
          value: r.value,
        }),
      );
      await Promise.all(updates);
      setScaleRows((prev) => prev.map((r) => ({ ...r, current: r.value })));
      message.success("Saving plan scaled successfully");
    } catch (error) {
      console.error("Scale save failed:", error);
      message.error("Failed to save scaled values");
    } finally {
      setScaleSaving(false);
    }
  }, [computedScaleRows]);

  // What-if: N recurring purchases added on top of the real holdings (virtual
  // movements ignored), at today's prices. "∞" (plan only) weights the plan on
  // its own, i.e. where the allocation converges after many purchases.
  // Computed server-side with the same function as the real allocation.
  const [scaleResult, setScaleResult] = useState(null);
  const [scaleLoading, setScaleLoading] = useState(false);
  const scaleRequestId = useRef(0);

  useEffect(() => {
    if (!scaleOpen) {
      scaleRequestId.current += 1; // drop any in-flight response
      setScaleResult(null);
      setScaleLoading(false);
      return undefined;
    }
    const multiplier = scalePlanOnly ? 1 : scaleN || 0;
    const perStock = {};
    computedScaleRows.forEach((r) => {
      perStock[r.stock] = (perStock[r.stock] || 0) + (r.newValue || 0) * multiplier;
    });
    const params = new URLSearchParams();
    if (scaleUserId) params.set("user_ids", String(scaleUserId));
    Object.entries(perStock).forEach(([stockId, euros]) => {
      if (euros > 0) params.append("add", `${stockId}:${euros.toFixed(2)}`);
    });
    if (scalePlanOnly) params.set("plan_only", "true");

    // Debounce typing/sliding and ignore responses that arrive out of order
    const requestId = ++scaleRequestId.current;
    const timer = setTimeout(async () => {
      setScaleLoading(true);
      try {
        const { data } = await axiosService.get(`nala/api/etf-allocation-scale/?${params}`);
        if (requestId === scaleRequestId.current) setScaleResult(data);
      } catch (error) {
        console.error("Failed to compute scaled allocation:", error);
        if (requestId === scaleRequestId.current) message.error("Failed to compute the scaled allocation");
      } finally {
        if (requestId === scaleRequestId.current) setScaleLoading(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [scaleOpen, computedScaleRows, scaleN, scalePlanOnly, scaleUserId]);

  // --- Virtual movements (editable inline; every change refreshes the comparison) ---
  const stockById = useMemo(
    () => Object.fromEntries(allStocks.map((s) => [s.id, s])),
    [allStocks],
  );
  const tradeRepublicId = useMemo(
    () => platforms.find((p) => p.name === "Trade Republic")?.id,
    [platforms],
  );

  const handleVirtualChanged = useCallback(() => {
    fetchAllocation();
  }, [fetchAllocation]);

  const virtualCustomSave = useCallback(
    async (record, currentRecord) => {
      const saved = { ...record, virtual: true };
      // The API stores quantity + unit_value; value is a UI-only helper
      if (saved.value && saved.unit_value) {
        saved.quantity = roundDecimal(Number(saved.value) / Number(saved.unit_value), 6, 15);
      }
      delete saved.value;
      if (currentRecord?.key === -1 && saved.fee == null) saved.fee = 0;
      resetEditOrder();
      return saved;
    },
    [resetEditOrder],
  );

  const virtualColumns = [
    {
      title: "Date",
      dataIndex: "date",
      key: "date",
      inputType: "datepicker",
      defaultValue: () => dayjs().format("YYYY-MM-DD"),
      required: true,
      width: "9em",
      align: "center",
      render: (value) => (value ? dayjs(value).format("DD.MM.YYYY") : ""),
    },
    {
      title: "Action",
      dataIndex: "action",
      key: "action",
      inputType: "select",
      required: true,
      width: "7em",
      align: "center",
      defaultValue: "BUY",
      options: [
        { value: "BUY", label: "Buy" },
        { value: "SELL", label: "Sell" },
        { value: "DIVIDEND", label: "Dividend" },
      ],
      render: (value) => {
        if (!value) return "";
        const colors = { BUY: "purple", SELL: "blue", DIVIDEND: "green" };
        return <Tag color={colors[value] || "default"}>{value.charAt(0) + value.slice(1).toLowerCase()}</Tag>;
      },
    },
    {
      title: "Stock",
      dataIndex: "stock",
      key: "stock",
      inputType: "select",
      required: true,
      width: "12em",
      align: "left",
      options: allStocks.map((s) => ({ value: s.id, label: s.name })),
      render: (_, record) => record.stock_name || "",
      // Pre-fill the current price so typing a € value derives the quantity
      onFieldChange: (stockId, _record, form) => {
        if (form.getFieldValue("unit_value")) return {};
        const price = Number(stockById[stockId]?.current_market_value);
        if (!price) return {};
        const unit_value = roundDecimal(price, 3, 15);
        return { unit_value, ...computeDerived("unit_value", unit_value, form) };
      },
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
      options: platforms.map((p) => ({ value: p.id, label: p.name })),
      render: (value, record) => record.trading_platform_name || value,
    },
    {
      title: "User",
      dataIndex: "user",
      key: "user",
      inputType: "select",
      defaultValue: currentUserId,
      required: false,
      width: "7em",
      align: "center",
      options: allUsers.map((u) => ({ value: u.id, label: u.name })),
      render: (_, record) => record.user_name || "",
    },
    {
      title: "Quantity",
      dataIndex: "quantity",
      key: "quantity",
      inputType: "number",
      required: false,
      width: "9em",
      align: "right",
      render: (value) => (value ? Number(value).toFixed(6) : ""),
      onFieldChange: (val, _record, form) => computeDerived("quantity", val, form),
    },
    {
      title: "Unit Value",
      dataIndex: "unit_value",
      key: "unit_value",
      suffix: "€",
      inputType: "number",
      required: false,
      width: "9em",
      align: "right",
      render: (value) => (value ? formatMoney(value, 3) : ""),
      onFieldChange: (val, _record, form) => computeDerived("unit_value", val, form),
    },
    {
      title: "Value",
      dataIndex: "value",
      key: "value",
      inputType: "number",
      suffix: "€",
      required: false,
      width: "9em",
      align: "right",
      render: (value, record) => {
        const v =
          record.unit_value && record.quantity
            ? Number(record.unit_value) * Number(record.quantity)
            : value;
        return v ? formatMoney(v, 2) : "";
      },
      onFieldChange: (val, _record, form) => computeDerived("value", val, form),
    },
  ];

  // Net cash the simulation moves into (BUY) / out of (SELL) the portfolio
  const virtualSummaryRows = useMemo(() => {
    if (!virtualMovements.length) return [];
    const net = virtualMovements.reduce((acc, m) => {
      const v = (Number(m.quantity) || 0) * (Number(m.unit_value) || 0);
      if (m.action === "BUY") return acc + v;
      if (m.action === "SELL") return acc - v;
      return acc;
    }, 0);
    return [
      {
        label: "Net (buy − sell)",
        columns: ["value"],
        data: { value: formatMoney(net, 2) },
        style: { backgroundColor: "#fafafa", fontWeight: "bold", borderTop: "2px solid #d9d9d9" },
      },
    ];
  }, [virtualMovements, formatMoney]);

  // Use scaled data for sim columns when scale panel is open
  const effectiveShowSim = scaleOpen ? !!scaleResult : mode === "virtual" && hasVirtual;
  const effectiveSimCountries = scaleOpen ? scaleResult?.countries : simCountries;
  const effectiveSimContinents = scaleOpen ? scaleResult?.continents : simContinents;
  const effectiveSimSectors = scaleOpen ? scaleResult?.sectors : simSectors;
  const scaleLabel = scalePlanOnly
    ? "Saving plan"
    : `After ${scaleN || 0} purchase${scaleN === 1 ? "" : "s"}`;

  // Autosave the Scale form for its plan user, so it is there when coming back
  useEffect(() => {
    if (!scaleOpen || !scaleUserId || scaleDraftLoadedFor.current !== scaleUserId) return undefined;
    const value = buildScaleDraft(scaleRows, scaleN, scalePlanOnly);
    const json = JSON.stringify(value);
    if (json === scaleDraftSaved.current) {
      scaleDraftPending.current = null;
      return undefined;
    }
    scaleDraftPending.current = { url: scaleDraftUrl(scaleUserId), value, json };
    const timer = setTimeout(flushScaleDraft, 700);
    return () => clearTimeout(timer);
  }, [scaleOpen, scaleUserId, scaleRows, scaleN, scalePlanOnly, flushScaleDraft]);

  // Leaving the page with a change still waiting for the debounce: save it now
  useEffect(() => flushScaleDraft, [flushScaleDraft]);

  // Asset distribution bar(s): current holdings, plus virtual / scaled mix when comparing
  const distributionBars = useMemo(() => {
    const simItems = effectiveShowSim ? (scaleOpen ? scaleResult?.assets : simAssets) : null;
    // One colour per asset across both bars: current holdings first, then sim-only ones
    const colorOf = {};
    [...assets, ...(simItems || [])].forEach((a) => {
      if (!(a.name in colorOf)) {
        colorOf[a.name] = DISTRIBUTION_COLORS[Object.keys(colorOf).length % DISTRIBUTION_COLORS.length];
      }
    });
    const withColors = (items) => items.map((a) => ({ ...a, color: colorOf[a.name] }));
    if (!simItems?.length) return [{ items: withColors(assets) }];
    return [
      { label: "Current", items: withColors(assets) },
      { label: scaleOpen ? scaleLabel : "With virtual", items: withColors(simItems) },
    ];
  }, [assets, simAssets, scaleResult, effectiveShowSim, scaleOpen, scaleLabel]);

  // Scale panel summary
  const planTotal = computedScaleRows.reduce((sum, r) => sum + (r.newValue || 0), 0);
  const scaleAddedTotal = planTotal * (scaleN || 0);
  const scaleAllocationBase = (scaleResult?.assets || []).reduce((sum, a) => sum + a.value, 0);
  // The allocation is weighted on ETF + stocks only (e.g. gold ETCs are left out)
  const scaleExcluded = computedScaleRows
    .filter((r) => {
      const type = stockById[r.stock]?.stock_type;
      return type && type !== "ETF" && type !== "STOCK";
    })
    .map((r) => `${r.stock_name} (${stockById[r.stock].stock_type})`);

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
      <div
        style={{
          marginBottom: 16,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <Select
          allowClear
          placeholder="All ETFs"
          style={{ width: 200 }}
          value={syncStockId}
          onChange={(val) => setSyncStockId(val)}
          options={etfStocks.map((s) => ({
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
        <Segmented
          value={mode}
          onChange={changeMode}
          options={[
            { label: "Current", value: "current" },
            {
              label: virtualMovements.length ? `Virtual (${virtualMovements.length})` : "Virtual",
              value: "virtual",
            },
            { label: "Recurring", value: "recurring" },
          ]}
        />
      </div>
      {lastSync && (
        <p style={{ color: "#888", fontSize: 12, marginTop: -8 }}>
          Last sync {dayjs(lastSync).fromNow()}
        </p>
      )}
      {mode === "virtual" && (
      <div style={{ display: "inline-block", marginBottom: 16 }}>
        <EditableTable
          columns={virtualColumns}
          apiEndpoints={{
            list: "nala/api/movements/",
            create: "nala/api/movements/",
            update: "nala/api/movements/",
            delete: "nala/api/movements/",
          }}
          initialData={virtualMovements}
          onDataChange={setVirtualMovements}
          loading={virtualLoading}
          showActions={true}
          customSave={virtualCustomSave}
          onSaveSuccess={handleVirtualChanged}
          onDeleteSuccess={handleVirtualChanged}
          permissions={{ canAdd: true, canEdit: true, canDelete: true }}
          pagination={virtualMovements.length > 15}
          summaryRows={virtualSummaryRows}
          summaryLabelColumnIndex={0}
          extraHeaderButtons={
            <span style={{ fontWeight: 500, marginLeft: 4 }}>Virtual movements</span>
          }
        />
      </div>
      )}
      <div style={{ display: "flex", gap: 24 }}>
        <div style={{ flex: 1 }}>
          <Spin spinning={loading || scaleLoading} delay={200}>
            <AssetDistributionBar bars={distributionBars} />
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
              width: 480,
              flexShrink: 0,
              borderLeft: "1px solid #f0f0f0",
              paddingLeft: 24,
            }}
          >
            <h3>Scale Saving Plan</h3>
            <div style={{ marginBottom: 12, display: "flex", alignItems: "center", gap: 8 }}>
              <span>User:</span>
              <Select
                value={scaleUserId}
                onChange={changeScaleUser}
                options={allUsers.map((u) => ({ value: u.id, label: u.name }))}
                style={{ width: 160 }}
              />
            </div>
            <div style={{ marginBottom: 16 }}>
              <span style={{ marginRight: 8 }}>Target total (€):</span>
              <CommitInputNumber
                value={scaleTarget}
                onCommit={handleScaleTargetChange}
                onEditStart={startScaleEdit}
                onEditEnd={endScaleEdit}
                min={scaleLockedSum}
                step={100}
                precision={0}
                disabled={!scaleHasFreeRows}
                style={{ width: 140 }}
                formatter={euroInputFormatter}
                parser={euroInputParser}
              />
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span>Purchases (N):</span>
              <InputNumber
                value={scaleN}
                onChange={setScaleN}
                min={1}
                max={600}
                precision={0}
                disabled={scalePlanOnly}
                style={{ width: 80 }}
              />
              <Tooltip title="Allocation of the saving plan on its own: where the portfolio converges after many purchases">
                <Checkbox
                  checked={scalePlanOnly}
                  onChange={(e) => setScalePlanOnly(e.target.checked)}
                >
                  ∞
                </Checkbox>
              </Tooltip>
            </div>
            <Slider
              min={1}
              max={60}
              value={Math.min(scaleN || 1, 60)}
              onChange={setScaleN}
              disabled={scalePlanOnly}
              marks={{ 1: "1", 12: "12", 24: "24", 36: "36", 48: "48", 60: "60" }}
            />
            <div style={{ fontSize: 12, color: "#888", marginBottom: 16 }}>
              {scalePlanOnly ? (
                <div>Saving plan alone, without the current holdings</div>
              ) : (
                <>
                  <div>
                    Added: {formatMoney(scaleAddedTotal, 0)} ({scaleN || 0} × {formatMoney(planTotal, 0)}),
                    at today's prices
                  </div>
                  {scaleResult && (
                    <div>ETF + stocks after: {formatMoney(scaleAllocationBase, 0)}</div>
                  )}
                </>
              )}
              {scaleExcluded.length > 0 && (
                <div>Not part of the allocation: {scaleExcluded.join(", ")}</div>
              )}
            </div>
            <Table
              dataSource={computedScaleRows}
              columns={[
                {
                  title: "Assets",
                  dataIndex: "stock_name",
                  key: "stock_name",
                  ellipsis: true,
                  render: (name, record) =>
                    scaleDuplicatedStocks.has(record.stock) ? (
                      <>
                        {name}{" "}
                        <span style={{ color: "#888", fontSize: 12 }}>· {record.platform_name}</span>
                      </>
                    ) : (
                      name
                    ),
                },
                {
                  title: "%",
                  dataIndex: "percentage",
                  key: "percentage",
                  align: "right",
                  width: 90,
                  render: (val, record) => (
                    <CommitInputNumber
                      size="small"
                      min={0}
                      max={100}
                      step={1}
                      precision={2}
                      value={val}
                      onCommit={(v) => handleScalePercentageChange(record.id, v)}
                      onEditStart={startScaleEdit}
                      onEditEnd={endScaleEdit}
                      disabled={record.locked}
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
                  width: 110,
                  render: (v, record) => (
                    <CommitInputNumber
                      size="small"
                      min={0}
                      step={10}
                      precision={0}
                      value={v}
                      onCommit={(val) => handleScaleValueChange(record.id, val)}
                      onEditStart={startScaleEdit}
                      onEditEnd={endScaleEdit}
                      disabled={record.locked}
                      formatter={euroInputFormatter}
                      parser={euroInputParser}
                      suffix="€"
                      style={{ width: 100 }}
                      className="input-align-right"
                      controls={false}
                    />
                  ),
                },
                {
                  title: "Current",
                  dataIndex: "current",
                  key: "current",
                  align: "right",
                  width: 70,
                  render: (v, record) => (
                    <Tooltip title="Amount currently saved in the saving plan">
                      <span style={{ color: record.value !== v ? "#595959" : "#bbb" }}>
                        {formatNumber(v, 0)}
                      </span>
                    </Tooltip>
                  ),
                },
                {
                  key: "lock",
                  align: "center",
                  width: 36,
                  render: (_, record) => (
                    <Tooltip
                      title={
                        record.locked
                          ? "Unlock amount"
                          : "Lock amount: kept as is when the other amounts are redistributed"
                      }
                    >
                      <Button
                        type="text"
                        size="small"
                        onClick={() => toggleScaleLock(record.id)}
                        icon={
                          record.locked ? (
                            <LockOutlined />
                          ) : (
                            <UnlockOutlined style={{ color: "#bbb" }} />
                          )
                        }
                      />
                    </Tooltip>
                  ),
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
                    {"€ " + formatNumber(planTotal, 0)}
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={3} align="right">
                    {formatNumber(scaleRows.reduce((sum, r) => sum + r.current, 0), 0)}
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={4} />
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
              <Tooltip title="Back to the saving plan as currently saved">
                <Button onClick={handleScaleReset} disabled={!scaleIsModified}>
                  Reset
                </Button>
              </Tooltip>
              <Button onClick={() => changeMode("current")}>Close</Button>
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
