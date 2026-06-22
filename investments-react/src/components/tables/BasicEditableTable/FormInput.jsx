import React, { forwardRef } from "react";
import { Input, Select, Checkbox, Switch, DatePicker } from "antd";
import dayjs from "dayjs";

const FormInput = forwardRef(
  (
    {
      inputType = "text",
      options = [],
      size,
      placeholder,
      title,
      isModal = false,
      onKeyDown,
      onFieldChange,
      record,
      form,
      suffix,
      selectOnFocus = false,
      ...props
    },
    ref
  ) => {
    const commonProps = {
      ref,
      size: isModal ? undefined : size || "small",
      style: isModal ? { width: "100%" } : undefined,
      suffix,
      ...props,
    };

    const handleFocus = (e) => {
      // Call the original onFocus if it exists
      if (props.onFocus) {
        props.onFocus(e);
      }

      // If selectOnFocus is enabled, select all text
      if (selectOnFocus && inputType !== "select" && inputType !== "checkbox") {
        setTimeout(() => {
          if (e.target && e.target.select) {
            e.target.select();
          }
        }, 0);
      }
    };

    // Custom handler for Select changes
    const handleSelectChange = (value) => {
      // Call the original onChange if it exists
      if (props.onChange) {
        props.onChange(value);
      }

      // Call the custom onFieldChange if it exists
      if (onFieldChange && record && form) {
        console.log("FormInput: calling onFieldChange with value:", value);
        const updates = onFieldChange(value, record, form);
        if (updates && Object.keys(updates).length > 0) {
          console.log("FormInput: applying updates:", updates);
          // Apply the updates to the form
          form.setFieldsValue(updates);
        }
      }
    };
    const handleInputChange = (e) => {
      const value = e.target ? e.target.value : e;

      // Call the original onChange if it exists
      if (props.onChange) {
        props.onChange(e);
      }

      // Call the custom onFieldChange if it exists
      if (onFieldChange && record && form) {
        console.log("FormInput: calling onFieldChange with value:", value);
        const updates = onFieldChange(value, record, form);
        if (updates && Object.keys(updates).length > 0) {
          console.log("FormInput: applying updates:", updates);
          // Apply the updates to the form
          form.setFieldsValue(updates);
        }
      }
    };

    // Helper function to get number constraints
    const getNumberConstraints = (type) => {
      const constraints = {};

      if (type.includes("positive")) {
        constraints.min = 0;
      }
      if (type.includes("negative")) {
        constraints.max = 0;
      }
      if (type.includes("percentage")) {
        constraints.min = 0;
        constraints.max = 400;
        constraints.precision = 2;
        constraints.step = 0;
      }
      if (type.includes("decimal2")) {
        constraints.precision = 2;
        constraints.step = 0.01;
      }
      if (type.includes("decimal1")) {
        constraints.precision = 1;
        constraints.step = 0.1;
      }
      if (type.includes("decimal3")) {
        constraints.precision = 3;
        constraints.step = 0.001;
      }
      if (
        type === "integer" ||
        type === "positive_integer" ||
        type === "negative_integer"
      ) {
        constraints.precision = 0;
        constraints.step = 1;
      }

      return constraints;
    };

    // Helper function to handle key down for number inputs
    const handleNumberKeyDown = (e, type) => {
      const key = e.key;
      const currentValue = e.target.value;

      // Allow control keys
      const controlKeys = [
        "Backspace",
        "Delete",
        "Tab",
        "Escape",
        "Enter",
        "Home",
        "End",
        "ArrowLeft",
        "ArrowRight",
        "ArrowUp",
        "ArrowDown",
      ];

      if (
        controlKeys.includes(key) ||
        (e.ctrlKey && key === "a") || // Ctrl+A
        (e.ctrlKey && key === "c") || // Ctrl+C
        (e.ctrlKey && key === "v") || // Ctrl+V
        (e.ctrlKey && key === "x") // Ctrl+X
      ) {
        return;
      }
      if (type.includes("percentage")) {
        if (!/[0-9]/.test(key)) {
          e.preventDefault();
          return;
        }

        // Check if adding this digit would exceed 400
        if (/[0-9]/.test(key)) {
          const newValue = currentValue + key;
          const numValue = parseFloat(newValue);
          if (numValue > 400) {
            // Changed from 100 to 400
            e.preventDefault();
            return;
          }
        }

        return;
      }

      // For integer types, only allow digits and minus for negative types
      if (type.includes("integer")) {
        if (!/[0-9]/.test(key)) {
          if (
            !(
              type.includes("negative") &&
              key === "-" &&
              !currentValue.includes("-") &&
              e.target.selectionStart === 0
            )
          ) {
            e.preventDefault();
          }
        }
        return;
      }

      // For decimal types, allow digits, one decimal point, and minus for negative types
      if (type.includes("decimal")) {
        if (!/[0-9.]/.test(key)) {
          if (
            !(
              type.includes("negative") &&
              key === "-" &&
              !currentValue.includes("-") &&
              e.target.selectionStart === 0
            )
          ) {
            e.preventDefault();
          }
        } else if (key === "." && currentValue.includes(".")) {
          // Prevent multiple decimal points
          e.preventDefault();
        } else if (/[0-9]/.test(key) && currentValue.includes(".")) {
          // Check decimal places limit
          const decimalPart = currentValue.split(".")[1];
          const maxDecimals = type.includes("decimal2")
            ? 2
            : type.includes("decimal3")
            ? 3
            : null;

          if (maxDecimals && decimalPart && decimalPart.length >= maxDecimals) {
            e.preventDefault();
          }
        }
        return;
      }

      // For positive types, don't allow minus sign
      if (type.includes("positive") && key === "-") {
        e.preventDefault();
        return;
      }
    };

    // Helper function to handle key down for number inputs

    switch (inputType) {
      case "select":
        return (
          <Select
            {...commonProps}
            showSearch
            options={options}
            optionFilterProp="children"
            filterOption={(input, option) =>
              (option?.label ?? "").toLowerCase().includes(input.toLowerCase())
            }
            onChange={handleSelectChange}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                // Small delay to let Ant Design process the Enter first
                setTimeout(() => {
                  if (onKeyDown) {
                    onKeyDown(e);
                  }
                }, 10);
              }
            }}
          />
        );

      case "date":
        return (
          <Input
            {...commonProps}
            onKeyDown={onKeyDown}
            onFocus={handleFocus}
            onChange={handleInputChange}
          />
        );

      case "datepicker":
        return (
          <DatePicker
            {...commonProps}
            format="DD.MM.YYYY"
            value={props.value ? dayjs(props.value, ["DD.MM.YYYY", "YYYY-MM-DD"]) : null}
            onChange={(date, dateString) => {
              if (props.onChange) {
                props.onChange(dateString);
              }
            }}
          />
        );

      case "positive_integer":
      case "negative_integer":
      case "integer":
      case "positive_decimal2":
      case "negative_decimal2":
      case "positive_decimal3":
      case "negative_decimal3":
      case "percentage":
        const constraints = getNumberConstraints(inputType);
        return (
          <Input
            {...commonProps}
            {...constraints}
            onKeyDown={(e) => {
              handleNumberKeyDown(e, inputType);
              // Call the original onKeyDown if provided
              if (onKeyDown) onKeyDown(e);
            }}
            onFocus={handleFocus}
          />
        );

      case "number":
        return (
          <Input
            {...commonProps}
            onKeyDown={onKeyDown}
            onFocus={handleFocus}
            onChange={handleInputChange}
          />
        );

      case "kw":
        return (
          <Input
            {...commonProps}
            onKeyDown={(e) => {
              const key = e.key;
              const currentValue = e.target.value;

              // Allow control keys
              const controlKeys = [
                "Backspace",
                "Delete",
                "Tab",
                "Escape",
                "Enter",
                "Home",
                "End",
                "ArrowLeft",
                "ArrowRight",
                "ArrowUp",
                "ArrowDown",
              ];

              if (
                controlKeys.includes(key) ||
                (e.ctrlKey && key === "a") || // Ctrl+A
                (e.ctrlKey && key === "c") || // Ctrl+C
                (e.ctrlKey && key === "v") || // Ctrl+V
                (e.ctrlKey && key === "x") // Ctrl+X
              ) {
                return;
              }

              // Only allow digits
              if (!/[0-9]/.test(key)) {
                e.preventDefault();
                return;
              }

              // Check if the resulting value would be valid (1-53)
              const newValue = currentValue + key;
              const numValue = parseInt(newValue);

              if (numValue > 53) {
                e.preventDefault();
              }

              // Call the original onKeyDown if provided
              if (onKeyDown) onKeyDown(e);
            }}
            onChange={(e) => {
              let value = e.target.value;

              // Remove any non-digit characters
              value = value.replace(/[^0-9]/g, "");

              // Convert to number and validate range
              const numValue = parseInt(value);

              if (value === "" || (numValue >= 1 && numValue <= 53)) {
                // Create new event with cleaned value
                const newEvent = {
                  ...e,
                  target: {
                    ...e.target,
                    value: value,
                  },
                };

                // Call the original onChange if it exists
                if (props.onChange) {
                  props.onChange(newEvent);
                }
              }
            }}
            onFocus={handleFocus}
            placeholder="1-53"
          />
        );

      case "switch":
        return (
          <Switch
            {...commonProps}
            size={size || "small"}
            onChange={(checked) => {
              if (props.onChange) {
                props.onChange(checked);
              }
              if (onFieldChange && record && form) {
                const updates = onFieldChange(checked, record, form);
                if (updates && Object.keys(updates).length > 0) {
                  form.setFieldsValue(updates);
                }
              }
            }}
          />
        );

      case "checkbox":
        return (
          <Checkbox
            {...commonProps}
            onChange={(e) => {
              const newValue = e.target.checked;
              console.log(
                "🔍 Checkbox onChange - isModal:",
                isModal,
                "newValue:",
                newValue
              );
              console.log("🔍 onFieldChange exists:", !!onFieldChange);
              console.log("🔍 record exists:", !!record);
              console.log("🔍 form exists:", !!form);

              // Call the original onChange if it exists
              if (props.onChange) {
                console.log("🔍 Calling props.onChange");
                props.onChange(newValue);
              }

              // Call the custom onFieldChange if it exists
              if (onFieldChange && record && form) {
                console.log("🔍 Calling onFieldChange");
                const updates = onFieldChange(newValue, record, form);
                if (updates && Object.keys(updates).length > 0) {
                  console.log("🔍 Applying updates:", updates);
                  form.setFieldsValue(updates);
                }
              } else {
                console.log("🔍 onFieldChange not called - missing:", {
                  onFieldChange: !!onFieldChange,
                  record: !!record,
                  form: !!form,
                });
              }
            }}
            onKeyDown={
              onKeyDown ||
              ((e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                }
              })
            }
          />
        );

      default:
        return (
          <Input
            {...commonProps}
            // Align the inner input text to match the column. The root `style`
            // textAlign doesn't reach the <input> inside an affix (suffix/prefix)
            // wrapper, so apply it via the semantic `styles.input` API.
            styles={{ input: { textAlign: commonProps.style?.textAlign } }}
            onKeyDown={onKeyDown}
            onFocus={handleFocus} // Add this
          />
        );
    }
  }
);

FormInput.displayName = "FormInput";

export default FormInput;
