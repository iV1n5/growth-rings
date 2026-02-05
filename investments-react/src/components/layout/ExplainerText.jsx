import React from "react";
import { Typography } from "antd";
import {
  ExclamationCircleOutlined,
  InfoCircleOutlined,
  WarningOutlined,
  CheckCircleOutlined,
} from "@ant-design/icons";

const { Text } = Typography;

const ExplainerText = ({
  children,
  icon = "💡",
  title,
  style = {},
  maxWidth = "40em",
  marginTop = "2em",
  backgroundColor = "#fafafa",
  borderColor = "#e0e0e0",
  type, // New prop for preset types
}) => {
  // Preset configurations
  const presets = {
    warning: {
      icon: <ExclamationCircleOutlined />,
      backgroundColor: "#fff7e6",
      borderColor: "#ffd591",
      iconColor: "#ffa800",
    },
    info: {
      icon: <InfoCircleOutlined />,
      backgroundColor: "#f0f9ff",
      borderColor: "#91d5ff",
      iconColor: "#1890ff",
    },
    error: {
      icon: <WarningOutlined />,
      backgroundColor: "#fff2f0",
      borderColor: "#ffccc7",
      iconColor: "#ff4d4f",
    },
    success: {
      icon: <CheckCircleOutlined />,
      backgroundColor: "#f6ffed",
      borderColor: "#b7eb8f",
      iconColor: "#52c41a",
    },
  };

  // Apply preset if type is specified
  const preset = type ? presets[type] : {};
  const finalIcon = preset.icon || icon;
  const finalBackgroundColor = preset.backgroundColor || backgroundColor;
  const finalBorderColor = preset.borderColor || borderColor;
  const iconColor = preset.iconColor || "#666";

  return (
    <div
      style={{
        maxWidth,
        marginTop,
        padding: "1.25em",
        backgroundColor: finalBackgroundColor,
        borderRadius: "8px",
        border: `1px solid ${finalBorderColor}`,
        ...style,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "0.5em",
          marginBottom: "0.5em",
        }}
      >
        <span style={{ color: iconColor, fontSize: "1em" }}>
          {React.isValidElement(finalIcon) ? finalIcon : finalIcon}
        </span>
        {title && (
          <Text
            strong
            style={{
              fontSize: "0.85em",
              color: "#666",
              margin: 0,
            }}
          >
            {title}
          </Text>
        )}
      </div>
      <Text
        type="secondary"
        style={{
          fontSize: "0.9em",
          lineHeight: "1.6",
          margin: 0,
        }}
      >
        {children}
      </Text>
    </div>
  );
};

export default ExplainerText;
