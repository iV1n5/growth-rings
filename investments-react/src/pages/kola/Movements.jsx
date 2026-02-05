import React, { useState, useMemo, useCallback, useEffect } from "react";
import { EditableTable } from "../../components/tables";
import axiosService from "../../helpers/axios";
import {
  createStringSorter,
  createNumberSorter,
  createDateSorter,
} from "../../utils";
import dayjs from "dayjs";
import { message } from "antd";

const API_ENDPOINTS = {
  list: "nala/api/movements/",
  create: "nala/api/movements/",
  update: "nala/api/movements/",
  delete: "nala/api/movements/",
};

export default function Movements() {
  const [data, setData] = useState([]);
  const [stocks, setStocks] = useState([]);
  const [platforms, setPlatforms] = useState([]);
  const [loading, setLoading] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);

    try {
      const [movementsRes, stocksRes, platformsRes] = await Promise.all([
        axiosService.get(API_ENDPOINTS.list),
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
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const columns = [
    {
      title: "#",
      dataIndex: "index",
      key: "index",
      inputType: "input",
      required: false,
      disabled: true,
      readOnly: true,
      width: "4em",
      align: "center",
      render: (value, record, index) => index + 1,
    },
    {
      title: "Date",
      dataIndex: "date",
      key: "date",
      inputType: "date",
      required: true,
      width: "10em",
      align: "center",
      sorter: createDateSorter("date"),
      showSorterTooltip: false,
      render: (value) => (value ? dayjs(value).format("DD.MM.YYYY") : ""),
    },
    {
      title: "Action",
      dataIndex: "action",
      key: "action",
      inputType: "select",
      required: true,
      width: "10em",
      align: "center",
      options: [
        { value: "BUY", label: "BUY" },
        { value: "SELL", label: "SELL" },
        { value: "DIVIDEND", label: "DIVIDEND" },
      ],
      sorter: createStringSorter("action"),
      showSorterTooltip: false,
    },
    {
      title: "Stock",
      dataIndex: "stock",
      key: "stock",
      inputType: "select",
      required: true,
      width: "20em",
      align: "left",
      options: stocks.map((stock) => ({
        value: stock.id,
        label: `${stock.ticker || stock.isin} - ${stock.name}`,
      })),
      render: (value, record) => {
        if (record.stock_name) {
          const stock = stocks.find((s) => s.id === record.stock);
          if (stock) {
            return `${stock.ticker || ""} ${stock.isin || ""} - ${stock.name}`.trim();
          }
          return record.stock_name;
        }
        return value;
      },
      sorter: createStringSorter("stock_name"),
      showSorterTooltip: false,
    },
    {
      title: "Platform",
      dataIndex: "trading_platform",
      key: "trading_platform",
      inputType: "select",
      required: true,
      width: "15em",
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
      render: (value) => (value ? Number(value).toFixed(3) + " €" : ""),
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
      sorter: createNumberSorter("value"),
      showSorterTooltip: false,
      render: (value, record) => {
        const calculatedValue =
          record.unit_value && record.quantity
            ? Number(record.unit_value) * Number(record.quantity)
            : value;
        return calculatedValue ? Number(calculatedValue).toFixed(2) + " €" : "";
      },
    },
    {
      title: "Fee",
      dataIndex: "fee",
      key: "fee",
      suffix: "€",

      inputType: "number",
      required: false,
      width: "10em",
      align: "right",
      sorter: createNumberSorter("fee"),
      showSorterTooltip: false,
      render: (value) => (value ? Number(value).toFixed(2) + " €" : ""),
    },
  ];

  const customSave = useCallback((record) => {
    const savedRecord = { ...record };

    // Check if both value and quantity are provided
    if (savedRecord.value && savedRecord.quantity) {
      throw new Error("Cannot provide both total value and quantity");
    }

    // If value exists and unit_value exists, calculate quantity
    if (savedRecord.value && savedRecord.unit_value) {
      savedRecord.quantity =
        Number(savedRecord.value) / Number(savedRecord.unit_value);
    }

    if (savedRecord.fee == undefined || savedRecord.fee === null) {
      savedRecord.fee = 0;
    }

    // Always delete value field before saving
    delete savedRecord.value;

    return savedRecord;
  }, []);

  return (
    <div>
      <h1>Movements</h1>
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
        customSave={customSave}
        permissions={{
          canAdd: true,
          canEdit: true,
          canDelete: true,
        }}
        pagination={false}
        showSearchBar={true}
      />
    </div>
  );
}
