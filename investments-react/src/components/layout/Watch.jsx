import React, { useState, useEffect } from "react";

import { useLocale } from "../../hooks/localeContext";

import moment from "moment";
import "moment/locale/de";
import "moment/locale/it";

export default function Watch() {
  const language = useLocale();
  moment.locale(language);

  const [currentDateTime, setCurrentDateTime] = useState(moment());

  useEffect(() => {
    moment.locale(language);

    const timerID = setInterval(() => {
      setCurrentDateTime(moment());
    }, 60000);

    return () => {
      clearInterval(timerID);
    };
  }, [language]);

  return (
    <>
      <p>
        <strong>KW{currentDateTime.isoWeek()}</strong> -{" "}
        {currentDateTime.format("LLLL")}
        {/* </p><Divider type="vertical" /><p> */}
      </p>
    </>
  );
}
