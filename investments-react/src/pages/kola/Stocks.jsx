import React, { useState, useMemo, useCallback, useEffect } from "react";
import { Link } from "react-router-dom";
import { EditableTable } from "../../components/tables";
import axiosService from "../../helpers/axios";
import { createStringSorter, createNumberSorter } from "../../utils";
import { usePrivacy } from "../../hooks/privacyContext";
import ToolTipIcon from "../../components/layout/ToolTipIcon";
import { Button, Switch, Tag, Tooltip } from "antd";
import PublicIcon from "@mui/icons-material/Public";
import CategoryIcon from "@mui/icons-material/Category";

const TAG_COLORS = {
  STOCK: "red",
  ETF: "green",
  ETC: "gold",
};

const API_ENDPOINTS = {
  list: "nala/api/stocks/",
  create: "nala/api/stocks/",
  update: "nala/api/stocks/",
  delete: "nala/api/stocks/",
};

export default function Stocks() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [showSavingPlan, setShowSavingPlan] = useState(false);
  const { formatMoney } = usePrivacy();

  const fetchData = useCallback(async () => {
    setLoading(true);

    try {
      const response = await axiosService.get(API_ENDPOINTS.list);
      setData(response.data);
    } catch (error) {
      console.error("Failed to fetch data:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const templateTotal = useMemo(() => {
    return data.reduce((sum, s) => sum + (Number(s.template_value) || 0), 0);
  }, [data]);

  const columns = [
    {
      title: "Type",
      dataIndex: "stock_type",
      key: "stock_type",
      inputType: "select",
      required: true,
      width: "8em",
      align: "center",
      options: [
        { value: "STOCK", label: "Stock" },
        { value: "ETF", label: "ETF" },
        { value: "ETC", label: "ETC" },
      ],
      sorter: createStringSorter("stock_type"),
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
      inputType: "input",
      required: true,
      width: "12em",
      align: "left",
      sorter: createStringSorter("name"),
      showSorterTooltip: false,
    },
    {
      title: <div>
        Ticker <ToolTipIcon title="from Yahoo Finance" />
        </div>,
      dataIndex: "ticker",
      key: "ticker",
      inputType: "input",
      required: false,
      width: "8em",
      align: "left",
      sorter: createStringSorter("ticker"),
      showSorterTooltip: false,
    },
    {
      title: "ISIN",
      dataIndex: "isin",
      key: "isin",
      inputType: "input",
      required: false,
      width: "10em",
      align: "left",
      sorter: createStringSorter("isin"),
      showSorterTooltip: false,
    },
    {
      title: "Description",
      dataIndex: "description",
      key: "description",
      inputType: "input",
      required: false,
      align: "left",
      sorter: createStringSorter("description"),
      showSorterTooltip: false,
      ellipsis: true,
      render: (text) => (
        <Tooltip title={text} placement="topLeft" overlayStyle={{ maxWidth: 600 }}>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", display: "block" }}>
            {text}
          </span>
        </Tooltip>
      ),
    },
    // {
    //   title: "Country",
    //   dataIndex: "country",
    //   key: "country",
    //   inputType: "input",
    //   required: false,
    //   width: "10em",
    //   align: "left",
    //   sorter: createStringSorter("country"),
    //   showSorterTooltip: false,
    // },
    // {
    //   title: "Sector",
    //   dataIndex: "sector",
    //   key: "sector",
    //   inputType: "input",
    //   required: false,
    //   width: "10em",
    //   align: "left",
    //   sorter: createStringSorter("sector"),
    //   showSorterTooltip: false,
    // },
    {
      title: "Monthly",
      dataIndex: "template_value",
      key: "template_value",
      inputType: "number",
      required: false,
      width: "8em",
      align: "right",
      suffix: "€",
      sorter: createNumberSorter("template_value"),
      showSorterTooltip: false,
      render: (value) => (value ? formatMoney(value, 2) : ""),
    },
    {
      title: "%",
      dataIndex: "template_pct",
      key: "template_pct",
      width: "6em",
      align: "right",
      editable: false,
      render: (_, record) => {
        const val = Number(record.template_value) || 0;
        if (!val || !templateTotal) return "";
        return ((val / templateTotal) * 100).toFixed(1) + " %";
      },
    },
  ];

  const visibleColumns = showSavingPlan
    ? columns
    : columns.filter((c) => c.key !== "template_value" && c.key !== "template_pct");

  const summaryRows = useMemo(() => showSavingPlan ? [{
    label: "Total",
    columns: ["template_value", "template_pct"],
    data: {
      template_value: templateTotal ? formatMoney(templateTotal, 2) : "",
      template_pct: "100.0 %",
    },
  }] : [], [templateTotal, formatMoney, showSavingPlan]);

  return (
    <div>
      <h1><CategoryIcon sx={{ fontSize: 28, verticalAlign: "middle", mr: 1, mb: "2px" }} /> Assets</h1>
      <div style={{ marginBottom: 16, display: "flex", gap: 8, alignItems: "center" }}>
        <Link to="/etfcountries/">
          <Button icon={<PublicIcon sx={{ fontSize: 16 }} />}>Countries</Button>
        </Link>
        <Link to="/etfsectors/">
          <Button icon={<CategoryIcon sx={{ fontSize: 16 }} />}>Sectors</Button>
        </Link>
        <Switch
          checked={showSavingPlan}
          onChange={setShowSavingPlan}
          size="small"
          style={{ marginLeft: 16 }}
        />
        <span style={{ fontSize: 13, color: "#888" }}>Saving Plan</span>
      </div>
      <div style={{ display: "inline-block" }}>
      <EditableTable
        columns={visibleColumns}
        apiEndpoints={{
          list: API_ENDPOINTS.list,
          create: API_ENDPOINTS.create,
          update: API_ENDPOINTS.update,
          delete: API_ENDPOINTS.delete,
        }}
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
        showSummary={showSavingPlan}
        summaryRows={summaryRows}
        summaryLabelColumnIndex={4}
      />
      </div>
    </div>
  );
}
