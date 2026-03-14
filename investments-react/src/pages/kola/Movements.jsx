import React, { useState, useMemo, useCallback, useEffect } from "react";
import { EditableTable } from "../../components/tables";
import axiosService from "../../helpers/axios";
import {
  createStringSorter,
  createNumberSorter,
  createDateSorter,
} from "../../utils";
import dayjs from "dayjs";
import { message, Button, Modal, Table, InputNumber, DatePicker, Select, Segmented, Tag } from "antd";
import PlaylistAddIcon from "@mui/icons-material/PlaylistAdd";
import SwapHorizIcon from "@mui/icons-material/SwapHoriz";
import { usePrivacy } from "../../hooks/privacyContext";
import { useUserFilter } from "../../hooks/userFilterContext";

const API_ENDPOINTS = {
  list: "nala/api/movements/",
  create: "nala/api/movements/",
  update: "nala/api/movements/",
  delete: "nala/api/movements/",
};

const BULK_INVEST_API = "nala/api/bulk-invest/";

export default function Movements() {
  const [data, setData] = useState([]);
  const [stocks, setStocks] = useState([]);
  const [platforms, setPlatforms] = useState([]);
  const [loading, setLoading] = useState(false);
  const [virtualFilter, setVirtualFilter] = useState("all");

  // Invest modal state
  const [investModalVisible, setInvestModalVisible] = useState(false);
  const [templateStocks, setTemplateStocks] = useState([]);
  const [unitValues, setUnitValues] = useState({}); // template_id -> unit_value
  const [investing, setInvesting] = useState(false);
  const [investDate, setInvestDate] = useState(dayjs());
  const [investUserId, setInvestUserId] = useState(null);
  const [investPlatformId, setInvestPlatformId] = useState(null);
  const { formatMoney } = usePrivacy();
  const { effectiveUserIds, currentUserId, users: allUsers } = useUserFilter();

  const fetchData = useCallback(async () => {
    setLoading(true);

    try {
      const [movementsRes, stocksRes, platformsRes] = await Promise.all([
        axiosService.get(API_ENDPOINTS.list, { params: { user_ids: effectiveUserIds.join(",") } }),
        axiosService.get("nala/api/stocks/"),
        axiosService.get("nala/api/trading-platforms/"),
      ]);
      setData(movementsRes.data);
      setStocks(stocksRes.data);
      setPlatforms(platformsRes.data);
    } catch (error) {
      console.error("Failed to fetch data:", error);
    } finally {
      setLoading(false);
    }
  }, [effectiveUserIds]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const tradeRepublicId = useMemo(
    () => platforms.find((p) => p.name === "Trade Republic")?.id,
    [platforms],
  );

  const fetchTemplates = useCallback(async (userId, platformId) => {
    if (!userId || !platformId) {
      setTemplateStocks([]);
      return;
    }
    try {
      const res = await axiosService.get("nala/api/stock-templates/", {
        params: { user_ids: String(userId), platform_ids: String(platformId) },
      });
      setTemplateStocks(res.data);
    } catch (error) {
      console.error("Failed to fetch templates:", error);
      setTemplateStocks([]);
    }
  }, []);

  const openInvestModal = () => {
    const defaultUser = currentUserId;
    const defaultPlatform = tradeRepublicId;
    setInvestUserId(defaultUser);
    setInvestPlatformId(defaultPlatform);
    setUnitValues({});
    setInvestDate(dayjs());
    setInvestModalVisible(true);
    fetchTemplates(defaultUser, defaultPlatform);
  };

  const handleInvest = async () => {
    const investments = templateStocks
      .filter((t) => unitValues[t.id] && unitValues[t.id] > 0)
      .map((t) => ({
        template_id: t.id,
        unit_value: unitValues[t.id],
      }));

    if (investments.length === 0) {
      message.error("Please enter at least one unit value");
      return;
    }

    setInvesting(true);
    try {
      const response = await axiosService.post(BULK_INVEST_API, {
        investments,
        date: investDate.format("YYYY-MM-DD"),
        user_id: investUserId,
        platform_id: investPlatformId,
      });
      message.success(`${response.data.count} movements created`);
      setInvestModalVisible(false);
      fetchData();
    } catch (error) {
      console.error("Failed to invest:", error);
      message.error("Failed to create movements");
    } finally {
      setInvesting(false);
    }
  };

  const investColumns = [
    {
      title: "Stock",
      dataIndex: "stock_name",
      key: "stock_name",
      render: (value, record) => value || record.stock_ticker,
    },
    {
      title: "Value",
      dataIndex: "value",
      key: "value",
      width: "8em",
      align: "right",
      render: (value) => formatMoney(value, 2),
    },
    {
      title: "Unit Value",
      dataIndex: "unit_value",
      key: "unit_value",
      width: "10em",
      align: "right",
      render: (_, record) => (
        <InputNumber
          min={0}
          step={0.001}
          precision={3}
          suffix="€"
          placeholder={
            record.current_market_value
              ? Number(record.current_market_value).toFixed(3)
              : undefined
          }
          style={{ width: "10em" }}
          value={unitValues[record.id]}
          onChange={(val) =>
            setUnitValues((prev) => ({ ...prev, [record.id]: val }))
          }
        />
      ),
    },
    {
      title: "Quantity",
      dataIndex: "quantity_preview",
      width: "8em",
      key: "quantity_preview",
      align: "right",
      render: (_, record) => {
        const uv = unitValues[record.id];
        if (!uv || uv <= 0) return "";
        return (Number(record.value) / uv).toFixed(6);
      },
    },
  ];

  const columns = [
    {
      title: "Date",
      dataIndex: "date",
      key: "date",
      inputType: "datepicker",
      defaultValue: () => dayjs().format("YYYY-MM-DD"),
      required: true,
      width: "10em",
      align: "center",
      sorter: createDateSorter("date"),
      defaultSortOrder: "descend",
      showSorterTooltip: false,
      render: (value) => (value ? dayjs(value).format("DD.MM.YYYY") : ""),
    },
    {
      title: "Action",
      dataIndex: "action",
      key: "action",
      inputType: "select",
      required: true,
      width: "8em",
      align: "center",
      defaultValue: "BUY",
      options: [
        { value: "BUY", label: "Buy" },
        { value: "SELL", label: "Sell" },
        { value: "DIVIDEND", label: "Dividend" },
      ],
      sorter: createStringSorter("action"),
      showSorterTooltip: false,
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
      width: "10em",
      align: "left",
      options: stocks.map((stock) => ({
        value: stock.id,
        label: stock.name,
      })),
      render: (_, record) => record.stock_name || "",
      sorter: createStringSorter("stock_name"),
      showSorterTooltip: false,
    },
    {
      title: "Platform",
      dataIndex: "trading_platform",
      key: "trading_platform",
      inputType: "select",
      defaultValue: tradeRepublicId,
      required: true,
      width: "11em",
      align: "left",
      options: platforms.map((platform) => ({
        value: platform.id,
        label: platform.name,
      })),
      render: (value, record) => record.trading_platform_name || value,
      sorter: createStringSorter("trading_platform_name"),
      showSorterTooltip: false,
    },
    {
      title: "User",
      dataIndex: "user",
      key: "user",
      inputType: "select",
      defaultValue: currentUserId,
      required: false,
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
      title: "Quantity",
      dataIndex: "quantity",
      key: "quantity",
      inputType: "number",
      required: false,
      width: "10em",
      align: "right",
      sorter: createNumberSorter("quantity"),
      showSorterTooltip: false,
      render: (value) => (value ? Number(value).toFixed(6) : ""),
      onFieldChange: (val, _record, form) => {
        const uv = form.getFieldValue("unit_value");
        const v = form.getFieldValue("value");
        if (val && uv) return { value: Number((val * uv).toFixed(2)) };
        if (val && v) return { unit_value: Number((v / val).toFixed(6)) };
        return {};
      },
    },
    {
      title: "Unit Value",
      dataIndex: "unit_value",
      key: "unit_value",
      suffix: "€",
      inputType: "number",
      required: false,
      width: "10em",
      align: "right",
      sorter: createNumberSorter("unit_value"),
      showSorterTooltip: false,
      render: (value) => (value ? formatMoney(value, 3) : ""),
      onFieldChange: (val, _record, form) => {
        const qty = form.getFieldValue("quantity");
        const v = form.getFieldValue("value");
        if (val && v) return { quantity: Number((v / val).toFixed(6)) };
        if (val && qty) return { value: Number((qty * val).toFixed(2)) };
        return {};
      },
    },
    {
      title: "Value",
      dataIndex: "value",
      key: "value",
      inputType: "number",
      suffix: "€",
      required: false,
      width: "10em",
      align: "right",
      sorter: (a, b) => {
        const aVal = (Number(a.unit_value) || 0) * (Number(a.quantity) || 0);
        const bVal = (Number(b.unit_value) || 0) * (Number(b.quantity) || 0);
        return aVal - bVal;
      },
      showSorterTooltip: false,
      render: (value, record) => {
        const calculatedValue =
          record.unit_value && record.quantity
            ? Number(record.unit_value) * Number(record.quantity)
            : value;
        return calculatedValue ? formatMoney(calculatedValue, 2) : "";
      },
      onFieldChange: (val, _record, form) => {
        const qty = form.getFieldValue("quantity");
        const uv = form.getFieldValue("unit_value");
        if (val && uv) return { quantity: Number((val / uv).toFixed(6)) };
        if (val && qty) return { unit_value: Number((val / qty).toFixed(6)) };
        return {};
      },
    },
    {
      title: "Fee",
      dataIndex: "fee",
      key: "fee",
      suffix: "€",
      defaultValue: 0,
      inputType: "number",
      required: false,
      width: "6em",
      align: "right",
      sorter: createNumberSorter("fee"),
      showSorterTooltip: false,
      render: (value) => (value ? formatMoney(value, 2) : ""),
    },
    {
      title: "Sim.",
      dataIndex: "virtual",
      key: "virtual",
      inputType: "switch",
      required: false,
      width: "5em",
      align: "center",
    },
  ];

  const customSave = useCallback(async (record) => {
    const savedRecord = { ...record };

    // Warn if creating/editing a movement for a different user
    if (currentUserId && savedRecord.user && savedRecord.user !== currentUserId) {
      const targetUser = allUsers.find((u) => u.id === savedRecord.user);
      const targetName = targetUser?.name || `ID ${savedRecord.user}`;
      await new Promise((resolve, reject) => {
        Modal.confirm({
          title: "Different user",
          content: `This movement is for "${targetName}", not your account. Continue?`,
          okText: "Continue",
          cancelText: "Cancel",
          onOk: resolve,
          onCancel: () => {
            const err = new Error("Save cancelled");
            err.cancelled = true;
            reject(err);
          },
        });
      });
    }

    // Check if both value and quantity are provided
    if (savedRecord.value && savedRecord.quantity) {
      throw new Error("Cannot provide both total value and quantity");
    }

    // If value exists and unit_value exists, calculate quantity
    if (savedRecord.value && savedRecord.unit_value) {
      savedRecord.quantity =
        Number(savedRecord.value) / Number(savedRecord.unit_value);
    }

    if (savedRecord.fee === undefined || savedRecord.fee === null) {
      savedRecord.fee = 0;
    }

    // Always delete value field before saving
    delete savedRecord.value;

    return savedRecord;
  }, [currentUserId, allUsers]);

  const filteredData = useMemo(() => {
    if (virtualFilter === "virtual") return data.filter((r) => r.virtual);
    if (virtualFilter === "real") return data.filter((r) => !r.virtual);
    return data;
  }, [data, virtualFilter]);

  return (
    <div>
      <h1><SwapHorizIcon sx={{ fontSize: 28, verticalAlign: "middle", mr: 1, mb: "2px" }} /> Movements</h1>
      <div style={{ display: "inline-block" }}>
      <EditableTable
        columns={columns}
        apiEndpoints={{
          list: API_ENDPOINTS.list,
          create: API_ENDPOINTS.create,
          update: API_ENDPOINTS.update,
          delete: API_ENDPOINTS.delete,
        }}
        baseParams={{ user_ids: effectiveUserIds.join(",") }}
        initialData={filteredData}
        onDataChange={setData}
        loading={loading}
        showActions={true}
        customSave={customSave}
        permissions={{
          canAdd: true,
          canEdit: true,
          canDelete: true,
        }}
        extraHeaderButtons={
          <Button
            size="small"
            icon={<PlaylistAddIcon sx={{ fontSize: 16 }} />}
            onClick={openInvestModal}
            style={{ width: "2em" }}
          />
        }
        extraHeaderRight={
          <Segmented
            // size="small"
            value={virtualFilter}
            onChange={setVirtualFilter}
            options={[
              { label: "All", value: "all" },
              { label: "Real", value: "real" },
              { label: "Virtual", value: "virtual" },
            ]}
          />
        }
        pagination={true}
        showSearchBar={true}
      />
      </div>

      <Modal
        title="Add movements from template"
        open={investModalVisible}
        onCancel={() => setInvestModalVisible(false)}
        width={700}
        footer={[
          <Button key="cancel" onClick={() => setInvestModalVisible(false)}>
            Cancel
          </Button>,
          <Button
            key="invest"
            type="primary"
            icon={<PlaylistAddIcon sx={{ fontSize: 12 }} />}
            loading={investing}
            onClick={handleInvest}
          >
            Add
          </Button>,
        ]}
      >
        <div style={{ marginBottom: 16, display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center" }}>
          <div>
            <span style={{ marginRight: 8 }}>Date:</span>
            <DatePicker
              value={investDate}
              onChange={(date) => setInvestDate(date)}
              format="DD.MM.YYYY"
            />
          </div>
          <div>
            <span style={{ marginRight: 8 }}>User:</span>
            <Select
              value={investUserId}
              onChange={(val) => {
                setInvestUserId(val);
                setUnitValues({});
                fetchTemplates(val, investPlatformId);
              }}
              style={{ width: 140 }}
              options={allUsers.map((u) => ({ value: u.id, label: u.name }))}
            />
          </div>
          <div>
            <span style={{ marginRight: 8 }}>Platform:</span>
            <Select
              value={investPlatformId}
              onChange={(val) => {
                setInvestPlatformId(val);
                setUnitValues({});
                fetchTemplates(investUserId, val);
              }}
              style={{ width: 160 }}
              options={platforms.map((p) => ({ value: p.id, label: p.name }))}
            />
          </div>
        </div>
        <Table
          dataSource={templateStocks}
          columns={investColumns}
          rowKey="id"
          size="small"
          pagination={false}
        />
      </Modal>
    </div>
  );
}
