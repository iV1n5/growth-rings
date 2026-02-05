/**
 * Get CSS custom property value from :root
 * @param {string} variableName - CSS variable name (with or without --)
 * @returns {string} - The CSS variable value
 */
export const getCSSVariable = (variableName) => {
  // Add -- prefix if not provided
  const varName = variableName.startsWith('--') ? variableName : `--${variableName}`;
  
  return getComputedStyle(document.documentElement)
    .getPropertyValue(varName)
    .trim();
};

/**
 * Get CSS variable as a number (useful for px, rem, etc.)
 * @param {string} variableName - CSS variable name
 * @returns {number} - Parsed number value
 */
export const getCSSVariableAsNumber = (variableName) => {
  const value = getCSSVariable(variableName);
  return parseFloat(value) || 0;
};

/**
 * Get multiple CSS variables at once
 * @param {string[]} variableNames - Array of CSS variable names
 * @returns {Object} - Object with variable names as keys and values
 */
export const getCSSVariables = (variableNames) => {
  return variableNames.reduce((acc, varName) => {
    const key = varName.replace('--', ''); // Remove -- for object key
    acc[key] = getCSSVariable(varName);
    return acc;
  }, {});
};

/**
 * Set CSS custom property value
 * @param {string} variableName - CSS variable name
 * @param {string} value - New value to set
 */
export const setCSSVariable = (variableName, value) => {
  const varName = variableName.startsWith('--') ? variableName : `--${variableName}`;
  document.documentElement.style.setProperty(varName, value);
};


export const filterOption = (input, option) => {
  if (!option) return false;
  const labelText =
    typeof option.label === "object"
      ? option.label.props.children
      : option.label;
  return labelText.toString().toLowerCase().includes(input.toLowerCase());
};
