/**
 * Calculate total scroll width for table columns including nested children
 * @param {Array} columns - Array of column definitions
 * @param {number} additionalWidth - Additional width to add (default: 5)
 * @returns {string} - Total width in em units
 */
export const calculateTableScrollWidth = (columns, additionalWidth = 5) => {
  const calculateColumnWidth = (column) => {

    if (column.hidden) {
      return 0;
    }
    
    // If column has children, calculate the sum of children widths
    if (column.children && column.children.length > 0) {
      return column.children.reduce((sum, child) => {
        return sum + calculateColumnWidth(child);
      }, 0);
    }
    
    // If column has explicit width
    if (column.width && typeof column.width === "string" && column.width.endsWith("em")) {
      return parseFloat(column.width);
    }
    
    // Add width for checkbox columns that don't have width specified
    if (column.inputType === "checkbox" && !column.width) {
      // If checkbox has a sorter: 4em, otherwise: 2.5em
      return column.sorter ? 4 : 2.5;
    }
    
    // Add width for text columns that don't have width specified
    if (column.inputType === "text" && !column.width) {
      return 4;
    }
    
    // Add width for columns ending with "unit"
    if (column.dataIndex && column.dataIndex.endsWith("unit")) {
      return 6;
    }
    
    // Default width for other input types
    switch (column.inputType) {
      case "date":
        return 10;
      case "number":
        return 5;
      case "positive-decimal2":
        return 6;
      case "select":
        return 12;
      case "textarea":
        return 20;
      default:
        return 8; // Default width
    }
  };

  const totalWidth = columns.reduce((sum, column) => {
    return sum + calculateColumnWidth(column);
  }, 0);
  
  return `${totalWidth + additionalWidth}em`;
};

export const createStringSorter = (field) => (a, b) => (a[field] || "").localeCompare(b[field] || "");

export const createNumberSorter = (field) => (a, b) => (a[field] || 0) - (b[field] || 0);

export const createBooleanSorter = (field, trueFirst = true) => (a, b) => {
  const aValue = !!a[field];
  const bValue = !!b[field];
  if (aValue === bValue) return 0;
  return trueFirst ? (aValue ? -1 : 1) : (aValue ? 1 : -1);
};

export const createDateSorter = (field, nullsLast = true) => (a, b) => {
  const aValue = a[field];
  const bValue = b[field];
  
  if (!aValue && !bValue) return 0;
  if (!aValue) return nullsLast ? 1 : -1;
  if (!bValue) return nullsLast ? -1 : 1;
  
  const aDate = new Date(aValue);
  const bDate = new Date(bValue);
  return aDate.getTime() - bDate.getTime();
};

const getPriceFieldForUnit = (unit) => {
  switch (unit?.toLowerCase()) {
    case "kg":
      return "net_price_per_unit_kg_1";
    case "pieces":
    case "pcs":
      return "net_price_per_unit_pieces_1";
    case "bunches":
      return "net_price_per_unit_bunches_1";
    case "g":
      return "net_price_per_unit_g_1";
    case "l":
      return "net_price_per_unit_l_1";
    default:
      return "net_price_per_unit_kg_1"; // fallback
  }
};

const getAmountPerPuFieldForUnit = (unit) => {
  switch (unit?.toLowerCase()) {
    case "kg":
      return "default_kg_per_pu_reseller";
    case "pcs":
      return "default_pieces_per_pu_reseller";
    case "bunches":
      return "default_bunches_per_pu_reseller";
    default:
      return "default_kg_per_pu_reseller"; // fallback
  }
};

export const createUnitChangeHandler = (shareArticles) => {
  return (unitValue, record, form) => {
    try {
      console.log("Unit changed to:", unitValue);
      console.log("Record:", record);
      console.log("Form object:", form);

      // Check if form and its methods exist
      if (!form || typeof form.getFieldValue !== "function") {
        console.error("Form object is invalid or missing getFieldValue method");
        return {};
      }

      // Get the current share article from the form
      let currentArticleId;
      try {
        currentArticleId = form.getFieldValue("share_article_name");
        console.log("Current article ID:", currentArticleId);
      } catch (error) {
        console.error("Error getting share_article_name from form:", error);
        return {};
      }

      if (!currentArticleId) {
        console.log("No article selected, skipping auto-fill");
        return {};
      }

      console.log("ShareArticles available:", shareArticles?.length);

      const selectedArticle = shareArticles?.find(
        (article) => article.value === currentArticleId
      );

      if (!selectedArticle) {
        console.log("Selected article not found in shareArticles");
        return {};
      }

      console.log("Selected article:", selectedArticle);

      // Get price field and set price
      const priceField = getPriceFieldForUnit(unitValue);
      const price = selectedArticle[priceField] || "";

      console.log("Setting price from field:", priceField, "value:", price);

      try {
        form.setFieldsValue({ price_per_unit: price });
      } catch (error) {
        console.error("Error setting price_per_unit:", error);
      }

      // Get amount per PU field and set amount
      const amountPerPuField = getAmountPerPuFieldForUnit(unitValue);
      const amountPerPu = selectedArticle[amountPerPuField] || "";

      console.log("Setting amount per PU from field:", amountPerPuField, "value:", amountPerPu);

      try {
        form.setFieldsValue({ amount_per_pu: amountPerPu });
      } catch (error) {
        console.error("Error setting amount_per_pu:", error);
      }

      console.log("Successfully completed handleUnitChange");
      return {};
    } catch (error) {
      console.error("Error in handleUnitChange:", error);
      return {};
    }
  };
};
