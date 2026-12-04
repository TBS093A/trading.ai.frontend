// Pure helpers of the quant dashboard (formula registry, monitor, formula accounts, generators)
import { dash } from '../Trading/tradingFormat';

export const STATUSES = ['validated', 'paper', 'live', 'retired', 'rejected', 'expired'];

export const STATUS_LABELS = {
  validated: 'validated', paper: 'paper', live: 'live', retired: 'emerytura', rejected: 'odrzucony', expired: 'wygasły',
};

export const PERIODS = [
  ['dev', 'DEV'], ['validation', 'VALIDATION'], ['holdout', 'HOLDOUT'],
];

export const num = (v, d = 2) => (v == null || Number.isNaN(Number(v)) ? dash : Number(v).toFixed(d));
export const signed = (v, d = 2) => (v == null || Number.isNaN(Number(v)) ? dash
  : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}`);
export const pctOf = (v, d = 1) => (v == null || Number.isNaN(Number(v)) ? dash
  : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(d)}%`);
export const usd = (v) => (v == null ? dash : `$${Number(v).toFixed(v < 1 ? 4 : 2)}`);

// One row per evaluation period from formula.metrics (dev / validation / holdout)
export const periodRows = (metrics = {}) => PERIODS
  .filter(([key]) => metrics && metrics[key])
  .map(([key, label]) => {
    const m = metrics[key];
    return {
      key, label,
      sharpe: m.sharpe_net, rankIc: m.rank_ic_mean, icir: m.icir, drawdown: m.max_drawdown,
      turnover: m.turnover, periods: m.n_periods, deflated: m.deflated_sharpe,
    };
  });

const PERIOD_COLORS = { dev: '#3987e5', validation: '#9b6dd6', holdout: '#e0a43a' };

// Equity curves of the latest evaluation (quant_backtests rows with equity_json [[t, equity], ...])
export const backtestSeries = (backtests = []) => backtests
  .filter((b) => Array.isArray(b.equity_json) && b.equity_json.length)
  .map((b) => ({
    key: b.period,
    label: (PERIODS.find(([k]) => k === b.period) || [b.period, b.period])[1],
    color: PERIOD_COLORS[b.period] || '#888',
    points: b.equity_json.map(([x, y]) => ({ x, y })),
  }));

// Compounded equity (start 1) of daily net returns from paper / live
export const cumulativeEquity = (days = []) => {
  let eq = 1;
  return days.map((d) => {
    eq *= 1 + (d.net || 0);
    return { x: d.day, y: eq };
  });
};

// Trailing mean over `window` values (nulls skipped); null until there is at least one value
export const rollingMean = (values, window) => values.map((_, i) => {
  const slice = values.slice(Math.max(0, i - window + 1), i + 1).filter((v) => v != null);
  return slice.length ? slice.reduce((a, b) => a + b, 0) / slice.length : null;
});

// Largest long and short target weights
export const topWeights = (weights = {}, n = 8) => {
  const entries = Object.entries(weights || {});
  const longs = entries.filter(([, w]) => w > 0).sort((a, b) => b[1] - a[1]).slice(0, n);
  const shorts = entries.filter(([, w]) => w < 0).sort((a, b) => a[1] - b[1]).slice(0, n);
  const gross = entries.reduce((s, [, w]) => s + Math.abs(w), 0);
  const net = entries.reduce((s, [, w]) => s + w, 0);
  return { longs, shorts, gross, net, count: entries.length };
};

// Trial stats -> one row per generator, best pass rate first (LLM vs random vs baseline)
export const generatorRows = (stats) => Object.entries(stats?.generators || {})
  .map(([generator, g]) => ({ generator, trials: g.trials, validated: g.validated, passRate: g.pass_rate }))
  .sort((a, b) => (b.passRate ?? -1) - (a.passRate ?? -1) || b.trials - a.trials);

// Rejections per sieve stage for one generator (where candidates die)
export const stageBreakdown = (stats, generator) => {
  const out = {};
  (stats?.groups || []).filter((g) => g.generator === generator).forEach((g) => {
    const key = g.outcome === 'validated' ? 'validated' : g.stage;
    out[key] = (out[key] || 0) + Number(g.n);
  });
  return Object.entries(out).sort((a, b) => b[1] - a[1]);
};

// Rebalance row for the history table
export const rebalanceRow = (r) => {
  const s = r.summary_json || {};
  return {
    id: r.id, at: r.at, status: r.status, reason: r.reason,
    orders: s.orders ?? 0, fills: s.fills ?? 0, turnover: s.turnover, equity: s.equity, fees: s.fees,
    funding: s.funding, formulas: s.formulas, reconcileBefore: s.reconcile_before ?? 0,
    reconcileAfter: s.reconcile_after ?? 0, exposure: factorExposure(s.factor_exposure),
  };
};

// Factor names the backend accepts in the account setting `neutralize` (GET /quant/risk/factors)
export const FACTOR_LABELS = {
  market: 'Beta do BTC', size: 'Wielkość (płynność)', momentum: 'Momentum', volatility: 'Zmienność',
};
export const factorLabel = (name) => FACTOR_LABELS[name] || name;

// Portfolio exposure per neutralized factor (X^T w) after a rebalance: the largest one by absolute value
// for the table cell, all of them for the tooltip. Near zero = neutralization worked.
export const factorExposure = (exposure) => {
  const entries = Object.entries(exposure || {}).filter(([, v]) => v != null && !Number.isNaN(Number(v)));
  if (!entries.length) return null;
  const [name, value] = entries.reduce((a, b) => (Math.abs(b[1]) > Math.abs(a[1]) ? b : a));
  return {
    name, value, max: Math.abs(value),
    title: entries.map(([k, v]) => `${factorLabel(k)}: ${signed(v, 3)}`).join('\n'),
  };
};

// Days of testnet / paper without a reconcile mismatch after execution (the F5 criterion)
export const cleanStreakDays = (rebalances = []) => {
  const sorted = [...rebalances].sort((a, b) => b.at - a.at);
  let n = 0;
  for (const r of sorted) {
    if ((r.summary_json?.reconcile_after ?? 0) > 0) break;
    if (['done', 'partial'].includes(r.status)) n += 1;
  }
  return n;
};

// Real (paper / live) rank IC vs DEV: share of the backtest edge that survived
export const edgeVerdict = (ratio) => {
  if (ratio == null) return { cls: '', label: 'za mało danych' };
  if (ratio >= 0.5) return { cls: 'pos', label: 'trzyma się backtestu' };
  if (ratio > 0) return { cls: 'warn', label: 'słabszy niż backtest' };
  return { cls: 'neg', label: 'odwrócony' };
};

export const EXCHANGES = [
  ['paper', 'Paper (symulacja)'],
  ['binance_futures_testnet', 'Binance Futures testnet'],
];

export const QUANT_EVENT_LABELS = {
  rebalance: 'Rebalans', rebalance_error: 'Błąd rebalansu', reconcile: 'Rekoncyliacja', fill_deviation: 'Odchylenie wypełnienia',
  guard_stale_data: 'Stare dane', guard_daily_loss: 'Dzienna strata', guard_turnover_spike: 'Skok obrotu',
  guard_kill_switch: 'Kill switch', formula_error: 'Błąd wzoru', kill_switch: 'Kill switch włączony',
  account_created: 'Konto utworzone',
};
