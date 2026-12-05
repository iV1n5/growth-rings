import { dateTicks, dateBandAxis, dayOf, placeEvents, resolutionForRange } from "./dateAxis";

// Weekdays between two ISO dates (inclusive), like the trading days the history views return.
const tradingDays = (from, to) => {
  const out = [];
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) out.push(d.toISOString().slice(0, 10));
  }
  return out;
};

const ticked = (dates, maxTicks) => {
  const { tickInterval, label } = dateTicks(dates, maxTicks);
  return dates.filter((v, i) => tickInterval(v, i)).map(label);
};

describe("dateTicks", () => {
  it("labels single days on a one-month range", () => {
    const dates = tradingDays("2026-11-05", "2026-12-04");
    const labels = ticked(dates);
    expect(labels[0]).toBe("05.11");
    expect(labels.length).toBeLessThanOrEqual(12);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("still labels days on a three-month range", () => {
    const labels = ticked(tradingDays("2026-09-04", "2026-12-04"));
    expect(labels.every((l) => /^\d\d\.\d\d$/.test(l))).toBe(true);
    expect(labels.length).toBeLessThanOrEqual(12);
  });

  it("ticks each month start once on a six-month range", () => {
    const labels = ticked(tradingDays("2026-06-05", "2026-12-04"));
    expect(labels).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
  });

  it("thins month ticks on a three-year range, aligned to the calendar", () => {
    const labels = ticked(tradingDays("2023-12-05", "2026-12-04"));
    expect(labels[0]).toBe("2024-01");
    expect(labels.length).toBeGreaterThanOrEqual(6);
    expect(labels.length).toBeLessThanOrEqual(12);
    expect(labels.every((l) => ["01", "05", "09"].includes(l.slice(5, 7)))).toBe(true);
  });

  it("copes with empty and single-day series", () => {
    expect(ticked([])).toEqual([]);
    expect(ticked(["2026-12-04"])).toEqual(["04.12"]);
  });
});

describe("dateBandAxis", () => {
  it("shows the full date in the tooltip", () => {
    const axis = dateBandAxis(tradingDays("2026-06-05", "2026-12-04"));
    expect(axis.scaleType).toBe("band");
    expect(axis.valueFormatter("2026-07-01", { location: "tooltip" })).toBe("01.07.2026");
    expect(axis.valueFormatter("2026-07-01", { location: "tick" })).toBe("2026-07");
  });
});

// Hourly points as the API returns them (UTC). Bars from 09:00 to 13:00 UTC stay
// on the same calendar day in any European (or American) time zone.
const hourlyPoints = (days, hours = [9, 10, 11, 12, 13]) =>
  days.flatMap((d) => hours.map((h) => `${d}T${String(h).padStart(2, "0")}:00Z`));

describe("hourly points", () => {
  it("are asked for on the 1M and 3M ranges only", () => {
    expect(["1M", "3M", "6M", "1Y", "3Y", "All"].map(resolutionForRange)).toEqual([
      "hourly", "hourly", "daily", "daily", "daily", "daily",
    ]);
  });

  it("tick the first point of a day, labelled with the day", () => {
    const days = tradingDays("2026-11-05", "2026-12-04");
    const dates = hourlyPoints(days);
    const { tickInterval, label } = dateTicks(dates);
    const ticked = dates.map((v, i) => [v, i]).filter(([v, i]) => tickInterval(v, i));
    expect(ticked.length).toBeLessThanOrEqual(12);
    expect(ticked.every(([, i]) => i % 5 === 0)).toBe(true); // a day's first bar
    expect(label(ticked[0][0])).toBe("05.11");
  });

  it("show the local date and time in the tooltip", () => {
    const v = "2026-11-05T10:00Z";
    const t = new Date(v);
    const hhmm = `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
    const axis = dateBandAxis([v]);
    expect(axis.valueFormatter(v, { location: "tooltip" })).toBe(`05.11.2026 ${hhmm}`);
    expect(dayOf(v)).toBe("2026-11-05");
  });
});

describe("placeEvents", () => {
  const events = [
    { date: "2026-11-04", description: "before" },
    { date: "2026-11-06", description: "weekday" },
    { date: "2026-11-07", description: "saturday" },
    { date: "2026-11-11", description: "after" },
  ];

  it("puts an event on the first point of its day, or of the next trading day", () => {
    const dates = hourlyPoints(["2026-11-05", "2026-11-06", "2026-11-09", "2026-11-10"]);
    expect(placeEvents(events, dates).map((e) => [e.description, e.closestDate])).toEqual([
      ["weekday", "2026-11-06T09:00Z"],
      ["saturday", "2026-11-09T09:00Z"],
    ]);
  });

  it("works on daily points too", () => {
    const dates = ["2026-11-05", "2026-11-06", "2026-11-09"];
    expect(placeEvents(events, dates).map((e) => e.closestDate)).toEqual(["2026-11-06", "2026-11-09"]);
    expect(placeEvents([], dates)).toEqual([]);
  });
});
