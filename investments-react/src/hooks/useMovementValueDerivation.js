import { useCallback, useRef } from "react";

// Round to at most `decimals` decimal places and at most `maxDigits` total digits
export function roundDecimal(value, decimals, maxDigits) {
  let rounded = Number(value.toFixed(decimals));
  const intDigits = Math.floor(Math.abs(rounded) || 0).toString().length;
  const allowedDecimals = Math.max(0, maxDigits - intDigits);
  if (allowedDecimals < decimals) {
    rounded = Number(rounded.toFixed(allowedDecimals));
  }
  return rounded;
}

// Pure helper: compute a derived field from the other two
// Backend constraints: quantity(15,6) unit_value(15,3) value(UI-only, 2dp)
function computeTripleField(target, vals) {
  const q = Number(vals.quantity);
  const uv = Number(vals.unit_value);
  const v = Number(vals.value);
  switch (target) {
    case "quantity":
      return uv ? { quantity: roundDecimal(v / uv, 6, 15) } : {};
    case "unit_value":
      return q ? { unit_value: roundDecimal(v / q, 3, 15) } : {};
    case "value":
      return q && uv ? { value: roundDecimal(q * uv, 2, 15) } : {};
    default:
      return {};
  }
}

const TRIPLE_FIELDS = ["quantity", "unit_value", "value"];

/**
 * Keeps a movement's quantity / unit_value / value consistent while editing:
 * whenever one changes, the third is derived from the other two.
 *
 * Returns `computeDerived(changedField, newValue, form)` for use as a column
 * `onFieldChange`, and `resetEditOrder()` to call once a row is saved.
 */
export function useMovementValueDerivation() {
  // Tracks which of quantity/unit_value/value the user last manually edited (max 2).
  // When all three fields have values, the field NOT in this list is the one we overwrite.
  const editOrder = useRef([]);

  const computeDerived = useCallback((changedField, newValue, form) => {
    // If user cleared the field, remove from edit order
    if (newValue === null || newValue === undefined || newValue === "" || Number(newValue) === 0) {
      editOrder.current = editOrder.current.filter((f) => f !== changedField);
      return {};
    }

    // Update edit order: move changedField to most-recent position
    editOrder.current = editOrder.current.filter((f) => f !== changedField);
    editOrder.current.push(changedField);
    if (editOrder.current.length > 2) editOrder.current.shift();

    // Gather current values, using the new value for the changed field
    const vals = {};
    for (const f of TRIPLE_FIELDS) {
      vals[f] = f === changedField ? newValue : form.getFieldValue(f);
    }

    // Which of the OTHER two fields have values?
    const others = TRIPLE_FIELDS.filter((f) => f !== changedField);
    const filledOthers = others.filter((f) => vals[f] && Number(vals[f]) !== 0);

    if (filledOthers.length === 0) return {};

    if (filledOthers.length === 1) {
      // Only one other field filled — compute the missing one (no ambiguity)
      const missing = others.find((f) => !filledOthers.includes(f));
      return computeTripleField(missing, vals);
    }

    // Both other fields are filled — decide which to overwrite using editOrder
    const candidates = TRIPLE_FIELDS.filter((f) => !editOrder.current.includes(f));
    if (candidates.length === 1) {
      return computeTripleField(candidates[0], vals);
    }

    // Fallback (editOrder has only 1 entry): prefer overwriting quantity > value > unit_value
    const target = ["quantity", "value", "unit_value"].find((f) => candidates.includes(f));
    return computeTripleField(target, vals);
  }, []);

  const resetEditOrder = useCallback(() => {
    editOrder.current = [];
  }, []);

  return { computeDerived, resetEditOrder };
}
