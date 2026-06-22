import React, { useState, useCallback, useEffect } from "react";
import { EditableTable } from "../../components/tables";
import axiosService from "../../helpers/axios";
import {
  createStringSorter,
  createNumberSorter,
  createDateSorter,
} from "../../utils";
import dayjs from "dayjs";
import {
  Modal,
  Button,
  InputNumber,
  Table,
  Switch,
  Tag,
  Typography,
  Alert,
  message,
} from "antd";
import DescriptionIcon from "@mui/icons-material/Description";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import AddIcon from "@mui/icons-material/Add";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";

const { Text } = Typography;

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

// Schedule modal: the coupon is entered per coupon period, so the column label
// reflects the bond's frequency (e.g. semiannual → "Coupon / semester").
const COUPON_PERIOD_LABEL = {
  1: "Coupon / year",
  2: "Coupon / semester",
  4: "Coupon / quarter",
  12: "Coupon / month",
};
const couponPeriodLabel = (freq) =>
  COUPON_PERIOD_LABEL[freq] || "Coupon / period";

// Duration unit for the schedule (matches the coupon frequency).
const PERIOD_UNIT = { 1: "Years", 2: "Semesters", 4: "Quarters", 12: "Months" };
const periodUnitLabel = (freq) => PERIOD_UNIT[freq] || "Periods";

// "2 % → 4,3 %" — first and last coupon rate of a step-up schedule.
const stepRateRange = (steps) => {
  if (!steps || steps.length === 0) return "";
  const fmt = (r) =>
    Number(r).toLocaleString("it-IT", { maximumFractionDigits: 4 });
  const first = fmt(steps[0].coupon_rate);
  const last = fmt(steps[steps.length - 1].coupon_rate);
  return `${first}% → ${last}%`;
};

// Sort value for the Coupon column: fixed bonds by their rate, step-up bonds
// by their final (last step) rate — coupon_rate is 0 for step-up bonds.
const couponSortValue = (bond) => {
  const steps = bond.coupon_steps;
  if (bond.is_step_up && steps?.length) {
    return Number(steps[steps.length - 1].coupon_rate) || 0;
  }
  return Number(bond.coupon_rate) || 0;
};

// Total coupon periods the bond pays over its life (issue → maturity).
const lifeInPeriods = (bond) => {
  if (!bond.issue_date || !bond.maturity_date) return null;
  const years = Math.round(
    dayjs(bond.maturity_date).diff(dayjs(bond.issue_date), "year", true),
  );
  return years * (bond.coupon_frequency || 1);
};

// True unless the step periods are known to fall short of the bond's life.
// Can't verify without both dates → treat as covered.
const stepsCoverLife = (bond) => {
  const life = lifeInPeriods(bond);
  if (life == null) return true;
  const total = (bond.coupon_steps || []).reduce(
    (a, s) => a + (Number(s.periods) || 0),
    0,
  );
  return total >= life;
};

