import React, { useContext, useState, useEffect } from "react";
import axiosService from "../helpers/axios";
import moment from "moment";

const LocaleContext = React.createContext();
const LocaleUpdateContext = React.createContext();

export function useLocale() {
  return useContext(LocaleContext);
}

export function useLocaleUpdate() {
  return useContext(LocaleUpdateContext);
}

export function LocaleProvider({ children }) {
  const [language, setLanguage] = useState(() => {
    const auth = JSON.parse(localStorage.getItem("auth"));
    if (auth) return JSON.parse(localStorage.getItem("auth")).user.language;
    else return "de"; // Language detection from browser
  });

  useEffect(() => {
    moment.locale(language);
  }, []);

  function saveLanguage(new_language) {
    setLanguage(new_language);
    moment.locale(new_language); // Set moment locale

    let auth = JSON.parse(localStorage.getItem("auth"));
    if (auth == null) return;
    if (new_language === auth.user.language) return;



    const data = {
      language: new_language,
    };
    axiosService.patch(`/kola/api/user/${auth.user.id}/`, data).then((res) => {
      auth.user.language = new_language;
      localStorage.setItem("auth", JSON.stringify(auth));
    });
  }

  return (
    <LocaleContext.Provider value={language}>
      <LocaleUpdateContext.Provider value={saveLanguage}>
        {children}
      </LocaleUpdateContext.Provider>
    </LocaleContext.Provider>
  );
}
