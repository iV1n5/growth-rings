// Wealth projection math for the Projection page. Pure functions, no React.
//
// Inputs per asset class come from nala/api/wealth-projection/ (value today,
// cost basis, return so far, volatility, saving plan, monthly flows); the
// assumptions built from them here are editable on the page.

// Long-term reference assumptions per market class: nominal compound annual
// return and annual volatility, both in %. Rough long-run figures for
// EUR-based investors (global equity ≈ 7 %, gold ≈ 4 %), not forecasts.
// Savings and bonds have none: their contractual yield is used instead.
export const REFERENCE = {
  ETF: { rate: 7, vol: 15 },
  STOCK: { rate: 7, vol: 25 },
  CRYPTO: { rate: 8, vol: 70 },
  ETC: { rate: 4, vol: 16 },
};

// In "blended" mode the user's own track record counts in proportion to its
// length: 2 years of history → 20 % own figures, 80 % reference; 10+ years
// → own figures only.
export const FULL_CREDIBILITY_YEARS = 10;

export const historyWeight = (years) =>
  years > 0 ? Math.min(1, years / FULL_CREDIBILITY_YEARS) : 0;

/**
 * Expected return and volatility (%) of one class under a return mode:
 * "historical" (own figures), "longterm" (reference) or "blended".
 * Savings and bonds always use their contractual net yield, with no risk.
 */
export function defaultAssumptions(cls, mode) {
  const ref = REFERENCE[cls.type];
  if (cls.kind !== "market" || !ref) {
    return { rate: cls.historical_return ?? 0, vol: 0 };
  }
  const ownRate = cls.historical_return;
  const ownVol = cls.volatility;
  if (mode === "longterm") return { rate: ref.rate, vol: ref.vol };
  if (mode === "historical") return { rate: ownRate ?? ref.rate, vol: ownVol ?? ref.vol };
  const w = historyWeight(cls.history_years);
  return {
    rate: ownRate == null ? ref.rate : w * ownRate + (1 - w) * ref.rate,
    vol: ownVol == null ? ref.vol : w * ownVol + (1 - w) * ref.vol,
  };
}

/**
 * Typical monthly investment per class over the last `windowMonths` complete
 * months (the current month is partial and left out): the median month of
 * each class, taking the lower of the two middle months when the window is
 * even. A big one-off — a new position, a bond, savings moved into ETFs — is
 * one unusual month and does not move a median, so the figure follows the
 * recurring pace. Negative medians (a class being sold down) count as 0.
 *
 * Returns { months, total, byType: {type: €/month} }.
 */
export function typicalContribution(monthlyFlows, asOf, types, windowMonths) {
  const months = monthlyFlows?.months || [];
  const series = monthlyFlows?.series || {};
  const currentIdx = months.indexOf((asOf || "").slice(0, 7));
  const end = currentIdx === -1 ? months.length : currentIdx;
  const start = Math.max(0, end - windowMonths);
  const n = end - start;

  const byType = {};
  let total = 0;
  types.forEach((type) => {
    const sorted = (series[type] || []).slice(start, end).sort((a, b) => a - b);
    const median = sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : 0;
    byType[type] = Math.max(0, median);
    total += byType[type];
  });
  return { months: n, total, byType };
}

// Deterministic PRNG so the uncertainty band doesn't jitter on every render.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalSampler(random) {
  let spare = null;
  return () => {
    if (spare !== null) {
      const z = spare;
      spare = null;
      return z;
    }
    let u = 0;
    while (u === 0) u = random();
    const r = Math.sqrt(-2 * Math.log(u));
    const theta = 2 * Math.PI * random();
    spare = r * Math.sin(theta);
    return r * Math.cos(theta);
  };
}

// Lower-triangular L with L·Lᵀ = matrix, or null if not positive definite.
export function cholesky(matrix) {
  const n = matrix.length;
  const L = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = matrix[i][j];
      for (let k = 0; k < j; k++) sum -= L[i][k] * L[j][k];
      if (i === j) {
        if (sum <= 1e-12) return null;
        L[i][i] = Math.sqrt(sum);
      } else {
        L[i][j] = sum / L[j][j];
      }
    }
  }
  return L;
}

function correlationFor(types, correlations) {
  const known = correlations?.types || [];
  return types.map((a, i) =>
    types.map((b, j) => {
      if (i === j) return 1;
      const ia = known.indexOf(a);
      const ib = known.indexOf(b);
      return ia === -1 || ib === -1 ? 0 : correlations.matrix[ia][ib] ?? 0;
    }),
  );
}

