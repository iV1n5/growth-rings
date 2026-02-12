import React, { useState, useMemo, useCallback, useEffect } from "react";
import { EditableTable } from "../../components/tables";
import axiosService from "../../helpers/axios";
import { createStringSorter } from "../../utils";

const API_ENDPOINTS = {
  list: "nala/api/stocks/",
  create: "nala/api/stocks/",
  update: "nala/api/stocks/",
  delete: "nala/api/stocks/",
};

export default function Stocks() {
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
      title: "Ticker",
      dataIndex: "ticker",
      key: "ticker",
      inputType: "input",
      required: false,
      width: "10em",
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
      width: "40em",
      align: "left",
      sorter: createStringSorter("description"),
      showSorterTooltip: false,
    },
  ];

  return (
    <div>
      <h1>Stocks</h1>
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
        showActions={true}
        permissions={{
          canAdd: true,
          canEdit: true,
          canDelete: true,
        }}
        pagination={false}
        showSearchBar={false}
      />
      </div>
    </div>
  );
}
