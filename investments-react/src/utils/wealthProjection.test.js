import {
  typicalContribution,
  cholesky,
  defaultAssumptions,
  projectWealth,
} from "./wealthProjection";

const market = (overrides) => ({
  type: "ETF",
  value: 1000,
  basis: 1000,
  rate: 0,
  vol: 0,
  monthly: 0,
  taxOnGains: 26,
  ...overrides,
});

describe("projectWealth central path", () => {
  it("compounds a lump sum at the annual rate", () => {
    const points = projectWealth([market({ rate: 12, taxOnGains: 0 })], { years: 2 });
    expect(points).toHaveLength(3);
    expect(points[1].value).toBeCloseTo(1120, 6);
    expect(points[2].value).toBeCloseTo(1254.4, 6);
    // No risk: the range collapses onto the central path
    expect(points[2].p10).toBeCloseTo(points[2].value, 6);
    expect(points[2].p90).toBeCloseTo(points[2].value, 6);
  });

  it("adds monthly contributions, growing them once a year", () => {
    const points = projectWealth([market({ value: 0, basis: 0, monthly: 100 })], {
      years: 2,
      contributionGrowth: 10,
    });
    expect(points[1].value).toBeCloseTo(1200, 6);
    expect(points[2].value).toBeCloseTo(1200 + 1320, 6);
    expect(points[2].contributed).toBeCloseTo(2520, 6);
    expect(points[2].gain).toBeCloseTo(0, 6);
  });

  it("reports values net of the tax on gains, where due", () => {
    const points = projectWealth(
      [market({ rate: 10 }), market({ type: "SAVINGS", rate: 10, taxOnGains: 0 })],
      { years: 1 },
    );
    expect(points[1].byType.ETF).toBeCloseTo(1100 - 26, 6);
    expect(points[1].byType.SAVINGS).toBeCloseTo(1100, 6);
    expect(points[1].value).toBeCloseTo(2174, 6);
    expect(points[1].contributed).toBeCloseTo(2000, 6);
    expect(points[1].gain).toBeCloseTo(174, 6);
  });

  it("does not tax a loss", () => {
    const points = projectWealth([market({ rate: -10 })], { years: 1 });
    expect(points[1].value).toBeCloseTo(900, 6);
    expect(points[1].gain).toBeCloseTo(-100, 6);
  });

  it("reports in today's euros when asked", () => {
    const options = { years: 1, inflation: 2 };
    const nominal = projectWealth([market({ rate: 5 })], options)[1];
    const real = projectWealth([market({ rate: 5 })], { ...options, real: true })[1];
    expect(real.value).toBeCloseTo(nominal.value / 1.02, 6);
    expect(real.contributed).toBeCloseTo(nominal.contributed / 1.02, 6);
  });
});

describe("projectWealth uncertainty range", () => {
  it("brackets the central path like a lognormal with the given volatility", () => {
    const years = 10;
    const vol = 15;
    const points = projectWealth([market({ rate: 7, vol, taxOnGains: 0 })], { years, paths: 2000 });
    const last = points[years];
    const z90 = 1.2816;
    const spread = (vol / 100) * Math.sqrt(years);
    expect(last.p10).toBeLessThan(last.value);
    expect(last.p90).toBeGreaterThan(last.value);
    expect(last.p10 / (last.value * Math.exp(-z90 * spread))).toBeCloseTo(1, 1);
    expect(last.p90 / (last.value * Math.exp(z90 * spread))).toBeCloseTo(1, 1);
  });

  it("is net of tax on every path", () => {
    // Same seed → same paths; for one class the net is a monotonic function
    // of the gross value, so the percentiles map one to one.
    const gross = projectWealth([market({ rate: 7, vol: 20, taxOnGains: 0 })], { years: 10 })[10];
    const net = projectWealth([market({ rate: 7, vol: 20 })], { years: 10 })[10];
    expect(net.p90).toBeCloseTo(gross.p90 - 0.26 * (gross.p90 - 1000), 6);
    expect(net.p10).toBeCloseTo(gross.p10 - 0.26 * Math.max(0, gross.p10 - 1000), 6);
  });

  it("is reproducible for the same inputs", () => {
    const run = () => projectWealth([market({ rate: 7, vol: 20 })], { years: 5 })[5].p10;
    expect(run()).toBe(run());
  });

  it("widens when risky classes move together", () => {
    const classes = [market({ rate: 7, vol: 20 }), market({ type: "STOCK", rate: 7, vol: 20 })];
    const width = (rho) => {
      const last = projectWealth(classes, {
        years: 10,
        correlations: { types: ["ETF", "STOCK"], matrix: [[1, rho], [rho, 1]] },
      })[10];
      return last.p90 - last.p10;
    };
    expect(width(0.9)).toBeGreaterThan(width(0));
  });

  it("adds riskless classes to every path", () => {
    const risky = market({ rate: 7, vol: 20 });
    const savings = market({ type: "SAVINGS", value: 500, basis: 500, rate: 3, taxOnGains: 0 });
    const alone = projectWealth([risky], { years: 10 })[10];
    const both = projectWealth([risky, savings], { years: 10 })[10];
    expect(both.p10).toBeCloseTo(alone.p10 + both.byType.SAVINGS, 6);
    expect(both.p90).toBeCloseTo(alone.p90 + both.byType.SAVINGS, 6);
  });
});