export default function Bonds() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);

  // Coupon-schedule modal (step-up bonds): the bond being edited + its local
  // list of {periods, coupon_rate} rows. ordinal is assigned server-side.
  const [scheduleBond, setScheduleBond] = useState(null);
  const [steps, setSteps] = useState([]);
  const [savingSteps, setSavingSteps] = useState(false);
  // Bumped when the step-up switch is toggled mid-edit, to re-render the table
  // so the Coupon cell re-evaluates its (live) disabled state.
  const [, bumpEditTick] = useState(0);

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

  const openSchedule = useCallback((bond) => {
    // The schedule is entered/displayed as the coupon paid *per period*, but
    // stored as the annual rate (the engine divides by frequency). Convert the
    // stored annual rate back to per-period for editing.
    const freq = bond.coupon_frequency || 1;
    const existing = (bond.coupon_steps || []).map((s) => ({
      periods: s.periods,
      coupon_rate: Number(s.coupon_rate) / freq,
    }));
    // A step-up needs at least two steps — always show two, even on a fresh
    // schedule, and the first two can't be removed (see removeStep).
    while (existing.length < 2) existing.push({ periods: 1, coupon_rate: 0 });
    setScheduleBond(bond);
    setSteps(existing);
  }, []);

  const updateStep = (index, field, value) =>
    setSteps((prev) =>
      prev.map((s, i) => (i === index ? { ...s, [field]: value } : s)),
    );
  const addStep = () =>
    setSteps((prev) => [...prev, { periods: 1, coupon_rate: 0 }]);
  const removeStep = (index) =>
    setSteps((prev) =>
      index < 2 ? prev : prev.filter((_, i) => i !== index),
    );

  const saveSchedule = useCallback(async () => {
    if (!scheduleBond) return;
    setSavingSteps(true);
    try {
      // Entered as the coupon paid per period; stored as the annual rate
      // (× frequency), which the engine then divides back by frequency.
      const freq = scheduleBond.coupon_frequency || 1;
      await axiosService.patch(`${API_ENDPOINTS.update}${scheduleBond.id}/`, {
        is_step_up: true,
        coupon_steps: steps.map((s) => ({
          periods: Number(s.periods) || 0,
          coupon_rate: (Number(s.coupon_rate) || 0) * freq,
        })),
      });
      setScheduleBond(null);
      await fetchData();
    } catch (e) {
      console.error("Failed to save coupon schedule:", e);
      message.error("Failed to save coupon schedule");
    } finally {
      setSavingSteps(false);
    }
  }, [scheduleBond, steps, fetchData]);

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
      width: "10em",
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
      title: "",
      dataIndex: "is_step_up",
      key: "is_step_up",
      inputType: "switch",
      defaultValue: false,
      required: false,
      // labels for the editable form switch shown while the row is in edit mode
      checkedChildren: "step-up",
      unCheckedChildren: "fixed",
      size: "default",
      // Toggling the switch mid-edit re-renders the table so the Coupon cell
      // re-evaluates its disabled state against the live switch value.
      onFieldChange: () => bumpEditTick((t) => t + 1),
      width: "8em",
      align: "center",
      // View mode: read-only labelled display. Editing the row reveals the
      // editable form switch (above) — toggling there drives the Coupon cell.
      render: (v, r) => (
        <Switch
          checked={!!r.is_step_up}
          checkedChildren="step-up"
          unCheckedChildren="fixed"
          disabled
        />
      ),
    },
    {
      title: "Coupon",
      dataIndex: "coupon_rate",
      key: "coupon_rate",
      inputType: "decimal",
      suffix: "%",
      required: true,
      width: "7em",
      align: "right",
      sorter: (a, b) => couponSortValue(a) - couponSortValue(b),
      showSorterTooltip: false,
      // Step-up bonds have no single rate: disabling the cell makes the table
      // skip the number input and fall back to the render below (the calendar
      // icon / schedule summary) even while the row is being edited.
      disabled: (record) => !!record.is_step_up,
      // ...but keep the normal row background — the cell shows the calendar
      // button, not a greyed-out input.
      plainDisabled: true,
      // For step-up bonds the single rate is ignored — the cell becomes the
      // entry point to the schedule editor instead. It turns red when the
      // steps don't cover the bond's full life (a coupon gap before maturity).
      render: (v, r) => {
        // New, unsaved row: this render output is only displayed when the cell
        // is disabled (step-up toggled on) — a fixed new row shows its editable
        // input instead. The schedule editor needs a saved bond id, so prompt
        // to save first. (Checked before is_step_up because the new row's data
        // record still reads is_step_up=false; the toggle only updates the form.)
        if (!r.id)
          return (
            <Text
              type="secondary"
              italic
              style={{ fontSize: 12, display: "block", textAlign: "center" }}
            >
              save to edit
            </Text>
          );
        if (!r.is_step_up) return v != null ? Number(v) + " %" : "";
        const covered = stepsCoverLife(r);
        return (
          <Button
            type="link"
            size="small"
            danger={!covered}
            style={{ padding: 0, height: "auto" }}
            onClick={() => openSchedule(r)}
          >
            {r.coupon_steps?.length ? (
              `${stepRateRange(r.coupon_steps)}`
            ) : (
              <CalendarMonthIcon
                sx={{
                  fontSize: 18,
                  verticalAlign: "middle",
                  ...(covered ? {} : { color: "#ff4d4f" }),
                }}
              />
            )}
          </Button>
        );
      },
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
      {scheduleBond &&
        (() => {
          const hasIssue = !!scheduleBond.issue_date;
          const lifePeriods = lifeInPeriods(scheduleBond);
          const totalPeriods = steps.reduce(
            (a, s) => a + (Number(s.periods) || 0),
            0,
          );
          const covered = lifePeriods != null && totalPeriods === lifePeriods;
          const unit = periodUnitLabel(
            scheduleBond.coupon_frequency,
          ).toLowerCase();
          return (
            <Modal
              title={`Coupon schedule`}
              open
              onCancel={() => setScheduleBond(null)}
              onOk={saveSchedule}
              okText="Save schedule"
              okButtonProps={{
                disabled: !hasIssue || steps.length === 0,
                loading: savingSteps,
              }}
              width={560}
            >
              {!hasIssue && (
                <Alert
                  type="warning"
                  showIcon
                  style={{ marginBottom: 12 }}
                  message="This bond has no issue date"
                  description="Step-up boundaries are anchored at the issue date. Set 'Begins' on the bond first, then edit the schedule."
                />
              )}
              <Text type="secondary">
                {`${scheduleBond.name}`}
              </Text>
              <div style={{ marginTop: 12 }}>
                <Table
                  size="small"
                  pagination={false}
                  rowKey="_key"
                  dataSource={steps.map((s, i) => ({ ...s, _key: i }))}
                  columns={[
                    {
                      title: "Step",
                      width: 60,
                      align: "center",
                      render: (_, __, i) => i + 1,
                    },
                    {
                      title: periodUnitLabel(scheduleBond.coupon_frequency),
                      align: "center",
                      render: (_, s, i) => (
                        <InputNumber
                          min={1}
                          value={s.periods}
                          onChange={(v) => updateStep(i, "periods", v)}
                          style={{ width: 90 }}
                        />
                      ),
                    },
                    {
                      title: couponPeriodLabel(scheduleBond.coupon_frequency),
                      align: "center",
                      render: (_, s, i) => (
                        <InputNumber
                          min={0}
                          step={0.1}
                          value={s.coupon_rate}
                          onChange={(v) => updateStep(i, "coupon_rate", v)}
                          addonAfter="%"
                          style={{ width: 120 }}
                        />
                      ),
                    },
                    {
                      title: "",
                      width: 50,
                      align: "center",
                      // The first two steps are mandatory and can't be deleted.
                      render: (_, s, i) =>
                        i >= 2 ? (
                          <Button
                            type="text"
                            danger
                            onClick={() => removeStep(i)}
                            icon={<DeleteOutlineIcon sx={{ fontSize: 18 }} />}
                          />
                        ) : null,
                    },
                  ]}
                />
                <Button
                  type="dashed"
                  block
                  onClick={addStep}
                  icon={
                    <AddIcon sx={{ fontSize: 18, verticalAlign: "middle" }} />
                  }
                  style={{ marginTop: 8 }}
                >
                  Add step
                </Button>
              </div>
              {lifePeriods != null && (
                <div style={{ marginTop: 14 }}>
                  <Tag color={covered ? "green" : "orange"}>
                    Covers {totalPeriods} of {lifePeriods} {unit}
                  </Tag>
                  {!covered && (
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      any coupons past the last step use the last step's rate
                    </Text>
                  )}
                </div>
              )}
            </Modal>
          );
        })()}
    </div>
  );
}
