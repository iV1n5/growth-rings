import React, { useState, useMemo, useCallback, useEffect } from "react";
import { EditableTable } from "../../components/tables";
import axiosService from "../../helpers/axios";
import {
  createStringSorter,
  createNumberSorter,
  createDateSorter,
} from "../../utils";
import dayjs from "dayjs";

const API_ENDPOINTS = {
  list: "nala/api/savings-performance/",
  create: "nala/api/savings-performance/",
  update: "nala/api/savings-performance/",
  delete: "nala/api/savings-performance/",
};

// Helper function to format currency with thousands separator
const formatCurrency = (value, decimals = 2) => {
  if (!value && value !== 0) return "";
  return Number(value).toLocaleString('it-IT', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
};

export default function SavingsPerformance() {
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

  // Calculate summary data
  const summaryData = useMemo(() => {
    if (data.length === 0) return {};

    const totals = data.reduce(
      (acc, record) => ({
        sum_deposits: acc.sum_deposits + (record.sum_deposits || 0),
        sum_withdrawals: acc.sum_withdrawals + (record.sum_withdrawals || 0),
        sum_fees: acc.sum_fees + (record.sum_fees || 0),
        principal: acc.principal + (record.principal || 0),
        interest_value_gross:
          acc.interest_value_gross + (record.interest_value_gross || 0),
        tax_value: acc.tax_value + (record.tax_value || 0),
        interest_value_net:
          acc.interest_value_net + (record.interest_value_net || 0),
        total_value_gross:
          acc.total_value_gross + (record.total_value_gross || 0),
        total_value_net:
          acc.total_value_net + (record.total_value_net || 0),
      }),
      {
        sum_deposits: 0,
        sum_withdrawals: 0,
        sum_fees: 0,
        principal: 0,
        interest_value_gross: 0,
        tax_value: 0,
        interest_value_net: 0,
        total_value_gross: 0,
        total_value_net: 0,
      },
    );

    // Calculate average interest percentages
    const avgInterestPercentageGross = totals.principal > 0
      ? (totals.interest_value_gross / totals.principal * 100)
      : 0;

    const avgInterestPercentageNet = totals.principal > 0
      ? (totals.interest_value_net / totals.principal * 100)
      : 0;

    return {
      sum_deposits: formatCurrency(totals.sum_deposits, 2) + " €",
      sum_withdrawals: formatCurrency(totals.sum_withdrawals, 2) + " €",
      sum_fees: formatCurrency(totals.sum_fees, 2) + " €",
      principal: formatCurrency(totals.principal, 2) + " €",
      interest_value_gross: formatCurrency(totals.interest_value_gross, 2) + " €",
      tax_value: formatCurrency(totals.tax_value, 2) + " €",
      interest_value_net: formatCurrency(totals.interest_value_net, 2) + " €",
      total_value_gross: formatCurrency(totals.total_value_gross, 2) + " €",
      total_value_net: formatCurrency(totals.total_value_net, 2) + " €",
      interest_percentage_gross: formatCurrency(avgInterestPercentageGross, 2) + " %",
      interest_percentage_net: formatCurrency(avgInterestPercentageNet, 2) + " %",
    };
  }, [data]);

  const summaryRows = useMemo(
    () => [
      {
        label: "Total",
        columns: [
          "sum_deposits",
          "sum_withdrawals",
          "sum_fees",
          "principal",
          "interest_value_gross",
          "tax_value",
          "interest_value_net",
          "total_value_gross",
          "total_value_net",
          "interest_percentage_gross",
          "interest_percentage_net",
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
      title: "Savings Account",
      dataIndex: "savings_account_name",
      key: "savings_account_name",
      width: "15em",
      align: "left",
      sorter: createStringSorter("savings_account_name"),
      showSorterTooltip: false,
      fixed: true,
    },
    {
      title: "Platform",
      dataIndex: "platform_name",
      key: "platform_name",
      width: "12em",
      align: "left",
      sorter: createStringSorter("platform_name"),
      showSorterTooltip: false,
    },
    {
      title: "Start Date",
      dataIndex: "start_date",
      key: "start_date",
      width: "10em",
      align: "center",
      sorter: createDateSorter("start_date"),
      showSorterTooltip: false,
      render: (value) => (value ? dayjs(value).format("DD.MM.YYYY") : ""),
    },
    {
      title: "End Date",
      dataIndex: "end_date",
      key: "end_date",
      width: "10em",
      align: "center",
      sorter: createDateSorter("end_date"),
      showSorterTooltip: false,
      render: (value) => (value ? dayjs(value).format("DD.MM.YYYY") : ""),
    },
    {
      title: "Duration",
      dataIndex: "duration_display",
      key: "duration_display",
      width: "10em",
      align: "center",
      sorter: createNumberSorter("duration_months"),
      showSorterTooltip: false,
    },
    {
      title: "Deposits",
      dataIndex: "sum_deposits",
      key: "sum_deposits",
      width: "10em",
      align: "right",
      sorter: createNumberSorter("sum_deposits"),
      showSorterTooltip: false,
      render: (value) => (value ? formatCurrency(value, 2) + " €" : ""),
    },
    {
      title: "Withdrawals",
      dataIndex: "sum_withdrawals",
      key: "sum_withdrawals",
      width: "10em",
      align: "right",
      sorter: createNumberSorter("sum_withdrawals"),
      showSorterTooltip: false,
      render: (value) => (value ? formatCurrency(value, 2) + " €" : ""),
    },
    {
      title: "Fees",
      dataIndex: "sum_fees",
      key: "sum_fees",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("sum_fees"),
      showSorterTooltip: false,
      render: (value) => (value ? formatCurrency(value, 2) + " €" : ""),
    },
    {
      title: "Principal",
      dataIndex: "principal",
      key: "principal",
      width: "10em",
      align: "right",
      sorter: createNumberSorter("principal"),
      showSorterTooltip: false,
      render: (value) => (value ? formatCurrency(value, 2) + " €" : ""),
    },
    {
      title: "Yearly Interest %",
      dataIndex: "yearly_interest_percentage",
      key: "yearly_interest_percentage",
      width: "10em",
      align: "right",
      sorter: createNumberSorter("yearly_interest_percentage"),
      showSorterTooltip: false,
      render: (value) => (value ? formatCurrency(value, 2) + " %" : ""),
    },
    {
      title: "Interest % (Gross)",
      dataIndex: "interest_percentage_gross",
      key: "interest_percentage_gross",
      width: "12em",
      align: "right",
      sorter: createNumberSorter("interest_percentage_gross"),
      showSorterTooltip: false,
      render: (value) => (value ? formatCurrency(value, 2) + " %" : ""),
    },
    {
      title: "Interest € (Gross)",
      dataIndex: "interest_value_gross",
      key: "interest_value_gross",
      width: "12em",
      align: "right",
      sorter: createNumberSorter("interest_value_gross"),
      showSorterTooltip: false,
      render: (value) => (value ? formatCurrency(value, 2) + " €" : ""),
    },
    {
      title: "Tax %",
      dataIndex: "tax_percentage",
      key: "tax_percentage",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("tax_percentage"),
      showSorterTooltip: false,
      render: (value) => (value ? formatCurrency(value, 2) + " %" : ""),
    },
    {
      title: "Tax €",
      dataIndex: "tax_value",
      key: "tax_value",
      width: "8em",
      align: "right",
      sorter: createNumberSorter("tax_value"),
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
      render: (value) => (value ? formatCurrency(value, 2) + " %" : ""),
    },
    {
      title: "Interest € (Net)",
      dataIndex: "interest_value_net",
      key: "interest_value_net",
      width: "12em",
      align: "right",
      sorter: createNumberSorter("interest_value_net"),
      showSorterTooltip: false,
      render: (value) => (value ? formatCurrency(value, 2) + " €" : ""),
    },
    {
      title: "Total Value (Gross)",
      dataIndex: "total_value_gross",
      key: "total_value_gross",
      width: "14em",
      align: "right",
      sorter: createNumberSorter("total_value_gross"),
      showSorterTooltip: false,
      render: (value) => (value ? formatCurrency(value, 2) + " €" : ""),
    },
    {
      title: "Total Value (Net)",
      dataIndex: "total_value_net",
      key: "total_value_net",
      width: "14em",
      align: "right",
      sorter: createNumberSorter("total_value_net"),
      showSorterTooltip: false,
      render: (value) => (value ? formatCurrency(value, 2) + " €" : ""),
    },
  ];

  return (
    <div>
      <h1>Savings Performance</h1>
      <EditableTable
        columns={columns}
        apiEndpoints={API_ENDPOINTS}
        scroll={{ x: "max-content" }}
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
  );
}
