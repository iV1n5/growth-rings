import dayjs from "dayjs";
import { createStringSorter } from "./tableUtils";

export const getDateRangeStatus = (validFrom, validUntil) => {
  const today = dayjs().startOf("day");
  const fromDate = dayjs(validFrom).startOf("day");

  // If no valid_until, treat as open-ended (active if started)
  if (!validUntil) {
    if (today.isSameOrAfter(fromDate)) {
      return "active";
    } else {
      return "future";
    }
  }

  const untilDate = dayjs(validUntil).startOf("day");

  // Check if subscription is in the future
  if (today.isBefore(fromDate)) {
    return "future";
  }

  // Check if subscription is currently active
  if (today.isSameOrAfter(fromDate) && today.isSameOrBefore(untilDate)) {
    return "active";
  }

  // Otherwise it's inactive (past)
  return "inactive";
};

export const createDateRangeStatusSorter = (
  validFromField = "valid_from",
  validUntilField = "valid_until"
) => {
  return (a, b) => {
    const statusA = getDateRangeStatus(a[validFromField], a[validUntilField]);
    const statusB = getDateRangeStatus(b[validFromField], b[validUntilField]);

    // Define sort order: active > future > inactive
    const statusOrder = { active: 3, future: 2, inactive: 1 };

    return statusOrder[statusA] - statusOrder[statusB];
  };
};

export const createDateRangeStatusRenderer = (t, options = {}) => {
  const {
    validFromField = "valid_from",
    validUntilField = "valid_until",
    size = 12,
    statusConfig = {
      active: {
        color: "#52c41a", // Green
        tooltip: t("members.currently_active"),
      },
      future: {
        color: "#1890ff", // Blue
        tooltip: t("members.future_active"),
      },
      inactive: {
        color: "#d9d9d9", // Gray
        tooltip: t("members.currently_inactive"),
      },
    },
  } = options;

  return (_, record) => {
    const status = getDateRangeStatus(
      record[validFromField],
      record[validUntilField]
    );
    const config = statusConfig[status];

    return (
      <div
        style={{
          width: `${size}px`,
          height: `${size}px`,
          backgroundColor: config.color,
          borderRadius: "2px",
          margin: "0 auto",
        }}
        title={config.tooltip}
      />
    );
  };
};

export const isFieldDisabled = (record, allowNewRecords = true) => {
  // Allow editing for new records (key === -1) if allowNewRecords is true
  if (record.key === -1) {
    return !allowNewRecords;
  }

  // If can_be_deleted is undefined or null, allow editing
  if (record.can_be_deleted === undefined || record.can_be_deleted === null) {
    return false;
  }

  // Disable if record cannot be deleted
  return !record.can_be_deleted;
};
