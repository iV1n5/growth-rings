import React, { useCallback } from "react";
import { Button, Space, Select, Divider } from "antd";
import moment from "moment";
import { RightOutlined, LeftOutlined } from "@ant-design/icons";

const WeekSelector = ({
  selectedYear,
  setSelectedYear,
  selectedWeek,
  setSelectedWeek,
}) => {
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
    const nextWeekMoment = moment()
      .isoWeekYear(selectedYear)
      .isoWeek(selectedWeek)
      .add(1, "weeks");

    setSelectedYear(nextWeekMoment.isoWeekYear());
    setSelectedWeek(nextWeekMoment.isoWeek());
  }, [selectedYear, selectedWeek, setSelectedYear, setSelectedWeek]);

  const prevWeek = useCallback(() => {
    const prevWeekMoment = moment()
      .isoWeekYear(selectedYear)
      .isoWeek(selectedWeek)
      .subtract(1, "weeks");

    if (prevWeekMoment.isoWeekYear() < 2024) return;

    setSelectedYear(prevWeekMoment.isoWeekYear());
    setSelectedWeek(prevWeekMoment.isoWeek());
  }, [selectedYear, selectedWeek, setSelectedYear, setSelectedWeek]);

  const yearOptions = Array.from(
    { length: selectedYear - 2024 + 2 },
    (_, index) => ({
      value: index + 2024,
      label: index + 2024,
    })
  );

  const weekOptions = Array.from(
    { length: moment().isoWeekYear(selectedYear).isoWeeksInYear() },
    (_, index) => ({
      label: `KW ${index + 1}`,
      value: index + 1,
    })
  );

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
