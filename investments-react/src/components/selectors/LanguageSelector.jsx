import React, { useCallback, useMemo } from "react";
import { Select } from "antd";

const LanguageSelector = ({
  selectedLanguage,
  setSelectedLanguage,
  onLanguageChange = null,
  include_null_option = false,
  preserveSelection = true,
  placeholder = "Sprache auswählen...",
  style = { width: "14em" },
}) => {
  // Language data
  const languages = useMemo(
    () => [
      { code: "DE", name: "Deutsch" },
      { code: "EN", name: "Englisch" },
      { code: "SK", name: "Slowakisch" },
      { code: "BG", name: "Bulgarisch" },
      { code: "BIH", name: "Bosnisch" },
      { code: "FI", name: "Finnisch" },
      { code: "IT", name: "Italienisch" },
      { code: "HR", name: "Kroatisch" },
      { code: "NL", name: "Niederländisch" },
      { code: "RO", name: "Rumänisch" },
      { code: "SI", name: "Slowenisch" },
    ],
    []
  );

  // Prepare options with null option if needed
  const optionsToRender = useMemo(() => {
    const options = [...languages];

    if (include_null_option) {
      options.unshift({ code: null, name: "Alle Sprachen" });
    }

    return options;
  }, [languages, include_null_option]);

  // Prepare select options
  const selectOptions = useMemo(() => {
    return optionsToRender.map((lang) => ({
      value: lang.code,
      label: `${lang.code ? lang.code + " - " : ""}${lang.name}`,
    }));
  }, [optionsToRender]);

  const handleLanguageChange = useCallback(
    (value) => {
      setSelectedLanguage(value);
      onLanguageChange?.(value);
    },
    [setSelectedLanguage, onLanguageChange]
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
      value={selectedLanguage}
      style={style}
      size="small"
      onChange={handleLanguageChange}
      options={selectOptions}
      className="bold-select language-selector-select"
      placeholder={placeholder}
      filterOption={filterOption}
      showSearch
      allowClear={include_null_option}
    />
  );
};

export default LanguageSelector;
