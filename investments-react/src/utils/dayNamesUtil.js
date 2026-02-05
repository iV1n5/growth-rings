export const getDayName = (dayIndex, t) => {
  const dayNames = [
    t("commissioning.weekdaysBIG.0"),
    t("commissioning.weekdaysBIG.1"),
    t("commissioning.weekdaysBIG.2"),
    t("commissioning.weekdaysBIG.3"),
    t("commissioning.weekdaysBIG.4"),
    t("commissioning.weekdaysBIG.5"),
    t("commissioning.weekdaysBIG.6"),
  ];

  return dayNames[dayIndex] || `${dayIndex + 1}`;
};
