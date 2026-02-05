export const createManageOnValuesChange = (
  form,
  integerFields = [],
  decimalFields = [],
  percentageFields = [],
  positiveIntegerFields = [],
  positiveDecimalFields = []
) => {
  return (changedValues, allValues) => {
    Object.keys(changedValues).forEach((key) => {
      if (integerFields.includes(key)) {
        changedValues[key] = integerValidator(changedValues[key]);
      } else if (decimalFields.includes(key)) {
        changedValues[key] = decimalValidator(changedValues[key]);
      } else if (percentageFields.includes(key)) {
        changedValues[key] = percentageValidator(changedValues[key]);
      } else if (positiveDecimalFields.includes(key)) {
        changedValues[key] = positiveDecimalValidator(changedValues[key]);
      } else if (positiveIntegerFields.includes(key)) {
        changedValues[key] = positiveIntegerValidator(changedValues[key]);
      }
    });

    form.setFieldsValue({
      ...allValues,
      ...changedValues,
    });
  };
};

export const integerValidator = (value) => {
  if (value === null || value === undefined || value === "") {
    return value;
  }
  return value.replace(/\D/g, "");
};

export const decimalValidator = (value) => {
  if (value === null || value === undefined || value === "") {
    return value;
  }

  // Special case: just a minus sign should be allowed as an intermediate state
  if (value === "-") {
    return value;
  }

  // For numbers (positive or negative)
  const regex = /^-?\d+(\.\d{0,2})?$/;
  if (regex.test(value)) {
    return value;
  }

  return value.slice(0, -1);
};

export const YearValidator = (value) => {
  const intValue = parseInt(value, 10);
  if (!isNaN(intValue) && intValue >= 1 && intValue <= 7) {
    return intValue;
  }
  return undefined; // Return undefined or a default value if validation fails
};

export const percentageValidator = (value) => {
  if (value === null || value === undefined || value === "") {
    return value;
  }
  const numValue = parseInt(value, 10);
  if (isNaN(numValue) || numValue < 0 || numValue > 100) {
    return null;
  }
  return numValue.toString();
};

export const weekValidator = (value) => {
  if (value === null || value === undefined || value === "") {
    return value;
  }
  const numValue = parseInt(value, 10);
  if (isNaN(numValue) || numValue < 1 || numValue > 64) {
    return null;
  }
  return numValue.toString();
};

export const tinyIntegerValidator = (value) => {
  if (value === null || value === undefined || value === "") {
    return value;
  }
  const numValue = parseInt(value, 10);
  if (isNaN(numValue) || numValue < 1 || numValue > 15) {
    return null;
  }
  return numValue.toString();
};

export const positiveDecimalValidator = (value) => {
  if (value === null || value === undefined || value === "") {
    return value;
  }

  // For positive numbers only
  const regex = /^\d+(\.\d{0,2})?$/;
  if (regex.test(value)) {
    return value;
  }

  return value.slice(0, -1);
};

export const positiveIntegerValidator = (value) => {
  if (value === null || value === undefined || value === "") {
    return value;
  }

  // For positive integers only
  const regex = /^\d+$/;
  if (regex.test(value)) {
    return value;
  }

  return value.slice(0, -1);
};
