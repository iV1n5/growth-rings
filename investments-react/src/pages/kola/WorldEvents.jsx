import React, { useState, useCallback, useEffect } from "react";
import { EditableTable } from "../../components/tables";
import axiosService from "../../helpers/axios";
import { createStringSorter, createDateSorter } from "../../utils";
import { Tooltip } from "antd";
import dayjs from "dayjs";
import WarningIcon from "@mui/icons-material/Warning";

const API_ENDPOINTS = {
  list: "nala/api/world-events/",
  create: "nala/api/world-events/",
  update: "nala/api/world-events/",
  delete: "nala/api/world-events/",
};

export default function WorldEvents() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);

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

  const columns = [
    {
      title: "Date",
      dataIndex: "date",
      key: "date",
      inputType: "datepicker",
      required: true,
      width: "12em",
      align: "center",
      sorter: createDateSorter("date"),
      defaultSortOrder: "descend",
      showSorterTooltip: false,
      render: (value) => (value ? dayjs(value).format("DD.MM.YYYY") : ""),
    },
    {
      title: "Description",
      dataIndex: "description",
      key: "description",
      inputType: "textarea",
      required: true,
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
  ];

  return (
    <div>
      <h1><WarningIcon sx={{ fontSize: 28, verticalAlign: "middle", mr: 1, mb: "2px" }} /> World Events</h1>
      <div style={{ display: "inline-block" }}>
        <EditableTable
          columns={columns}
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
        />
      </div>
    </div>
  );
}
