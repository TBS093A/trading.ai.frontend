import {
  periodRows, backtestSeries, cumulativeEquity, rollingMean, topWeights, generatorRows, stageBreakdown,
  rebalanceRow, cleanStreakDays, edgeVerdict, signed, pctOf, factorExposure, factorLabel,
} from './quantFormat';

test('factor exposure picks the largest by absolute value and lists all in the title', () => {
  const e = factorExposure({ market: 0.002, size: -0.031, momentum: null });
  expect(e).toMatchObject({ name: 'size', value: -0.031, max: 0.031 });
  expect(e.title.split('\n')).toHaveLength(2);
  expect(e.title).toContain('Beta do BTC');
  expect(factorExposure({})).toBeNull();
  expect(factorExposure(undefined)).toBeNull();
  expect(rebalanceRow({ id: 1, summary_json: { factor_exposure: { market: 0.01 } } }).exposure.name).toBe('market');
  expect(rebalanceRow({ id: 2, summary_json: {} }).exposure).toBeNull();
  expect(factorLabel('unknown_factor')).toBe('unknown_factor');
});

test('period rows follow DEV, VALIDATION, HOLDOUT and skip missing periods', () => {
  const rows = periodRows({ holdout: { sharpe_net: 0.8 }, dev: { sharpe_net: 1.5, rank_ic_mean: 0.03 } });
  expect(rows.map((r) => r.key)).toEqual(['dev', 'holdout']);
  expect(rows[0]).toMatchObject({ sharpe: 1.5, rankIc: 0.03 });
  expect(periodRows(null)).toEqual([]);
});

test('backtest series keep only periods with an equity curve', () => {
  const s = backtestSeries([
    { period: 'dev', equity_json: [[1, 1], [2, 1.1]] },
    { period: 'validation', equity_json: [] },
    { period: 'holdout', equity_json: [[3, 0.9]] },
  ]);
  expect(s.map((x) => x.key)).toEqual(['dev', 'holdout']);
  expect(s[0].points).toEqual([{ x: 1, y: 1 }, { x: 2, y: 1.1 }]);
  expect(s[1].label).toBe('HOLDOUT');
});

test('cumulative equity compounds daily nets', () => {
  const eq = cumulativeEquity([{ day: 1, net: 0.1 }, { day: 2, net: -0.1 }, { day: 3, net: null }]);
  expect(eq.map((p) => p.y)).toEqual([1.1, expect.closeTo(0.99, 10), expect.closeTo(0.99, 10)]);
});

test('rolling mean skips nulls', () => {
  expect(rollingMean([1, null, 3, 5], 2)).toEqual([1, 1, 3, 4]);
  expect(rollingMean([null], 3)).toEqual([null]);
});

test('top weights split longs and shorts and sum gross / net', () => {
  const t = topWeights({ A: 0.1, B: -0.2, C: 0.05, D: -0.05 }, 1);
  expect(t.longs).toEqual([['A', 0.1]]);
  expect(t.shorts).toEqual([['B', -0.2]]);
  expect(t.gross).toBeCloseTo(0.4);
  expect(t.net).toBeCloseTo(-0.1);
  expect(t.count).toBe(4);
});

test('generator rows rank by pass rate, stages by count', () => {
  const stats = {
    generators: { random: { trials: 100, validated: 2, pass_rate: 0.02 }, llm: { trials: 40, validated: 4, pass_rate: 0.1 } },
    groups: [
      { generator: 'llm', outcome: 'rejected', stage: 'dev', n: 30 },
      { generator: 'llm', outcome: 'rejected', stage: 'sanity', n: 6 },
      { generator: 'llm', outcome: 'validated', stage: 'validation', n: 4 },
      { generator: 'random', outcome: 'rejected', stage: 'dev', n: 98 },
    ],
  };
  expect(generatorRows(stats).map((r) => r.generator)).toEqual(['llm', 'random']);
  expect(stageBreakdown(stats, 'llm')).toEqual([['dev', 30], ['sanity', 6], ['validated', 4]]);
  expect(generatorRows(null)).toEqual([]);
});

test('rebalance rows and clean reconcile streak', () => {
  const rebalances = [
    { id: 3, at: 300, status: 'done', summary_json: { reconcile_after: 0, orders: 4 } },
    { id: 2, at: 200, status: 'failed', reason: 'stale_data', summary_json: {} },
    { id: 1, at: 100, status: 'done', summary_json: { reconcile_after: 2 } },
    { id: 0, at: 0, status: 'done', summary_json: {} },
  ];
  expect(rebalanceRow(rebalances[0])).toMatchObject({ orders: 4, reconcileAfter: 0 });
  expect(rebalanceRow({ id: 9, summary_json: null }).fills).toBe(0);
  expect(cleanStreakDays(rebalances)).toBe(1);   // stops at the mismatch, failed days do not count
  expect(cleanStreakDays([])).toBe(0);
});

test('edge verdict and number formats', () => {
  expect(edgeVerdict(0.7).cls).toBe('pos');
  expect(edgeVerdict(0.2).cls).toBe('warn');
  expect(edgeVerdict(-0.1).cls).toBe('neg');
  expect(edgeVerdict(null).cls).toBe('');
  expect(signed(-0.123, 2)).toBe('−0.12');
  expect(pctOf(0.0512)).toBe('+5.1%');
  expect(pctOf(null)).toBe('–');
});
