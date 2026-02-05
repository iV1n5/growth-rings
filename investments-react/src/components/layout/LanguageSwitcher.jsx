import { Button, Dropdown } from "antd";
import { useLocale } from "../../hooks/localeContext";
import { useLocaleUpdate } from "../../hooks/localeContext";
import { GB, DE, IT } from "country-flag-icons/react/3x2";

export default function LanguageSwitcher() {
  const language = useLocale();
  const setLanguage = useLocaleUpdate();

  const items = [
    {
      key: "EN",
      label: (
        <span onClick={() => setLanguage("en")}>
          <GB style={{ height: 10, marginRight: 4 }}></GB> English
        </span>
      ),
    },
    {
      key: "DE",
      label: (
        <span onClick={() => setLanguage("de")}>
          <DE style={{ height: 10, marginRight: 4 }} /> Deutsch
        </span>
      ),
    },
    {
      key: "IT",
      label: (
        <span onClick={() => setLanguage("it")}>
          <IT style={{ height: 10, marginRight: 4 }}></IT> Italiano
        </span>
      ),
    },
  ];

  return (
    <>
      <Dropdown
        menu={{
          items,
        }}
        placement="bottomLeft"
      >
        <Button style={{ marginRight: 12 }}>{language.toUpperCase()}</Button>
      </Dropdown>
    </>
  );
}
