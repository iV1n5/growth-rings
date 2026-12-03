import React, { useContext, useState, useCallback } from "react";

const PortfolioFilterContext = React.createContext();

export function usePortfolioFilter() {
  return useContext(PortfolioFilterContext);
}

export function PortfolioFilterProvider({ children }) {
  const [selectedPlatformIds, setSelectedPlatformIdsRaw] = useState([]);
  const [selectedStockIds, setSelectedStockIds] = useState([]);
  const [selectedTypes, setSelectedTypesRaw] = useState([]);

  const setSelectedTypes = useCallback((types) => {
    setSelectedTypesRaw(types || []);
  }, []);

  // When platform selection changes to specific platforms, reset stock selection
  const setSelectedPlatformIds = useCallback((ids) => {
    setSelectedPlatformIdsRaw(ids || []);
    if (ids && ids.length > 0) {
      setSelectedStockIds([]);
    }
  }, []);

  return (
    <PortfolioFilterContext.Provider
      value={{
        selectedPlatformIds,
        setSelectedPlatformIds,
        selectedStockIds,
        setSelectedStockIds,
        selectedTypes,
        setSelectedTypes,
      }}
    >
      {children}
    </PortfolioFilterContext.Provider>
  );
}
