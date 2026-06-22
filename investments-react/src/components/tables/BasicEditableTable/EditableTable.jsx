import React, {
  useState,
  useMemo,
  useCallback,
  useRef,
  useEffect,
} from "react";
import debounce from "lodash.debounce";
import {
  Table,
  Checkbox,
  Switch,
  Form,
  Button,
  Space,
  Popconfirm,
  Modal,
  Input,
} from "antd";
import {
  SaveOutlined,
  EditOutlined,
  UndoOutlined,
  DeleteOutlined,
  PlusOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import EditableCell from "./EditableCell";
import { useEditableTable } from "./useEditableTable";

import axiosService from "../../../helpers/axios";

const EditableTable = ({
  columns,
  apiEndpoints,
  baseParams = {},
  initialData = [],
  onDataChange,
  permissions = {},
  showActions = true,
  size = "small",
  customSave = null,
  customEdit = null,
  customDelete = null,
  customUpdate = null,
  focusIndex,
  rowSelection = null,
  onSelectedRowsChange = null,
  selectedRowKeys = [],
  showSummary = false,
  summaryColumns = [], // array of column dataIndex values to sum
  summaryLabel = null, // label for the summary row
  summaryData = null,
  summaryRows = [],
  summaryLabelColumnIndex = 0,
  pagination = false,
  showSearchBar = false,
  deleteContext = null,
  forceInlineMode = false,
  uniqueCheck = null,
  uniqueCheckMessage = null,
  showHeightControls = false,
  defaultHeight = 700,
  onSaveSuccess = null,
  onDeleteSuccess = null,
  extraHeaderButtons = null,
  extraHeaderRight = null,
  ...tableProps
}) => {
  const paginationConfig = pagination
    ? {
        pageSize: 15,
        showSizeChanger: false,
        locale: { items_per_page: "table.items_per_page" },
        position: ["bottomRight"],
      }
    : false;

  const [tableHeight, setTableHeight] = useState(defaultHeight);
  const [enableYScroll, setEnableYScroll] = useState(true);

  const heightOptions = [
    { label: "S", value: 200 },
    { label: "M", value: 400 },
    { label: "L", value: 600 },
    { label: "XL", value: 800 },
    { label: "∞", value: null },
  ];

  const {
    form,
    data,
    setDataWithTransform,
    loading,
    setLoading,
    editingKey,
    formErrors,
    clickedDataIndex,
    setClickedDataIndex,
    isEditing,
    edit,
    cancel,
    save,
    add,
    deleteRecord,
  } = useEditableTable({
    apiEndpoints,
    onDataChange,
    focusIndex,
    columns,
    customSave,
    customEdit,
    customDelete,
    customUpdate,
    deleteContext,
    uniqueCheck,
    uniqueCheckMessage,
    autoHandleDates: true,
    onSaveSuccess,
    onDeleteSuccess,
  });

  const [searchText, setSearchText] = useState("");
  const [searchTextAPI, setSearchTextAPI] = useState("");

  const debouncedSearch = useRef(
    debounce((nextValue) => {
      setSearchTextAPI(nextValue);
    }, 500),
  ).current;

  const handleSearch = useCallback(
    (event) => {
      const { value: nextValue } = event.target;
      setSearchText(nextValue);
      debouncedSearch(nextValue);
    },
    [debouncedSearch],
  );

  // trigger search when searchTextAPI changes
  useEffect(() => {
    if (!showSearchBar || !apiEndpoints.list) return;

    const searchData = async () => {
      try {
        setLoading(true);
        const params = new URLSearchParams({
          ...baseParams,
          search: searchTextAPI,
        }).toString();

        const response = await axiosService.get(
          `${apiEndpoints.list}?${params}`,
        );
        const transformedData = response.data.map((item) => ({
          ...item,
          key: item.id,
        }));
        setDataWithTransform(transformedData);

        if (onDataChange) {
          onDataChange(transformedData);
        }
      } catch (error) {
        console.error("Error fetching search results:", error);
      } finally {
        setLoading(false);
      }
    };

    searchData();
  }, [searchTextAPI, JSON.stringify(baseParams)]);

  // Remove the existing calculatedSummaryData and dataWithSummary useMemo blocks
  // and replace with this:

  const tableSummary = useCallback(
    (pageData) => {
      if (!summaryRows.length) {
        return null;
      }

      return (
        <>
          {summaryRows.map((summaryRow, rowIndex) => {
            // Determine row styles
            const rowStyle = summaryRow.style
              ? {
                  ...summaryRow.style,
                  backgroundColor: `${summaryRow.style.backgroundColor} !important`,
                }
              : {
                  backgroundColor: rowIndex % 2 === 0 ? "#fafafa" : "#f0f0f0",
                  fontWeight: "bold",
                  borderTop:
                    rowIndex === 0 ? "2px solid #d9d9d9" : "1px solid #e8e8e8",
                };

            // Extract background color for cell inheritance
            const cellBackgroundColor =
              summaryRow.style?.backgroundColor || rowStyle.backgroundColor;

            return (
              <Table.Summary.Row key={`summary-${rowIndex}`} style={rowStyle}>
                {/* Actions column cell (if actions are shown) */}
                {showActions && (
                  <Table.Summary.Cell
                    index={0}
                    style={{ backgroundColor: cellBackgroundColor }}
                  >
                    {/* Empty cell for actions column */}
                  </Table.Summary.Cell>
                )}

                {/* Summary value cells - recursive handling for any nesting level */}
                {(() => {
                  let cellIndex = showActions ? 1 : 0; // Start after actions
                  const summaryCells = [];

                  const processColumns = (cols, depth = 0) => {
                    cols.forEach((column, columnIndex) => {
                      if (column.dataIndex === "actions") return;
                      if (column.hidden === true) return;

                      // Skip columns before label position only at root level
                      if (
                        depth === 0 &&
                        columnIndex < summaryLabelColumnIndex
                      ) {
                        // Create empty cells for skipped columns
                        if (column.children && Array.isArray(column.children)) {
                          // For parent columns with children, create empty cells for each child
                          column.children.forEach(() => {
                            summaryCells.push(
                              <Table.Summary.Cell
                                key={`${rowIndex}-empty-${cellIndex}`}
                                index={cellIndex}
                                style={{ backgroundColor: cellBackgroundColor }}
                              >
                                {/* Empty cell */}
                              </Table.Summary.Cell>,
                            );
                            cellIndex++;
                          });
                        } else if (column.dataIndex) {
                          // For regular columns, create one empty cell
                          summaryCells.push(
                            <Table.Summary.Cell
                              key={`${rowIndex}-empty-${cellIndex}`}
                              index={cellIndex}
                              style={{ backgroundColor: cellBackgroundColor }}
                            >
                              {/* Empty cell */}
                            </Table.Summary.Cell>,
                          );
                          cellIndex++;
                        }
                        return;
                      }

                      if (column.children && Array.isArray(column.children)) {
                        // Column has children - process them recursively
                        processColumns(column.children, depth + 1);
                      } else if (column.dataIndex) {
                        // Determine if this cell should show the label
                        const isLabelColumn =
                          depth === 0 &&
                          columnIndex === summaryLabelColumnIndex;

                        // Determine if this cell should show a summary value
                        const shouldShowValue = summaryRow.columns.includes(
                          column.dataIndex,
                        );
                        const value = shouldShowValue
                          ? summaryRow.data[column.dataIndex]
                          : "";

                        const displayValue = isLabelColumn
                          ? summaryRow.label // Show label in the designated column
                          : value !== undefined &&
                              value !== null &&
                              value !== ""
                            ? React.isValidElement(value)
                              ? value
                              : typeof value === "number"
                                ? `${value.toFixed(2)}${
                                    summaryRow.suffix
                                      ? ` ${summaryRow.suffix}`
                                      : ""
                                  }`
                                : `${value}${
                                    summaryRow.suffix
                                      ? ` ${summaryRow.suffix}`
                                      : ""
                                  }`
                            : "";

                        summaryCells.push(
                          <Table.Summary.Cell
                            key={`${rowIndex}-${column.dataIndex}`}
                            index={cellIndex}
                            style={{
                              textAlign: isLabelColumn
                                ? "left"
                                : column.align || "center",
                              paddingLeft: "8px",
                              paddingRight: "8px",
                              backgroundColor: cellBackgroundColor,
                              fontWeight:
                                summaryRow.style?.fontWeight || "bold",
                              borderTop: summaryRow.style?.borderTop,
                              borderBottom: summaryRow.style?.borderBottom,
                              ...column.style,
                            }}
                          >
                            <div
                              style={{
                                textAlign: isLabelColumn
                                  ? "left"
                                  : column.align || "center",
                                color: summaryRow.style?.color,
                              }}
                            >
                              {displayValue}
                            </div>
                          </Table.Summary.Cell>,
                        );

                        cellIndex++; // Increment for next cell
                      }
                    });
                  };

                  // Process all columns recursively
                  processColumns(columns);
                  return summaryCells;
                })()}
              </Table.Summary.Row>
            );
          })}
        </>
      );
    },
    [
      showSummary,
      summaryRows,
      summaryColumns,
      summaryLabel,
      summaryData,
      data,
      columns,
      showActions,
      summaryLabelColumnIndex, // Add this dependency
    ],
  );
  useEffect(() => {
    // Re-sync the table from initialData, but keep any in-progress "add" row
    // (key === -1) that lives only in internal state. Without this, a parent
    // re-render (which re-creates the columns prop and thus this effect's
    // identity-unstable deps) would wipe the unsaved new row.
    const synced =
      initialData.length > 0
        ? initialData.map((item) => ({ ...item, key: item.id }))
        : [];
    setDataWithTransform((current) => {
      const pendingNew = (current || []).filter((row) => row.key === -1);
      return [...pendingNew, ...synced];
    });
  }, [initialData, setDataWithTransform]);

  const handleAddClick = () => {
    add(); // Use existing inline add logic
  };

  // Handle cell click - different behavior for modal vs inline
  const handleCellClick = (record, dataIndex) => {
    if (record.key === "summary-row") {
      return;
    }

    if (permissions.canEdit === false) {
      return; // Don't allow editing if permissions don't permit
    }

    // Original inline logic
    if (record.key === editingKey) return;
    if (record.key !== -1) {
      setDataWithTransform((currentData) =>
        currentData.filter((item) => item.key !== -1),
      );
    }
    save(editingKey).then(() => {
      edit(record);
      setClickedDataIndex(dataIndex);
    });
  };

  const actionColumn = {
    dataIndex: "actions",
    key: "actions",
    align: "center",
    width: "5em",
    fixed: true,
    render: (_, record) => {
      if (record.key === "summary-row") {
        return null;
      }
      const editable = isEditing(record);

      const canDeleteRecord =
        permissions.canDelete !== false &&
        (typeof permissions.canDeleteRecord === "function"
          ? permissions.canDeleteRecord(record)
          : permissions.canDeleteRecord !== false);

      // Original inline editing logic
      return editable ? (
        <Space>
          <Button
            size="small"
            icon={<SaveOutlined />}
            onClick={() => save(record.key)}
          />
          <Popconfirm
            title={"Cancel?"}
            onConfirm={cancel}
            okText={"Yes"}
            cancelText={"No"}
            icon={null}
          >
            <Button size="small" icon={<UndoOutlined />} />
          </Popconfirm>
        </Space>
      ) : (
        <Space>
          <Button
            size="small"
            icon={<EditOutlined />}
            onClick={() => handleCellClick(record, columns[0]?.dataIndex)}
          />
          {canDeleteRecord && (
            <Popconfirm
              title={"Really delete?"}
              onConfirm={() => deleteRecord(record.key)}
              okText={"Yes"}
              cancelText={"No"}
              icon={null}
            >
              <Button size="small" icon={<DeleteOutlined />} />
            </Popconfirm>
          )}
        </Space>
      );
    },
  };

  const getEnhancedColumnWidth = (column) => {
    if (column.width) {
      return column.width;
    }
    if (column.dataIndex && column.dataIndex.endsWith("unit")) {
      return "8em";
    }
    return undefined;
  };

  const enhanceCheckboxColumns = (columns) => {
    return columns.map((col) => {
      if (col.children && Array.isArray(col.children)) {
        return {
          ...col,
          children: enhanceCheckboxColumns(col.children), // Recursively process children
        };
      }
      if (col.inputType === "checkbox" || col.inputType === "switch") {
        const isSwitch = col.inputType === "switch";
        return {
          ...col,
          // Honour an explicit width; otherwise default by whether the column
          // is sortable (sort arrow needs a little more room).
          width: col.width || (col.sorter ? "4em" : "2.5em"),
          align: col.align || "center",
          title: col.title.props?.className ? (
            col.title
          ) : (
            <span className="checkbox-column-title">{col.title}</span>
          ),
          render:
            col.render ||
            ((_, record) => {
              if (record.key === "summary-row") {
                return null;
              }

              return isSwitch ? (
                <Switch
                  checked={record[col.dataIndex]}
                  disabled
                  size="small"
                />
              ) : (
                <Checkbox
                  checked={record[col.dataIndex]}
                  disabled
                  className="green-checkbox"
                />
              );
            }),
        };
      }
      if (col.dataIndex && col.dataIndex.endsWith("unit")) {
        return {
          ...col,
          width: getEnhancedColumnWidth(col),
        };
      }
      return col;
    });
  };

  const getFormRules = (column) => {
    const rules = [...(column.rules || [])];

    if (column.required) {
      rules.push({
        required: true,
        message: "Required!",
      });
    }

    return rules;
  };

  const enhancedColumns = [
    ...(showActions ? [actionColumn] : []),
    ...enhanceCheckboxColumns(columns).map((col) => {
      // Recursive function to handle any level of nesting
      const processColumn = (column) => {
        if (column.children && Array.isArray(column.children)) {
          // For parent columns with children, preserve all properties and process children
          return {
            ...column, // Preserve ALL parent column properties
            children: column.children.map(processColumn), // Recursively process children
          };
        }

        // Handle leaf columns (columns without children)
        return {
          ...column, // Preserve ALL column properties including sorter, showSorterTooltip, etc.
          onCell: (record) => {
            // Calculate if this cell should be disabled. While the row is being
            // edited, evaluate a function-style `disabled` against the live form
            // values (merged over the saved record) so a column can react to
            // another field being toggled mid-edit; outside edit mode use the
            // saved record.
            const disabledRecord =
              typeof column.disabled === "function" && isEditing(record)
                ? { ...record, ...form.getFieldsValue() }
                : record;
            const isDisabled =
              typeof column.disabled === "function"
                ? column.disabled(disabledRecord)
                : column.disabled;

            return {
              record,
              dataIndex: column.dataIndex,
              title: column.title,
              editing:
                isEditing(record) &&
                column.editable !== false &&
                permissions.canEdit !== false,
              inputType: column.inputType,
              options: column.options,
              suffix: column.suffix,
              formErrors,
              onCellClick: handleCellClick,
              columns: columns,
              form: form,
              shouldFocus:
                column.dataIndex === (clickedDataIndex || focusIndex),
              disabled: isDisabled || permissions.canEdit === false,
              plainDisabled: column.plainDisabled,
              required: column.required,
              save: save,
            };
          },
        };
      };

      return processColumn(col);
    }),
  ];
  const [internalSelectedRowKeys, setInternalSelectedRowKeys] = useState([]);
  const currentSelectedRowKeys =
    selectedRowKeys.length > 0 ? selectedRowKeys : internalSelectedRowKeys;
  const handleSelectionChange = (selectedKeys, selectedRows) => {
    // Update internal state if not controlled
    if (selectedRowKeys.length === 0) {
      setInternalSelectedRowKeys(selectedKeys);
    }
    if (onSelectedRowsChange) {
      onSelectedRowsChange(selectedKeys, selectedRows);
    }
  };
  const tableRowSelection = rowSelection
    ? {
        type: rowSelection.type || "checkbox", // 'checkbox' or 'radio'
        selectedRowKeys: currentSelectedRowKeys,
        onChange: handleSelectionChange,
        onSelect: rowSelection.onSelect,
        onSelectAll: rowSelection.onSelectAll,
        getCheckboxProps:
          rowSelection.getCheckboxProps ||
          ((record) => ({
            disabled: record.key === -1 || record.key === "summary-row", // Disable selection for new unsaved rows
          })),
        ...rowSelection, // Allow override of any selection config
      }
    : undefined;

  const { scroll: propsScroll, ...otherTableProps } = tableProps;

  return (
    <div>
      <div
        style={{
          marginBottom: 8,
          marginTop: 24,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
          {permissions.canAdd && (
            <Button
              size="small"
              icon={permissions.canAdd ? <PlusOutlined /> : undefined}
              onClick={permissions.canAdd ? handleAddClick : undefined}
              style={{ width: "2em" }}
            ></Button>
          )}
          {extraHeaderButtons}
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {showSearchBar && (
            <Input
              placeholder={"Search..."}
              value={searchText}
              allowClear
              onChange={handleSearch}
              prefix={<SearchOutlined />}
              size="small"
              style={{ width: "16em" }}
            />
          )}
          {extraHeaderRight}
        </div>

        {/* Right side - Add button */}
      </div>

      <Form form={form} component={false}>
        <Table
          components={{
            body: {
              cell: EditableCell,
            },
          }}
          className="custom-table-header"
          columns={enhancedColumns}
          dataSource={data}
          loading={loading}
          size={size}
          pagination={paginationConfig}
          rowSelection={tableRowSelection}
          summary={tableSummary}
          locale={{
            emptyText: <div style={{ height: "4em" }}>{"no data"}</div>,
          }}
          scroll={{
            x: propsScroll?.x || undefined,
            y: propsScroll?.y || undefined,
          }}
          {...otherTableProps}
        />
      </Form>

      {/* Height Controls - Below table, right aligned */}
      {showHeightControls && (
        <div
          style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            {heightOptions.map((option) => (
              <Button
                key={option.value || option.label}
                size="small"
                type={tableHeight === option.value ? "primary" : "default"}
                onClick={() => {
                  setTableHeight(option.value);
                  setEnableYScroll(option.value !== null);
                }}
                style={{
                  minWidth: "24px",
                  padding: "0 6px",
                  fontSize: "11px",
                }}
              >
                {option.label}
              </Button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default EditableTable;
