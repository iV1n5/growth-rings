import React, { useState, useCallback, useEffect } from "react";
import { EditableTable } from "../../components/tables";
import axiosService from "../../helpers/axios";
import {
  createStringSorter,
  createNumberSorter,
  createDateSorter,
} from "../../utils";
import dayjs from "dayjs";
import DescriptionIcon from "@mui/icons-material/Description";

const API_ENDPOINTS = {
  list: "nala/api/bonds/",
  create: "nala/api/bonds/",
  update: "nala/api/bonds/",
  delete: "nala/api/bonds/",
};

const FREQ_OPTIONS = [
  { value: 0, label: "Zero coupon" },
  { value: 1, label: "Annual" },
  { value: 2, label: "Semiannual" },
  { value: 4, label: "Quarterly" },
  { value: 12, label: "Monthly" },
];

const freqLabel = (n) =>
  FREQ_OPTIONS.find((o) => o.value === n)?.label ?? `${n}×/y`;

export default function Bonds() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axiosService.get(API_ENDPOINTS.list);
      setData(res.data);
    } catch (e) {
      console.error("Failed to fetch bonds:", e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // tax_rate stored as decimal fraction (0.125), edited as percentage (12.5).
  // Also normalizes other decimal fields so the input shows the minimum
  // needed digits (e.g. "100" instead of "100.0000", "3.15" instead of
  // "3.1500"), since DRF serializes DecimalField with full decimal_places.
  const customEdit = useCallback((formValues) => {
    if (formValues.tax_rate != null) {
      formValues.tax_rate = Number(
        (Number(formValues.tax_rate) * 100).toFixed(4),
      );
    }
    if (formValues.coupon_rate != null) {
      formValues.coupon_rate = Number(formValues.coupon_rate);
    }
    if (formValues.redemption_price != null) {
      formValues.redemption_price = Number(formValues.redemption_price);
    }
    if (formValues.issue_price != null) {
      formValues.issue_price = Number(formValues.issue_price);
    }
    return formValues;
  }, []);

  const customSave = useCallback((record) => {
    const saved = { ...record };
    if (saved.tax_rate != null) {
      saved.tax_rate = Number(saved.tax_rate) / 100;
    }
    return saved;
  }, []);

  const columns = [
    {
      title: "Name",
      dataIndex: "name",
      key: "name",
      inputType: "input",
      required: true,
      // width: "16em",
      align: "left",
      sorter: createStringSorter("name"),
      showSorterTooltip: false,
    },
    {
      title: "ISIN",
      dataIndex: "isin",
      key: "isin",
      inputType: "input",
      required: true,
      width: "9em",
      align: "left",
      sorter: createStringSorter("isin"),
      showSorterTooltip: false,
    },
    {
      title: "Begins",
      dataIndex: "issue_date",
      key: "issue_date",
      inputType: "datepicker",
      required: false,
      width: "10em",
      align: "center",
      sorter: createDateSorter("issue_date"),
      showSorterTooltip: false,
      render: (v) => (v ? dayjs(v).format("DD.MM.YYYY") : ""),
    },
    {
      title: "Maturity",
      dataIndex: "maturity_date",
      key: "maturity_date",
      inputType: "datepicker",
      required: true,
      width: "10em",
      align: "center",
      sorter: createDateSorter("maturity_date"),
      showSorterTooltip: false,
      render: (v) => (v ? dayjs(v).format("DD.MM.YYYY") : ""),
    },
    {
      title: "Coupon",
      dataIndex: "coupon_rate",
      key: "coupon_rate",
      inputType: "decimal",
      suffix: "%",
      required: true,
      width: "8em",
      align: "right",
      sorter: createNumberSorter("coupon_rate"),
      showSorterTooltip: false,
      render: (v) => (v != null ? Number(v) + " %" : ""),
    },
    {
      title: "Frequency",
      dataIndex: "coupon_frequency",
      key: "coupon_frequency",
      inputType: "select",
      defaultValue: 2,
      required: true,
      width: "10em",
      align: "left",
      options: FREQ_OPTIONS,
      sorter: createNumberSorter("coupon_frequency"),
      showSorterTooltip: false,
      render: (v) => (v != null ? freqLabel(Number(v)) : ""),
    },
    {
      title: "Issued",
      dataIndex: "issue_price",
      key: "issue_price",
      inputType: "decimal",
      suffix: "%",
      defaultValue: 100,
      required: false,
      width: "7em",
      align: "right",
      sorter: createNumberSorter("issue_price"),
      showSorterTooltip: false,
      render: (v) => (v != null ? Number(v) + " %" : ""),
    },
    {
      title: "Redemption",
      dataIndex: "redemption_price",
      key: "redemption_price",
      inputType: "decimal",
      suffix: "%",
      defaultValue: 100,
      required: false,
      width: "9em",
      align: "right",
      sorter: createNumberSorter("redemption_price"),
      showSorterTooltip: false,
      render: (v) => (v != null ? Number(v) + " %" : ""),
    },
    {
      title: "Tax",
      dataIndex: "tax_rate",
      key: "tax_rate",
      inputType: "decimal",
      suffix: "%",
      // backend form (decimal fraction) — customEdit converts it to 12.5 for
      // display when the row enters edit mode
      defaultValue: 0.125,
      required: false,
      width: "6em",
      align: "right",
      sorter: createNumberSorter("tax_rate"),
      showSorterTooltip: false,
      render: (v) =>
        v != null ? (Number(v) * 100).toFixed(2) + " %" : "",
    },
  ];

  return (
    <div>
      <h1>
        <DescriptionIcon
          sx={{ fontSize: 28, verticalAlign: "middle", mr: 1, mb: "2px" }}
        />{" "}
        Bond Catalog
      </h1>
      <EditableTable
        columns={columns}
        apiEndpoints={API_ENDPOINTS}
        initialData={data}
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
        pagination={false}
        showSearchBar={true}
      />
    </div>
  );
}
