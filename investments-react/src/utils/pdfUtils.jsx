import { Text, View } from "@react-pdf/renderer";

/**
 * Extract PDF-ready column definitions from table columns, handling nested children
 */
export const extractPdfColumns = (columns) => {
  // Flatten columns to handle children
  const flattenColumns = (cols) => {
    const flattened = [];
    cols.forEach((col) => {
      if (col.children && col.children.length > 0) {
        // Recursively flatten children
        flattened.push(...flattenColumns(col.children));
      } else if (col.pdf?.include) {
        // Only include columns that have PDF config and are marked for inclusion
        flattened.push({
          ...col.pdf,
          dataIndex: col.dataIndex,
          key: col.key,
          parentTitle: col.parentTitle, // Track parent title if needed
        });
      }
    });
    return flattened;
  };

  // Get structure for header rendering (preserving hierarchy)
  const getHeaderStructure = (cols, parentTitle = null) => {
    return cols.map((col) => {
      if (col.children && col.children.length > 0) {
        return {
          ...col,
          parentTitle,
          children: getHeaderStructure(col.children, col.title),
          hasChildren: true,
        };
      } else {
        return {
          ...col,
          parentTitle,
          hasChildren: false,
        };
      }
    });
  };

  const pdfColumns = flattenColumns(columns);
  const headerStructure = getHeaderStructure(
    columns.filter(
      (col) =>
        col.pdf?.include ||
        (col.children && col.children.some((child) => child.pdf?.include))
    )
  );

  const renderHeader = (baseStyles) => {
    // Calculate if we need multi-level headers
    const hasNestedColumns = headerStructure.some((col) => col.hasChildren);

    if (!hasNestedColumns) {
      // Simple single-row header
      return (
        <View style={baseStyles.tableRow}>
          {pdfColumns.map((col, index) => (
            <View
              key={col.key}
              style={[
                baseStyles.tableColHeader,
                index === pdfColumns.length - 1 &&
                  baseStyles.tableColHeaderLast,
                { width: col.width },
              ]}
            >
              <Text
                style={[
                  col.align === "center"
                    ? baseStyles.tableCellHeaderCenter
                    : col.align === "right"
                    ? baseStyles.tableCellHeaderRight
                    : baseStyles.tableCellHeaderLeft,
                  col.headerStyle || {},
                ]}
              >
                {col.title}
              </Text>
            </View>
          ))}
        </View>
      );
    }

    // Multi-level header rendering
    return (
      <View>
        {/* Parent header row */}
        <View style={baseStyles.tableRow}>
          {headerStructure.map((col, index) => {
            if (col.hasChildren) {
              // Calculate total width of children
              const childrenWidth = col.children
                .filter((child) => child.pdf?.include)
                .reduce((total, child) => {
                  const width =
                    typeof child.pdf.width === "string"
                      ? parseFloat(child.pdf.width)
                      : child.pdf.width;
                  return total + width;
                }, 0);

              return (
                <View
                  key={col.key || `parent-${index}`}
                  style={[
                    baseStyles.tableColHeader,
                    { width: `${childrenWidth}%` },
                  ]}
                >
                  <Text
                    style={[
                      baseStyles.tableCellHeaderCenter,
                      col.headerStyle || {},
                    ]}
                  >
                    {col.title}
                  </Text>
                </View>
              );
            } else if (col.pdf?.include) {
              // Single column that spans both rows
              return (
                <View
                  key={col.key}
                  style={[
                    baseStyles.tableColHeader,
                    { width: col.pdf.width, minHeight: 40 }, // Double height for spanning
                  ]}
                >
                  <Text
                    style={[
                      col.pdf.align === "center"
                        ? baseStyles.tableCellHeaderCenter
                        : col.pdf.align === "right"
                        ? baseStyles.tableCellHeaderRight
                        : baseStyles.tableCellHeaderLeft,
                      col.pdf.headerStyle || {},
                    ]}
                  >
                    {col.pdf.title}
                  </Text>
                </View>
              );
            }
            return null;
          })}
        </View>

        {/* Children header row */}
        <View style={baseStyles.tableRow}>
          {headerStructure.map((col) => {
            if (col.hasChildren) {
              return col.children
                .filter((child) => child.pdf?.include)
                .map((child, childIndex) => (
                  <View
                    key={child.key}
                    style={[
                      baseStyles.tableColHeader,
                      { width: child.pdf.width },
                    ]}
                  >
                    <Text
                      style={[
                        child.pdf.align === "center"
                          ? baseStyles.tableCellHeaderCenter
                          : child.pdf.align === "right"
                          ? baseStyles.tableCellHeaderRight
                          : baseStyles.tableCellHeaderLeft,
                        child.pdf.headerStyle || {},
                      ]}
                    >
                      {child.pdf.title}
                    </Text>
                  </View>
                ));
            }
            return null; // Single columns are already rendered in the first row
          })}
        </View>
      </View>
    );
  };

  const renderRow = (item, baseStyles) => (
    <View style={baseStyles.tableRow}>
      {pdfColumns.map((col, index) => {
        const value = col.render
          ? col.render(item)
          : item[col.dataKey || col.dataIndex];

        return (
          <View
            key={col.key}
            style={[
              baseStyles.tableCol,
              index === pdfColumns.length - 1 && baseStyles.tableColLast,
              { width: col.width },
            ]}
          >
            <Text
              style={[
                baseStyles.tableCell,
                col.align === "center"
                  ? baseStyles.tableCellCenter
                  : col.align === "right"
                  ? baseStyles.tableCellAmount
                  : baseStyles.tableCellLeft,
                col.style || {},
              ]}
            >
              {value || "—"}
            </Text>
          </View>
        );
      })}
    </View>
  );

  return {
    pdfColumns,
    renderHeader,
    renderRow,
    hasNestedColumns: headerStructure.some((col) => col.hasChildren),
  };
};
