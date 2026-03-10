import React, { useState, useCallback, useEffect } from "react";
import { EditableTable } from "../../components/tables";
import axiosService from "../../helpers/axios";
import { createStringSorter, createNumberSorter } from "../../utils";
import { Tag, Select } from "antd";
import BugReportIcon from "@mui/icons-material/BugReport";

const API_ENDPOINTS = {
  list: "nala/api/data-quality-logs/",
  delete: "nala/api/data-quality-logs/",
};

const SEVERITY_COLORS = {
  WARNING: "orange",
  ERROR: "red",
  INFO: "blue",
};

export default function DataQualityLog() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedSeverity, setSelectedSeverity] = useState([]);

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

  const filteredData =
    selectedSeverity.length > 0
      ? data.filter((d) => selectedSeverity.includes(d.severity))
      : data;

  const columns = [
    {
      title: "Severity",
      dataIndex: "severity",
      key: "severity",
      width: "8em",
      align: "center",
      sorter: createStringSorter("severity"),
      showSorterTooltip: false,
      render: (value) => {
        if (!value) return "";
        return <Tag color={SEVERITY_COLORS[value] || "default"}>{value}</Tag>;
      },
    },
    {
      title: "Timestamp",
      dataIndex: "timestamp",
      key: "timestamp",
      width: "12em",
      align: "left",
      sorter: createStringSorter("timestamp"),
      showSorterTooltip: false,
      defaultSortOrder: "descend",
      render: (value) => {
        if (!value) return "";
        return new Date(value).toLocaleString("it-IT");
      },
    },
    {
      title: "Source",
      dataIndex: "source",
      key: "source",
      width: "10em",
      align: "left",
      sorter: createStringSorter("source"),
      showSorterTooltip: false,
    },
    {
      title: "Stock",
      dataIndex: "stock_name",
      key: "stock_name",
      width: "12em",
      align: "left",
      sorter: createStringSorter("stock_name"),
      showSorterTooltip: false,
      render: (_, record) => record.stock_name || record.stock_ticker || "",
    },
    {
      title: "Date",
      dataIndex: "date",
      key: "date",
      width: "8em",
      align: "left",
      sorter: createStringSorter("date"),
      showSorterTooltip: false,
    },
    {
      title: "Message",
      dataIndex: "message",
      key: "message",
      align: "left",
      sorter: createStringSorter("message"),
      showSorterTooltip: false,
      ellipsis: true,
    },
  ];

  return (
    <div>
      <h1>
        <BugReportIcon
          sx={{ fontSize: 28, verticalAlign: "middle", mr: 1, mb: "2px" }}
        />{" "}
        Data Quality Log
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
          value={selectedSeverity}
          onChange={setSelectedSeverity}
          options={[
            { value: "INFO", label: "Info" },
            { value: "WARNING", label: "Warning" },
            { value: "ERROR", label: "Error" },
          ]}
          style={{ minWidth: 180 }}
          maxTagCount="responsive"
          placeholder="All severities"
          optionFilterProp="label"
          allowClear
        />
      </div>
      <div style={{ display: "inline-block" }}>
        <EditableTable
          columns={columns}
          apiEndpoints={API_ENDPOINTS}
          initialData={filteredData}
          onDataChange={setData}
          loading={loading}
          showActions={true}
          permissions={{
            canAdd: false,
            canEdit: false,
            canDelete: true,
          }}
          pagination={{ pageSize: 50 }}
          showSearchBar={true}
        />
      </div>
    </div>
  );
}
