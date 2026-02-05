import React, { createContext, useContext, useState } from "react";

const MenuSelectionContext = createContext();

export const useMenuSelection = () => useContext(MenuSelectionContext);

export const MenuSelectionProvider = ({ children }) => {
  const [menuSelection, setMenuSelection] = useState([
    { title: "Home", href: "/" },
  ]);

  return (
    <MenuSelectionContext.Provider value={{ menuSelection, setMenuSelection }}>
      {children}
    </MenuSelectionContext.Provider>
  );
};
