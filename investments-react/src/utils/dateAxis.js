// X axis for the history charts. Their points are trading days ("YYYY-MM-DD")
// or, on the short ranges, hours ("YYYY-MM-DDTHH:MMZ", UTC, shown in local
// time), on a band scale: nights and weekends leave no gaps. Labels and ticks
// adapt to the span on screen:
// - up to SHORT_SPAN_DAYS: "dd.mm" labels on the first point of a day, every
//   n-th day;
// - longer: "YYYY-MM" labels, one tick on the first point of a month, every
//   1/2/3/4/6/12... months so that at most `maxTicks` are shown.
// The tooltip always shows the full date (and the time, for hourly points).

export const SHORT_SPAN_DAYS = 100; // the 3M range included

// Ranges the history views are asked hourly points for (`?resolution=hourly`,
// kept by the backend for the last ~100 days). From 6M on, daily points are
// already enough for the chart's width.
export const HOURLY_RANGES = ["1M", "3M"];
export const resolutionForRange = (range) => (HOURLY_RANGES.includes(range) ? "hourly" : "daily");

const DAY_MS = 24 * 60 * 60 * 1000;
const MONTH_STEPS = [1, 2, 3, 4, 6, 12, 24, 60]; // divisors of 12 (then whole years): ticks align across years

const pad = (n) => String(n).padStart(2, "0");
const isHourly = (v) => v.length > 10;
const spanDays = (from, to) => (Date.parse(to) - Date.parse(from)) / DAY_MS;
const monthIndex = (day) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
const dayMonth = (day) => `${day.slice(8, 10)}.${day.slice(5, 7)}`;

// The local calendar day of a point, "YYYY-MM-DD"
export const dayOf = (v) => {
  if (!isHourly(v)) return v;
  const d = new Date(v);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export const formatTooltipDate = (v) => {
  const [y, m, d] = dayOf(v).split("-");
  if (!isHourly(v)) return `${d}.${m}.${y}`;
  const t = new Date(v);
  return `${d}.${m}.${y} ${pad(t.getHours())}:${pad(t.getMinutes())}`;
};

export function dateTicks(dates, maxTicks = 12) {
  const days = dates.map(dayOf);
  const n = days.length;
  const short = n < 2 || spanDays(days[0], days[n - 1]) <= SHORT_SPAN_DAYS;
  // Index of the first point of each day (of every point, when daily)
  const dayStarts = [];
  days.forEach((d, i) => {
    if (i === 0 || d !== days[i - 1]) dayStarts.push(i);
  });

  let ticks;
  if (short) {
    const step = Math.max(1, Math.ceil(dayStarts.length / maxTicks));
    ticks = dayStarts.filter((_, k) => k % step === 0);
  } else {
    const months = monthIndex(days[n - 1]) - monthIndex(days[0]) + 1;
    const every =
      MONTH_STEPS.find((k) => months / k <= maxTicks) ?? Math.ceil(months / maxTicks);
    // The first visible day is usually mid-month: only month starts get a tick.
    ticks = dayStarts.filter(
      (i) => i > 0 && monthIndex(days[i]) !== monthIndex(days[i - 1]) && monthIndex(days[i]) % every === 0,
    );
  }
  const tickSet = new Set(ticks);
  return {
    short,
    tickInterval: (_, i) => tickSet.has(i),
    label: (v) => (short ? dayMonth(dayOf(v)) : dayOf(v).slice(0, 7)),
  };
}

// A LineChart x axis: xAxis={[dateBandAxis(dates)]}
export function dateBandAxis(dates, maxTicks = 12) {
  const { tickInterval, label } = dateTicks(dates, maxTicks);
  return {
    data: dates,
    scaleType: "band",
    valueFormatter: (v, ctx) => (ctx.location === "tooltip" ? formatTooltipDate(v) : label(v)),
    tickInterval,
  };
}

// World events ({date: "YYYY-MM-DD"}) within the points shown, each placed (as
// `closestDate`) on the first point of its day, or of the next trading day.
export function placeEvents(events, dates) {
  if (!dates.length || !events.length) return [];
  const days = dates.map(dayOf);
  const first = days[0];
  const last = days[days.length - 1];
  return events
    .filter((e) => e.date >= first && e.date <= last)
    .map((e) => ({ ...e, closestDate: dates[days.findIndex((d) => d >= e.date)] }));
}
