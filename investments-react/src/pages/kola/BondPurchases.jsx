import React, { useState, useCallback, useEffect, useRef, useMemo } from "react";
import { Tag, Alert, Segmented } from "antd";
import dayjs from "dayjs";
import { Link } from "react-router-dom";
import { EditableTable } from "../../components/tables";
import axiosService from "../../helpers/axios";
import { usePrivacy } from "../../hooks/privacyContext";
import { useUserFilter } from "../../hooks/userFilterContext";
import {
  createDateSorter,
  createNumberSorter,
  createStringSorter,
} from "../../utils";
import ReceiptLongIcon from "@mui/icons-material/ReceiptLong";

const API_ENDPOINTS = {
  list: "nala/api/bond-purchases/",
  create: "nala/api/bond-purchases/",
  update: "nala/api/bond-purchases/",
  delete: "nala/api/bond-purchases/",
};

export default function BondPurchases() {
  const [data, setData] = useState([]);
  const [bonds, setBonds] = useState([]);
  const [platforms, setPlatforms] = useState([]);
  const [loading, setLoading] = useState(false);
  const [virtualFilter, setVirtualFilter] = useState("all");

  const { formatMoney } = usePrivacy();
  const { effectiveUserIds, users: allUsers, currentUserId } = useUserFilter();
  // currentUserId is fetched async by useUserFilter, but the EditableTable
  // hook captures `columns` in a stale closure on the first render. Reading
  // through a ref ensures the function-style `defaultValue` always sees the
  // latest user id at click-of-Add time.
  const currentUserIdRef = useRef(currentUserId);
  useEffect(() => {
    currentUserIdRef.current = currentUserId;
  }, [currentUserId]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [purchasesRes, bondsRes, platformsRes] = await Promise.all([
        axiosService.get(API_ENDPOINTS.list, {
          // Always fetch every row; the All/Real/Virtual filter is applied
          // client-side below.
          params: {
            user_ids: effectiveUserIds.join(","),
            include_virtual: true,
          },
        }),
        axiosService.get("nala/api/bonds/"),
        axiosService.get("nala/api/trading-platforms/"),
      ]);
      setData(purchasesRes.data);
      setBonds(bondsRes.data);
      setPlatforms(platformsRes.data);
    } catch (e) {
      console.error("Failed to fetch:", e);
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

  // The user enters cash + price; the backend stores nominal + price.
  // customEdit derives a virtual `cash_invested` for the form when entering
  // edit mode, customSave converts it back to `nominal_amount` on save.
  const customEdit = useCallback((formValues) => {
    const nominal = Number(formValues.nominal_amount) || 0;
    const price = Number(formValues.purchase_price) || 0;
    formValues.cash_invested =
      price > 0 ? Number(((nominal * price) / 100).toFixed(2)) : 0;
    // Trim trailing zeros so the input shows "99.84" instead of "99.8400".
    if (formValues.purchase_price != null) {
      formValues.purchase_price = Number(formValues.purchase_price);
    }
    return formValues;
  }, []);

  const customSave = useCallback((record) => {
    const saved = { ...record };
    const cash = Number(saved.cash_invested) || 0;
    const price = Number(saved.purchase_price) || 0;
    saved.nominal_amount =
      price > 0 ? Number((cash / (price / 100)).toFixed(2)) : 0;
    delete saved.cash_invested;
    return saved;
  }, []);

  const columns = [
    {
      title: "Date",
      dataIndex: "purchase_date",
      key: "purchase_date",
      inputType: "datepicker",
      required: true,
      width: "12em",
      align: "center",
      sorter: createDateSorter("purchase_date"),
      showSorterTooltip: false,
      render: (v) => (v ? dayjs(v).format("DD.MM.YYYY") : ""),
    },
    {
      title: "Bond",
      dataIndex: "bond",
      key: "bond",
      inputType: "select",
      required: true,
      // width: "16em",
      align: "left",
      options: bonds.map((b) => ({
        value: b.id,
        label: b.name,
      })),
      render: (_, r) => r.bond_name || "",
      sorter: createStringSorter("bond_name"),
      showSorterTooltip: false,
    },
    // {
    //   title: "Maturity",
    //   key: "bond_maturity_date",
    //   editable: false,
    //   width: "9em",
    //   align: "center",
    //   sorter: createDateSorter("bond_maturity_date"),
    //   showSorterTooltip: false,
    //   render: (_, r) =>
    //     r.bond_maturity_date
    //       ? dayjs(r.bond_maturity_date).format("DD.MM.YYYY")
    //       : "",
    // },
    {
      title: "Invested",
      dataIndex: "cash_invested",
      key: "cash_invested",
      inputType: "decimal",
      prefix: "€",
      required: true,
      width: "8em",
      align: "right",
      sorter: createNumberSorter("cash_paid_clean"),
      showSorterTooltip: false,
      // Read-only display reads from the backend's computed `cash_paid_clean`
      // (= nominal × price / 100). Edit mode reads from the virtual form
      // field `cash_invested` populated by customEdit.
      render: (_, r) =>
        r.cash_paid_clean != null
          ? "€ " + formatMoney(r.cash_paid_clean, 2, "").trim()
          : "",
    },
    {
      title: "Price",
      dataIndex: "purchase_price",
      key: "purchase_price",
      inputType: "decimal",
      suffix: "%",
      required: true,
      width: "8em",
      align: "right",
      sorter: createNumberSorter("purchase_price"),
      showSorterTooltip: false,
      render: (v) => (v != null ? Number(v) + " %" : ""),
    },
    {
      title: "Nominal",
      key: "nominal_amount",
      editable: false,
      width: "7em",
      align: "right",
      sorter: createNumberSorter("nominal_amount"),
      showSorterTooltip: false,
      render: (_, r) =>
        r.nominal_amount != null
          ? "€ " + formatMoney(r.nominal_amount, 2, "").trim()
          : "",
    },
    {
      title: "Accrued",
      dataIndex: "accrued_interest_paid",
      key: "accrued_interest_paid",
      inputType: "decimal",
      prefix: "€",
      defaultValue: 0,
      required: false,
      width: "8em",
      align: "right",
      sorter: createNumberSorter("accrued_interest_paid"),
      showSorterTooltip: false,
      render: (v) =>
        v != null ? "€ " + formatMoney(v, 2, "").trim() : "",
    },
    {
      title: "Fee",
      dataIndex: "commission",
      key: "commission",
      inputType: "decimal",
      prefix: "€",
      defaultValue: 0,
      required: false,
      width: "6em",
      align: "right",
      sorter: createNumberSorter("commission"),
      showSorterTooltip: false,
      render: (v) =>
        v != null ? "€ " + formatMoney(v, 2, "").trim() : "",
    },
    {
      title: "Platform",
      dataIndex: "trading_platform",
      key: "trading_platform",
      inputType: "select",
      required: true,
      width: "10em",
      align: "left",
      options: platforms.map((p) => ({ value: p.id, label: p.name })),
      render: (_, r) => r.trading_platform_name || "",
      sorter: createStringSorter("trading_platform_name"),
      showSorterTooltip: false,
    },
    {
      title: "User",
      dataIndex: "user",
      key: "user",
      inputType: "select",
      defaultValue: () => currentUserIdRef.current,
      required: false,
      width: "8em",
      align: "center",
      options: allUsers.map((u) => ({ value: u.id, label: u.name })),
      render: (_, r) => r.user_name || "",
      sorter: createStringSorter("user_name"),
      showSorterTooltip: false,
    },
    {
      title: "Status",
      key: "status",
      editable: false,
      width: "6em",
      align: "center",
      sorter: createDateSorter("bond_maturity_date"),
      showSorterTooltip: false,
      render: (_, r) => {
        if (!r.bond_maturity_date) return null;
        const running = dayjs().isBefore(dayjs(r.bond_maturity_date));
        return running ? <Tag color="green">Running</Tag> : <Tag>Matured</Tag>;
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
      <h1>
        <ReceiptLongIcon
          sx={{ fontSize: 28, verticalAlign: "middle", mr: 1, mb: "2px" }}
        />{" "}
        Bond Purchases
      </h1>

      {bonds.length === 0 && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          message={
            <span>
              No bonds in the catalog yet. Create one in{" "}
              <Link to="/bonds/">Bond Catalog</Link> first, then come back here
              to record the purchase.
            </span>
          }
        />
      )}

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
          canAdd: bonds.length > 0,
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
