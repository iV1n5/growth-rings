import React, { useRef, useEffect } from "react";
import { Form } from "antd";
import { theme } from "antd";
import FormInput from "./FormInput";

const EditableCell = ({
  editing,
  dataIndex,
  title,
  record,
  index,
  children,
  inputType = "text",
  required = false,
  options = [],
  formErrors = {},
  onCellClick,
  columns = [],
  form,
  shouldFocus = false,
  disabled = false,
  plainDisabled = false,
  save,
  ...restProps
}) => {
  const inputRef = useRef(null);
  const selectEnterCountRef = useRef(0);

  const {
    token: { colorError },
  } = theme.useToken();

  const findColumnConfig = (columns, dataIndex) => {
    for (const col of columns) {
      if (col.dataIndex === dataIndex) {
        return col;
      }
      // Check in children if it exists
      if (col.children) {
        const childConfig = findColumnConfig(col.children, dataIndex);
        if (childConfig) {
          return childConfig;
        }
      }
    }
    return null;
  };

  const columnConfig = findColumnConfig(columns, dataIndex);
  useEffect(() => {
    if (editing && inputRef.current && shouldFocus) {
      if (inputRef.current.focus) {
        inputRef.current.focus();
      } else if (inputRef.current.input) {
        // For Ant Design Input components, the actual input is nested
        inputRef.current.input.focus();
      }
    }
  }, [editing, shouldFocus]);

  useEffect(() => {
    if (editing) {
      selectEnterCountRef.current = 0;
    }
  }, [editing]);

  const handleInputFocus = (e) => {
    if (
      inputType !== "select" &&
      inputType !== "checkbox" &&
      inputType !== "switch"
    ) {
      setTimeout(() => {
        const target = e.target;
        if (target && target.select) {
          target.select();
        }
      }, 0);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault(); // Prevent form submission

      if (inputType === "select") {
        selectEnterCountRef.current += 1;

        // Save on second Enter for select
        if (selectEnterCountRef.current >= 2) {
          handleSave();
        }
      } else {
        // Save immediately for all other input types
        handleSave();
      }
    }
  };

  const handleSave = () => {
    if (save) {
      save(record.key);
    }
  };

  if (!editing || disabled) {
    return (
      <td
        {...restProps}
        onClick={() =>
          !disabled && onCellClick && onCellClick(record, dataIndex)
        }
        style={{
          ...restProps.style,
          // `plainDisabled` columns stay disabled (render their content, not an
          // input) but keep the normal row background — used by cells that show
          // a control of their own (e.g. the step-up Coupon → calendar button).
          backgroundColor: disabled && !plainDisabled ? "#f5f5f5" : undefined,
          cursor: disabled && !plainDisabled ? "not-allowed" : undefined,
        }}
      >
        {children}
      </td>
    );
  }

  const getInputNode = () => {
    // Find the column configuration for this dataIndex

    const wrappedOnFieldChange = columnConfig?.onFieldChange
      ? (value, record, form) => {
          return columnConfig.onFieldChange(value, record, form, dataIndex);
        }
      : undefined;

    return (
      <FormInput
        ref={inputRef}
        inputType={inputType}
        options={options}
        suffix={columnConfig?.suffix}
        prefix={columnConfig?.prefix}
        checkedChildren={columnConfig?.checkedChildren}
        unCheckedChildren={columnConfig?.unCheckedChildren}
        size={columnConfig?.size}
        isModal={false}
        onFieldChange={wrappedOnFieldChange} // Pass the onFieldChange from column config
        record={record} // Pass the record
        form={form} // Pass the form
        onFocus={handleInputFocus}
        onKeyDown={handleKeyDown}
        selectOnFocus={true}
        style={{
          textAlign: columnConfig?.align || "left",
        }}
      />
    );
  };
  const getValuePropName = () => {
    if (inputType === "checkbox" || inputType === "switch") {
      return "checked";
    }
    return "value";
  };

  const getErrorMessage = () => {
    // Get form validation errors
    const fieldError = form?.getFieldError(dataIndex)?.[0];
    // Get custom errors
    const customError = formErrors[dataIndex];

    return fieldError || customError;
  };

  return (
    <td
      {...restProps}
      style={{
        ...restProps.style,
        width: columnConfig?.width,
        minWidth: columnConfig?.minWidth,
        maxWidth: columnConfig?.maxWidth,
        textAlign: columnConfig?.align || "left",
      }}
    >
      <Form.Item
        name={dataIndex}
        style={{
          margin: 0,
        }}
        validateStatus={getErrorMessage() ? "error" : "success"}
        valuePropName={getValuePropName()}
        hasFeedback={false}
        help=""
        rules={[
          {
            required: required,
            message: "table.required",
          },
          ...(columns.find((col) => col.dataIndex === dataIndex)?.rules || []),
        ]}
      >
        {getInputNode()}
      </Form.Item>
    </td>
  );
};

export default EditableCell;
