import React, { useContext, useState, useCallback } from "react";

const PrivacyContext = React.createContext();

export function usePrivacy() {
  return useContext(PrivacyContext);
}

export function PrivacyProvider({ children }) {
  const [privacyMode, setPrivacyMode] = useState(false);

  const togglePrivacy = useCallback(() => {
    setPrivacyMode((prev) => !prev);
  }, []);

  const formatMoney = useCallback(
    (value, decimals = 2, suffix = "€") => {
      if (!value && value !== 0) return "";
      if (privacyMode) return "*** " + suffix;
      return (
        Number(value).toLocaleString("it-IT", {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        }) + " " + suffix
      );
    },
    [privacyMode],
  );

  return (
    <PrivacyContext.Provider value={{ privacyMode, togglePrivacy, formatMoney }}>
      {children}
    </PrivacyContext.Provider>
  );
}
