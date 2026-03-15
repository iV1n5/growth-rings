import React, { useContext, useState, useCallback } from "react";

const PortfolioFilterContext = React.createContext();

export function usePortfolioFilter() {
  return useContext(PortfolioFilterContext);
}

export function PortfolioFilterProvider({ children }) {
  const [selectedPlatformIds, setSelectedPlatformIdsRaw] = useState([]);
  const [selectedStockIds, setSelectedStockIds] = useState([]);

  // When platform selection changes, reset stock selection (stocks depend on platform filter)
  const setSelectedPlatformIds = useCallback((ids) => {
    setSelectedPlatformIdsRaw(ids);
    setSelectedStockIds([]);
  }, []);

  return (
    <PortfolioFilterContext.Provider
      value={{
        selectedPlatformIds,
        setSelectedPlatformIds,
        selectedStockIds,
        setSelectedStockIds,
      }}
    >
      {children}
    </PortfolioFilterContext.Provider>
  );
}