describe("typicalContribution", () => {
  // Last 6 complete months (2026-07 is the current, partial month)
  const flows = {
    months: ["2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07"],
    series: {
      ETF: [9000, 30000, 1200, 1250, 1300, 15000, 1300, 99999],
      BOND: [0, 0, 0, 10000, 0, 8000, 0, 0],
      SAVINGS: [0, -20000, 0, 0, 0, 0, 0, 0],
    },
  };
  const types = ["ETF", "BOND", "SAVINGS"];

  it("takes each type's median month, so one-off big purchases drop out", () => {
    const typical = typicalContribution(flows, "2026-07-03", types, 6);
    expect(typical.months).toBe(6);
    // ETF Jan–Jun: 30000, 1200, 1250, 1300, 15000, 1300 → lower median 1300
    expect(typical.byType).toEqual({ ETF: 1300, BOND: 0, SAVINGS: 0 });
    expect(typical.total).toBe(1300);
  });

  it("looks only at the most recent months", () => {
    // Apr–Jun: 1300, 15000, 1300 → 1300; BOND 0, 8000, 0 → 0
    expect(typicalContribution(flows, "2026-07-03", types, 3).byType.ETF).toBe(1300);
    // Fewer complete months than the window: uses what there is
    expect(typicalContribution(flows, "2026-07-03", types, 24).months).toBe(7);
  });

  it("never goes negative", () => {
    const selling = { months: ["2026-01", "2026-02"], series: { ETF: [-500, -500] } };
    expect(typicalContribution(selling, "2026-03-01", ["ETF"], 6).byType.ETF).toBe(0);
  });
});

describe("defaultAssumptions", () => {
  const etf = { type: "ETF", kind: "market", historical_return: 17, volatility: 25, history_years: 2 };

  it("weights the own track record by its length when blending", () => {
    const { rate, vol } = defaultAssumptions(etf, "blended");
    expect(rate).toBeCloseTo(0.2 * 17 + 0.8 * 7, 6);
    expect(vol).toBeCloseTo(0.2 * 25 + 0.8 * 15, 6);
  });

  it("falls back to the reference when there is no history", () => {
    const fresh = { ...etf, historical_return: null, volatility: null };
    expect(defaultAssumptions(fresh, "historical")).toEqual({ rate: 7, vol: 15 });
  });

  it("uses the contractual yield for savings and bonds", () => {
    const savings = { type: "SAVINGS", kind: "savings", historical_return: 2.5 };
    expect(defaultAssumptions(savings, "longterm")).toEqual({ rate: 2.5, vol: 0 });
  });
});

it("cholesky factors a correlation matrix and rejects a non positive-definite one", () => {
  const L = cholesky([[1, 0.5], [0.5, 1]]);
  expect(L[1][0]).toBeCloseTo(0.5, 6);
  expect(L[1][1]).toBeCloseTo(Math.sqrt(0.75), 6);
  expect(cholesky([[1, 1.2], [1.2, 1]])).toBeNull();
});
