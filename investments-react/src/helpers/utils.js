export const filterOption = (input, option) => {
  if (!option) return false;
  const labelText =
    typeof option.label === "object"
      ? option.label.props.children
      : option.label;
  return labelText.toString().toLowerCase().includes(input.toLowerCase());
};
