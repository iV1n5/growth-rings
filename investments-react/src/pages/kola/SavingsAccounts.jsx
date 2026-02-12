import React, { useState, useCallback, useEffect } from "react";
import { EditableTable } from "../../components/tables";
import axiosService from "../../helpers/axios";
import { createStringSorter, createNumberSorter, createDateSorter } from "../../utils";
import dayjs from "dayjs";

const API_ENDPOINTS = {
  list: "nala/api/savings-accounts/",
  create: "nala/api/savings-accounts/",
  update: "nala/api/savings-accounts/",
  delete: "nala/api/savings-accounts/",
};

export default function SavingsAccounts() {
  const [data, setData] = useState([]);
  const [platforms, setPlatforms] = useState([]);
  const [loading, setLoading] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);

    try {
      const [accountsRes, platformsRes] = await Promise.all([
        axiosService.get(API_ENDPOINTS.list),
        axiosService.get("nala/api/trading-platforms/"),
      ]);
      setData(accountsRes.data);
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

  // Convert percentage from decimal (0.045) to display (4.5) when editing
  const customEdit = useCallback((formValues) => {
    if (formValues.yearly_interest_percentage != null) {
      formValues.yearly_interest_percentage = Number(
        (Number(formValues.yearly_interest_percentage) * 100).toFixed(4)
      );
    }
    return formValues;
  }, []);

  // Convert percentage from display (4.5) to decimal (0.045) when saving
  const customSave = useCallback((record) => {
    const savedRecord = { ...record };
    if (savedRecord.yearly_interest_percentage != null) {
      savedRecord.yearly_interest_percentage =
        Number(savedRecord.yearly_interest_percentage) / 100;
    }
    return savedRecord;
  }, []);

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
      title: "Start Date",
      dataIndex: "start_date",
      key: "start_date",
      inputType: "datepicker",
      required: true,
      width: "9em",
      align: "center",
      sorter: createDateSorter("start_date"),
      showSorterTooltip: false,
      render: (value) => (value ? dayjs(value).format("DD.MM.YYYY") : ""),
    },
    {
      title: "Platform",
      dataIndex: "trading_platform",
      key: "trading_platform",
      inputType: "select",
      required: false,
      width: "9em",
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
      title: "Name",
      dataIndex: "name",
      key: "name",
      inputType: "input",
      required: true,
      width: "15em",
      align: "left",
      sorter: createStringSorter("name"),
      showSorterTooltip: false,
    },
    {
      title: "Amount (€)",
      dataIndex: "amount",
      key: "amount",
      inputType: "decimal",
      required: true,
      width: "10em",
      align: "right",
      sorter: createNumberSorter("amount"),
      showSorterTooltip: false,
      render: (value) =>
        value != null
          ? Number(value).toLocaleString("de-DE", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            }) + " €"
          : "",
    },
    {
      title: "Duration (months)",
      dataIndex: "duration_months",
      key: "duration_months",
      inputType: "number",
      required: true,
      width: "10em",
      align: "right",
      sorter: createNumberSorter("duration_months"),
      showSorterTooltip: false,
    },
    {
      title: "Yearly Interest %",
      dataIndex: "yearly_interest_percentage",
      key: "yearly_interest_percentage",
      inputType: "decimal",
      suffix: "%",
      required: true,
      width: "12em",
      align: "right",
      sorter: createNumberSorter("yearly_interest_percentage"),
      showSorterTooltip: false,
      render: (value) =>
        value ? (Number(value) * 100).toFixed(2) + " %" : "",
    },
  ];

  return (
    <div>
      <h1>Saving Accounts</h1>
      <EditableTable
        columns={columns}
        apiEndpoints={API_ENDPOINTS}
        initialData={data}
        onDataChange={setData}
        showActions={true}
        customEdit={customEdit}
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
