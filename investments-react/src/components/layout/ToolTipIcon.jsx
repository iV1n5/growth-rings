import React from "react";
import { Tooltip } from "antd";
import { InfoCircleOutlined } from "@ant-design/icons";

const ToolTipIcon = ({
  title,
  fallbackText = "Additional information",
  style = {},
  iconStyle = {},
}) => {
  const defaultIconStyle = {
    marginLeft: 4,
    color: "#1890ff",
    cursor: "pointer",
    verticalAlign: "super",
    fontSize: "0.8em",
    ...iconStyle,
  };

  return (
    <Tooltip
      title={title || fallbackText}
      classNames={{ root: "custom-tooltip" }}
    >
      <InfoCircleOutlined style={{ ...defaultIconStyle, ...style }} />
    </Tooltip>
  );
};

export default ToolTipIcon;
