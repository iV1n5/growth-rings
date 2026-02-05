import React from "react";
import { Space, Select } from "antd";
import moment from "moment";

const { Option } = Select;

export default function DaySelector({
  selectedDay,
  setSelectedDay,
  selectedWeek,
  selectedYear,
  days,
}) {
  const handleDayChange = (value) => {
    setSelectedDay(value);
  };

  const calculateDate = (day, week = selectedWeek) => {
    const dayNumber = parseInt(day) + 1; // Adjust day to moment's weekday
    const date = moment()
      .isoWeekYear(selectedYear)
      .isoWeek(week)
      .isoWeekday(dayNumber);
    return date.format("dddd, DD.MM.YYYY");
  };

  return (
    <Space>
      <Select
        value={selectedDay}
        style={{ width: "15em" }}
        size={"small"}
        onChange={handleDayChange}
        className="bold-select"
      >
        {days.map((day) => (
          <Option key={day} value={day}>
            {calculateDate(day)}
          </Option>
        ))}
      </Select>
    </Space>
  );
}
