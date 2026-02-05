import React, { useCallback, useEffect, useMemo } from "react";
import { Button, Space, Select, Divider } from "antd";
import dayjs from "dayjs";
import isoWeek from "dayjs/plugin/isoWeek";
import isoWeeksInYear from "dayjs/plugin/isoWeeksInYear";
import { RightOutlined, LeftOutlined } from "@ant-design/icons";

// Enable ISO week plugins
dayjs.extend(isoWeek);
dayjs.extend(isoWeeksInYear);

const WeekSelector = ({
  selectedYear,
  setSelectedYear,
  selectedWeek,
  setSelectedWeek,
  onPastChange = null,
}) => {
  // Memoize the current date to avoid recalculating on every render
  const currentDate = useMemo(() => dayjs(), []);

  useEffect(() => {
    const selectedDate = dayjs()
      .year(selectedYear)
      .isoWeek(selectedWeek)
      .startOf("isoWeek");

    const weeksDifference = currentDate.diff(selectedDate, "weeks");

    // Consider it "past" if it's in the past BUT NOT the immediately previous week
    // weeksDifference = 0: current week
    // weeksDifference = 1: previous week (not considered "past")
    // weeksDifference > 1: older weeks (considered "past")
    const isPast = weeksDifference > 1;

    // If onPastChange prop is provided, call it with the new value
    if (onPastChange) {
      onPastChange(isPast);
    }
  }, [selectedYear, selectedWeek, onPastChange, currentDate]);

  const handleYearChange = useCallback(
    (value) => {
      setSelectedYear(value);
    },
    [setSelectedYear]
  );

  const handleWeekChange = useCallback(
    (value) => {
      setSelectedWeek(value);
    },
    [setSelectedWeek]
  );

  const nextWeek = useCallback(() => {
    const nextWeekDate = dayjs()
      .year(selectedYear)
      .isoWeek(selectedWeek)
      .add(1, "week");

    setSelectedYear(nextWeekDate.year());
    setSelectedWeek(nextWeekDate.isoWeek());
  }, [selectedYear, selectedWeek, setSelectedYear, setSelectedWeek]);

  const prevWeek = useCallback(() => {
    const prevWeekDate = dayjs()
      .year(selectedYear)
      .isoWeek(selectedWeek)
      .subtract(1, "week");

    // Don't go before 2024
    if (prevWeekDate.year() < 2024) return;

    setSelectedYear(prevWeekDate.year());
    setSelectedWeek(prevWeekDate.isoWeek());
  }, [selectedYear, selectedWeek, setSelectedYear, setSelectedWeek]);

  // Memoize year options to avoid recalculation
  const yearOptions = useMemo(() => {
    const currentYear = currentDate.year();
    const maxYear = Math.max(selectedYear, currentYear);

    return Array.from({ length: 3 }, (_, index) => ({
      value: index + 2025,
      label: index + 2025,
    }));
  }, [selectedYear, currentDate]);

  // Memoize week options based on selected year
  const weekOptions = useMemo(() => {
    const weeksInYear = dayjs().year(selectedYear).isoWeeksInYear();

    return Array.from({ length: weeksInYear }, (_, index) => ({
      label: `KW ${index + 1}`,
      value: index + 1,
    }));
  }, [selectedYear]);

  return (
    <Space>
      <Select
        value={selectedYear}
        style={{ width: 80 }}
        size="small"
        onChange={handleYearChange}
        options={yearOptions}
      />
      <Space>
        <Divider type="vertical" />
        <Button size="small" icon={<LeftOutlined />} onClick={prevWeek} />
        <Select
          style={{ width: "6em" }}
          size="small"
          onChange={handleWeekChange}
          className="bold-select"
          value={selectedWeek}
          options={weekOptions}
        />
        <Button size="small" icon={<RightOutlined />} onClick={nextWeek} />
      </Space>
    </Space>
  );
};

export default WeekSelector;