function quantile(sorted, q) {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * Project the portfolio month by month and report it once a year, in net
 * terms: every value is what you would have after selling, i.e. minus
 * taxOnGains on the gain over the cost basis (savings and bonds come with
 * taxOnGains 0, being projected after tax already).
 *
 * classes: [{ type, value, basis, rate, vol, monthly, taxOnGains }]
 *   value/basis in €, rate/vol/taxOnGains in %, monthly in €/month.
 *   `rate` is a compound annual rate before tax: a lump sum grows to
 *   value·(1+rate)^t on the central path, which is also its median outcome
 *   when vol > 0. Tax is due only on selling, so it doesn't slow compounding.
 * options: { years, contributionGrowth (%/yr), inflation (%/yr),
 *   real (report in today's €), correlations: {types, matrix}, paths, seed }
 *
 * Returns one point per year 0..years:
 *   { year, value, p10, p90, contributed, gain, byType: {type: value} }
 * value/byType follow the central path; p10/p90 are the 10th/90th percentile
 * of the total over the simulated paths, so they reflect the correlation
 * between classes. contributed is the money put in (cost basis today plus
 * the monthly investments), gain = value − contributed. Contributions are
 * added at the end of each month and grow by contributionGrowth once a year.
 */
export function projectWealth(classes, options) {
  const {
    years,
    contributionGrowth = 0,
    inflation = 0,
    real = false,
    correlations = null,
    paths = 1000,
    seed = 42,
  } = options;
  const months = years * 12;
  const growth = 1 + contributionGrowth / 100;
  const deflator = (year) => (real ? Math.pow(1 + inflation / 100, year) : 1);
  const monthlyFactor = classes.map((c) => Math.pow(1 + c.rate / 100, 1 / 12));
  const taxRate = classes.map((c) => (c.taxOnGains || 0) / 100);
  const afterTax = (i, value, basis) => value - Math.max(0, value - basis) * taxRate[i];
  // Contribution multiplier for month m (1-based), stepping up once a year
  const stepUp = Array.from({ length: months + 1 }, (_, m) =>
    Math.pow(growth, Math.floor(Math.max(0, m - 1) / 12)),
  );

  // --- Central path ---------------------------------------------------------
  const value = classes.map((c) => c.value);
  const basis = classes.map((c) => c.basis);
  const central = []; // per year: { net: [per class], basis: [per class] }
  const snapshot = () =>
    central.push({
      net: classes.map((_, i) => afterTax(i, value[i], basis[i])),
      basis: [...basis],
    });
  snapshot();
  for (let m = 1; m <= months; m++) {
    classes.forEach((c, i) => {
      const add = c.monthly * stepUp[m];
      value[i] = value[i] * monthlyFactor[i] + add;
      basis[i] += add;
    });
    if (m % 12 === 0) snapshot();
  }

  // --- Monte Carlo ----------------------------------------------------------
  // Only risky classes are simulated; riskless ones (savings, bonds) are the
  // same on every path, so their central values are added to each path. The
  // cost basis doesn't depend on the market, so it is the central one.
  const risky = [];
  let safe = central.map(() => 0);
  classes.forEach((c, i) => {
    if (c.vol > 0 && (c.value > 0 || c.monthly > 0)) risky.push(i);
    else safe = safe.map((sum, year) => sum + central[year].net[i]);
  });
  const k = risky.length;
  const totals = Array.from({ length: years + 1 }, () => new Float64Array(paths));

  if (k > 0) {
    const L =
      cholesky(correlationFor(risky.map((i) => classes[i].type), correlations)) ||
      risky.map((_, a) => risky.map((__, b) => (a === b ? 1 : 0)));
    const drift = risky.map((i) => Math.log(1 + classes[i].rate / 100) / 12);
    const shock = risky.map((i) => classes[i].vol / 100 / Math.sqrt(12));
    const normal = normalSampler(mulberry32(seed));
    const z = new Float64Array(k);
    const v = new Float64Array(k);
    const start = Float64Array.from(risky, (i) => classes[i].value);
    const monthly = Float64Array.from(risky, (i) => classes[i].monthly);

    const record = (year, p) => {
      let sum = 0;
      for (let j = 0; j < k; j++) sum += afterTax(risky[j], v[j], central[year].basis[risky[j]]);
      totals[year][p] = sum;
    };

    for (let p = 0; p < paths; p++) {
      v.set(start);
      record(0, p);
      for (let m = 1; m <= months; m++) {
        const step = stepUp[m];
        for (let j = 0; j < k; j++) z[j] = normal();
        for (let j = 0; j < k; j++) {
          const row = L[j];
          let e = 0;
          for (let l = 0; l <= j; l++) e += row[l] * z[l];
          v[j] = v[j] * Math.exp(drift[j] + shock[j] * e) + monthly[j] * step;
        }
        if (m % 12 === 0) record(m / 12, p);
      }
    }
  }

  return central.map((point, year) => {
    const d = deflator(year);
    const byType = {};
    classes.forEach((c, i) => (byType[c.type] = point.net[i] / d));
    const value = point.net.reduce((a, b) => a + b, 0) / d;
    const contributed = point.basis.reduce((a, b) => a + b, 0) / d;
    const sorted = totals[year].sort();
    return {
      year,
      value,
      p10: (quantile(sorted, 0.1) + safe[year]) / d,
      p90: (quantile(sorted, 0.9) + safe[year]) / d,
      contributed,
      gain: value - contributed,
      byType,
    };
  });
}
