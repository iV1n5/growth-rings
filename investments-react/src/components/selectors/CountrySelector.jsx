import React, { useCallback, useMemo } from "react";
import { Select } from "antd";

const CountrySelector = ({
  selectedCountry,
  setSelectedCountry,
  onCountryChange = null,
  include_null_option = false,
  preserveSelection = true,
  placeholder = "Land auswählen...",
  style = { width: "14em" },
}) => {
  // Language data
  const countries = useMemo(
    () => [
      { code: "AT", name: "Österreich" },
      { code: "HR", name: "Kroatien" },
      { code: "SK", name: "Slowakei" },
      { code: "SI", name: "Slowenien" },
      { code: "NL", name: "Niederlande" },
      { code: "DE", name: "Deutschland" },
      { code: "BGR", name: "Bulgarien" },
      { code: "IT", name: "Italien" },
      { code: "BIH", name: "Bosnien-Herzegowina" },
      { code: "FI", name: "Finnland" },
      { code: "RO", name: "Rumänien" },
    ],
    []
  );

  // Prepare options with null option if needed
  const optionsToRender = useMemo(() => {
    const options = [...countries];

    if (include_null_option) {
      options.unshift({ code: null, name: "Alle Länder" });
    }

    return options;
  }, [countries, include_null_option]);

  // Prepare select options
  const selectOptions = useMemo(() => {
    return optionsToRender.map((country) => ({
      value: country.code,
      label: `${country.code ? country.code + " - " : ""}${country.name}`,
    }));
  }, [optionsToRender]);

  const handleCountryChange = useCallback(
    (value) => {
      setSelectedCountry(value);
      onCountryChange?.(value);
    },
    [setSelectedCountry, onCountryChange]
  );

  const filterOption = useCallback(
    (input, option) => {
      if (!input) return true;

      const searchText = input.toLowerCase();
      const lang = optionsToRender.find((l) => l.code === option.value);
      if (!lang) return false;

      const searchableText = `${lang.code || ""} ${lang.name}`.toLowerCase();
      return searchableText.includes(searchText);
    },
    [optionsToRender]
  );

  return (
    <Select
      value={selectedCountry}
      style={style}
      size="small"
      onChange={handleCountryChange}
      options={selectOptions}
      className="bold-select country-selector-select"
      placeholder={placeholder}
      filterOption={filterOption}
      showSearch
      allowClear={include_null_option}
    />
  );
};

export default CountrySelector;
