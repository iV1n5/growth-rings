import React, { useState, useCallback, useEffect, useMemo } from "react";
import { EditableTable } from "../../components/tables";
import axiosService from "../../helpers/axios";
import { createStringSorter, createNumberSorter, createDateSorter } from "../../utils";
import dayjs from "dayjs";
import { Tag, Segmented } from "antd";
import { usePrivacy } from "../../hooks/privacyContext";
import { useUserFilter } from "../../hooks/userFilterContext";
import FormatListNumberedIcon from "@mui/icons-material/FormatListNumbered";

// Maturity date: start date plus the fixed term. Null while the row is
// incomplete (e.g. a new row being edited).
const endDateOf = (record) =>
  record.start_date && record.duration_months != null
    ? dayjs(record.start_date).add(record.duration_months, "month")
    : null;

// Incomplete rows sort last.
const compareEndDates = (a, b) => {
  const endA = endDateOf(a)?.valueOf() ?? Number.MAX_SAFE_INTEGER;
  const endB = endDateOf(b)?.valueOf() ?? Number.MAX_SAFE_INTEGER;
  return endA - endB;
};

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
  const [virtualFilter, setVirtualFilter] = useState("all");
  const { formatMoney } = usePrivacy();
  const { effectiveUserIds, users: allUsers, currentUserId } = useUserFilter();

  const fetchData = useCallback(async () => {
    setLoading(true);

    try {
      const [accountsRes, platformsRes] = await Promise.all([
        axiosService.get(API_ENDPOINTS.list, {
          // Always fetch every row; the All/Real/Virtual filter is applied
          // client-side below.
          params: {
            user_ids: effectiveUserIds.join(","),
            include_virtual: true,
          },
        }),
        axiosService.get("nala/api/trading-platforms/"),
      ]);
      setData(accountsRes.data);
      setPlatforms(platformsRes.data);
    } catch (error) {
      console.error("Failed to fetch data:", error);
    } finally {
      setLoading(false);
    }
  }, [effectiveUserIds]);

  const filteredData = useMemo(() => {
    if (virtualFilter === "virtual") return data.filter((r) => r.virtual);
    if (virtualFilter === "real") return data.filter((r) => !r.virtual);
    return data;
  }, [data, virtualFilter]);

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

  // Convert percentage from display (4.5) to decimal (0.045) when saving.
  // Round to 4 decimals (the model's decimal_places): plain float division
  // gives e.g. 2.9 / 100 = 0.028999999999999998, which DRF rejects.
  const customSave = useCallback((record) => {
    const savedRecord = { ...record };
    if (savedRecord.yearly_interest_percentage != null) {
      savedRecord.yearly_interest_percentage = Number(
        (Number(savedRecord.yearly_interest_percentage) / 100).toFixed(4)
      );
    }
    return savedRecord;
  }, []);

  const columns = [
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
      title: "Name",
      dataIndex: "name",
      key: "name",
      inputType: "input",
      required: false,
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
      render: (value) => (value != null ? formatMoney(value, 2) : ""),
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
      title: "End Date",
      key: "end_date",
      editable: false,
      width: "9em",
      align: "center",
      sorter: compareEndDates,
      showSorterTooltip: false,
      render: (_, record) => endDateOf(record)?.format("DD.MM.YYYY") ?? "",
    },
    {
      title: "Status",
      key: "status",
      editable: false,
      width: "8em",
      align: "center",
      sorter: compareEndDates,
      showSorterTooltip: false,
      render: (_, record) => {
        const endDate = endDateOf(record);
        if (!endDate) return "";
        const isRunning = dayjs().isBefore(endDate);
        return isRunning
          ? <Tag color="green">Running</Tag>
          : <Tag color="default">Completed</Tag>;
      },
    },
    {
      title: "Sim.",
      dataIndex: "virtual",
      key: "virtual",
      inputType: "switch",
      defaultValue: false,
      required: false,
      width: "5em",
      align: "center",
    },
  ];

  return (
    <div>
      <h1><FormatListNumberedIcon sx={{ fontSize: 28, verticalAlign: "middle", mr: 1, mb: "2px" }} /> Saving Accounts</h1>
      <EditableTable
        columns={columns}
        apiEndpoints={API_ENDPOINTS}
        initialData={filteredData}
        onDataChange={setData}
        loading={loading}
        showActions={true}
        customEdit={customEdit}
        customSave={customSave}
        permissions={{
          canAdd: true,
          canEdit: true,
          canDelete: true,
        }}
        extraHeaderRight={
          <Segmented
            value={virtualFilter}
            onChange={setVirtualFilter}
            options={[
              { label: "All", value: "all" },
              { label: "Real", value: "real" },
              { label: "Virtual", value: "virtual" },
            ]}
          />
        }
        pagination={false}
        showSearchBar={true}
        baseParams={{ user_ids: effectiveUserIds.join(",") }}
      />
    </div>
  );
}
