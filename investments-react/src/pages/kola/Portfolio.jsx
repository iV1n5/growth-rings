import React, { useState, useMemo, useCallback, useEffect } from "react";
import { EditableTable } from "../../components/tables";
import axiosService from "../../helpers/axios";
import { createStringSorter, createNumberSorter } from "../../utils";
import { Typography } from "antd";

const { Text } = Typography;

const API_ENDPOINTS = {
  list: "nala/api/portfolio/",
  create: "nala/api/portfolio/",
  update: "nala/api/portfolio/",
  delete: "nala/api/portfolio/",
};

const formatCurrency = (value, decimals = 2) => {
  if (!value && value !== 0) return "";
  return Number(value).toLocaleString("it-IT", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
};

export default function Portfolio() {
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

  const summaryData = useMemo(() => {
    if (data.length === 0) return {};

    const totals = data.reduce(
      (acc, record) => ({
        invested: acc.invested + (record.invested || 0),
        interest_value_net:
          acc.interest_value_net + (record.interest_value_net || 0),
        current_value: acc.current_value + (record.current_value || 0),
      }),
      { invested: 0, interest_value_net: 0, current_value: 0 },
    );

    const totalInterestPercentage =
      totals.invested > 0
        ? (totals.interest_value_net / totals.invested) * 100
        : 0;

    return {
      invested: formatCurrency(totals.invested, 2) + " €",
      interest_percentage_net: <Text type={totalInterestPercentage > 0 ? "success" : totalInterestPercentage < 0 ? "danger" : undefined}>{formatCurrency(totalInterestPercentage, 2)} %</Text>,
      interest_value_net: <Text type={totals.interest_value_net > 0 ? "success" : totals.interest_value_net < 0 ? "danger" : undefined}>{formatCurrency(totals.interest_value_net, 2)} €</Text>,
      current_value: formatCurrency(totals.current_value, 2) + " €",
    };
  }, [data]);

  const summaryRows = useMemo(
    () => [
      {
        label: "Total",
        columns: [
          "invested",
          "interest_percentage_net",
          "interest_value_net",
          "current_value",
        ],
        data: summaryData,
        style: {
          backgroundColor: "#fafafa",
          fontWeight: "bold",
          borderTop: "2px solid #d9d9d9",
        },
      },
    ],
    [summaryData],
  );

  const columns = [
    {
      title: "Type",
      dataIndex: "type",
      key: "type",
      width: "6em",
      align: "center",
      sorter: createStringSorter("type"),
      showSorterTooltip: false,
    },
    {
      title: "Name",
      dataIndex: "name",
      key: "name",
      width: "12em",
      align: "left",
      sorter: createStringSorter("name"),
      showSorterTooltip: false,
      fixed: true,
    },
    {
      title: "Invested",
      dataIndex: "invested",
      key: "invested",
      width: "10em",
      align: "right",
      sorter: createNumberSorter("invested"),
      showSorterTooltip: false,
      render: (value) => (value ? formatCurrency(value, 2) + " €" : ""),
    },
    {
      title: "Interest % (Net)",
      dataIndex: "interest_percentage_net",
      key: "interest_percentage_net",
      width: "12em",
      align: "right",
      sorter: createNumberSorter("interest_percentage_net"),
      showSorterTooltip: false,
      render: (value) => value ? <Text type={value > 0 ? "success" : value < 0 ? "danger" : undefined}>{formatCurrency(value, 2)} %</Text> : "",
    },
    {
      title: "Interest (Net)",
      dataIndex: "interest_value_net",
      key: "interest_value_net",
      width: "10em",
      align: "right",
      sorter: createNumberSorter("interest_value_net"),
      showSorterTooltip: false,
      render: (value) => value ? <Text type={value > 0 ? "success" : value < 0 ? "danger" : undefined}>{formatCurrency(value, 2)} €</Text> : "",
    },
    {
      title: "Current Value",
      dataIndex: "current_value",
      key: "current_value",
      width: "10em",
      align: "right",
      sorter: createNumberSorter("current_value"),
      showSorterTooltip: false,
      render: (value) => (value ? formatCurrency(value, 2) + " €" : ""),
    },
  ];

  return (
    <div>
      <h1>Portfolio</h1>
      <div style={{ display: "inline-block" }}>
      <EditableTable
        columns={columns}
        apiEndpoints={API_ENDPOINTS}
        initialData={data}
        onDataChange={setData}
        showActions={false}
        permissions={{
          canAdd: false,
          canEdit: false,
          canDelete: false,
        }}
        pagination={false}
        showSearchBar={true}
        summaryRows={summaryRows}
        summaryLabelColumnIndex={0}
      />
      </div>
    </div>
  );
}
