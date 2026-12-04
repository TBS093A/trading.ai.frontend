import React, { useState } from 'react';
import { useSelector } from 'react-redux';
import api from '../../services/api';
import { selectIsAdmin } from '../../store/slices/authSlice';
import { LineChart, ColumnChart } from '../Stats/charts/MiniCharts';
import { dateTime, dash } from '../Trading/tradingFormat';
import useLoad, { errorText } from './useLoad';
import {
  STATUS_LABELS, periodRows, backtestSeries, cumulativeEquity, rollingMean, num, signed, pctOf,
} from './quantFormat';

const DEFAULT_MIN_PAPER_DAYS = 60;   // backend: RegistrySettings.min_paper_days (QUANT_MIN_PAPER_DAYS)

const FormulaLink = ({ f, onOpen }) => (
  <button type="button" className="link-btn quant-formula" onClick={() => onOpen(f.id)} title={f.hypothesis || ''}>
    #{f.id} <span className={`quant-status status-${f.status}`}>{STATUS_LABELS[f.status] || f.status}</span> {f.formula}
  </button>
);

const RetireDialog = ({ onConfirm, onCancel, busy }) => {
  const [reason, setReason] = useState('');
  return (
    <div className="account-modal-overlay" onClick={onCancel}>
      <div className="account-modal ks-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="ks-modal-body">
          <h3>Emerytura wzoru?</h3>
          <p>Wzór przestaje handlować od następnego rebalansu (pozycje zejdą do nowych wag). Tego nie da się cofnąć.</p>
          <label className="add-field">
            <span className="stats-label">Powód (w historii wzoru)</span>
            <input className="input" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
          </label>
          <div className="form-actions">
            <button className="btn-small" onClick={onCancel}>Anuluj</button>
            <button className="btn-small ks-confirm" disabled={busy} onClick={() => onConfirm(reason)}>{busy ? '…' : 'Emerytura'}</button>
          </div>
        </div>
      </div>
    </div>
  );
};

/**
 * One formula: metrics per evaluation period, backtest equity, real IC since paper, genealogy and the
 * event history. Admin: paper -> live (30 days of paper, free live slot) and retirement.
 */
const FormulaDetail = ({ formulaId, onBack }) => {
  const isAdmin = useSelector(selectIsAdmin);
  const [current, setCurrent] = useState(formulaId);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [retiring, setRetiring] = useState(false);
  const [{ loading, error, data }, reload] = useLoad(async () => {
    const [detail, trace, daily] = await Promise.all([
      api.getQuantFormula(current), api.getQuantFormulaTrace(current),
      api.getQuantFormulaDaily(current).catch(() => ({ data: { days: [] } })),
    ]);
    return { formula: detail.data, trace: trace.data, days: daily.data.days || [] };
  }, [current]);

  if (loading && !data) return <div className="stats-empty">Ładowanie wzoru…</div>;
  if (!data) return <div className="stats-error">{error}</div>;

  const { formula: f, trace, days } = data;
  const rows = periodRows(f.metrics);
  const series = backtestSeries(f.backtests);
  const paperDays = f.status === 'paper' ? Math.floor((Date.now() - f.status_changed_at) / 86400000) : null;
  const minPaperDays = f.min_paper_days ?? DEFAULT_MIN_PAPER_DAYS;
  const rankIcs = days.map((d) => d.rank_ic);
  const rolling = rollingMean(rankIcs, 30);
  const devIc = f.metrics?.dev?.rank_ic_mean;

  const act = async (fn) => {
    setBusy(true);
    setActionError(null);
    try {
      await fn();
      setRetiring(false);
      reload();
    } catch (e) {
      setActionError(errorText(e, 'Operacja nie powiodła się'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stats-view quant-view">
      <header className="stats-header sm-header">
        <div>
          <button className="link-btn" onClick={onBack}>← Wszystkie wzory</button>
          <h2 className="stats-title">
            Wzór #{f.id} <span className={`quant-status status-${f.status}`}>{STATUS_LABELS[f.status] || f.status}</span>
          </h2>
          <p className="stats-subtitle">
            {f.generator} · {f.family || 'bez rodziny'} · utworzony {dateTime(f.created_at)} · status od {dateTime(f.status_changed_at)}
          </p>
        </div>
        {isAdmin && ['paper', 'live'].includes(f.status) && (
          <div className="sm-actions">
            {f.status === 'paper' && (
              <button className="btn-small primary" disabled={busy || paperDays < minPaperDays}
                title={paperDays < minPaperDays ? `Live po ${minPaperDays} dniach paper (teraz ${paperDays})` : 'Promocja paper → live'}
                onClick={() => act(() => api.promoteQuantFormula(f.id))}>Promuj do live</button>
            )}
            <button className="btn-small" disabled={busy} onClick={() => setRetiring(true)}>Emerytura</button>
          </div>
        )}
      </header>
      {actionError && <div className="stats-error">{actionError}</div>}

      <section className="sm-card">
        <pre className="quant-formula-block">{f.formula}</pre>
        {f.canonical && f.canonical !== f.formula && <p className="sm-card-sub">Postać kanoniczna: <code>{f.canonical}</code></p>}
        {f.hypothesis && <p className="sm-card-sub">Hipoteza: {f.hypothesis}</p>}
        <p className="sm-card-sub stats-muted">fingerprint {f.formula_hash}</p>
      </section>

      <section className="sm-card">
        <h3 className="sm-card-title">Wyniki w okresach oceny</h3>
        <p className="sm-card-sub">DEV i VALIDATION z sita; HOLDOUT (ostatnie 90 dni) sprawdzany raz, przy promocji.</p>
        <div className="stats-table-wrap">
          {rows.length === 0 ? <div className="stats-empty">Brak metryk</div> : (
            <table className="stats-table">
              <thead><tr><th>Okres</th><th className="num">Sharpe netto</th><th className="num">rank IC</th><th className="num">ICIR</th>
                <th className="num">Deflated Sharpe</th><th className="num">Max DD</th><th className="num">Obrót</th><th className="num">Rebalanse</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key}>
                    <td>{r.label}</td>
                    <td className="num">{num(r.sharpe)}</td>
                    <td className="num">{signed(r.rankIc, 4)}</td>
                    <td className="num">{num(r.icir)}</td>
                    <td className="num">{r.deflated == null ? dash : num(r.deflated, 3)}</td>
                    <td className="num neg">{pctOf(r.drawdown)}</td>
                    <td className="num">{num(r.turnover)}</td>
                    <td className="num">{r.periods ?? dash}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        {series.length > 0 && (
          <LineChart series={series} height={220} yFormat={(v) => Number(v).toFixed(2)}
            refLines={[{ y: 1, label: 'start' }]} empty="Brak krzywej kapitału" />
        )}
      </section>

      <section className="sm-card">
        <h3 className="sm-card-title">Na żywo od wejścia na paper ({days.length} dni)</h3>
        <p className="sm-card-sub">
          Dzienny rank IC na danych, których selekcja nie widziała, i średnia z 30 dni.
          {devIc != null && ` Backtest DEV: ${signed(devIc, 4)}.`} Monitor wycofuje wzór, gdy 30-dniowe IC &lt; 0 i t &lt; −1.
        </p>
        {days.length === 0 ? <div className="stats-empty">Brak dni na paper - pojawią się po pierwszym przebiegu monitora (00:30 UTC).</div> : (
          <>
            <ColumnChart data={days.map((d, i) => ({ label: new Date(d.day).toLocaleDateString(), value: d.rank_ic, i }))}
              height={160} color="#3fae7a" negColor="#d9534f" yFormat={(v) => Number(v).toFixed(3)} valueLabels={false}
              refLine={devIc != null ? { y: devIc, label: 'DEV' } : null} tooltipLabel="rank IC" />
            <LineChart
              series={[
                { key: 'roll', label: 'rank IC 30d', color: '#3987e5', points: days.map((d, i) => ({ x: d.day, y: rolling[i] })) },
                { key: 'eq', label: 'kapitał wzoru', color: '#e0a43a', points: cumulativeEquity(days).map((p) => ({ x: p.x, y: p.y - 1 })) },
              ]}
              height={200} yFormat={(v) => Number(v).toFixed(3)} refLines={[{ y: 0, label: '0' }]}
            />
          </>
        )}
      </section>

      <section className="sm-card">
        <h3 className="sm-card-title">Genealogia</h3>
        <div className="quant-genealogy">
          <div><span className="stats-label">Rodzic</span>{trace.parent ? <FormulaLink f={trace.parent} onOpen={setCurrent} /> : <span className="stats-muted"> brak (wzór od zera)</span>}</div>
          <div><span className="stats-label">Potomkowie ({trace.children.length})</span>
            {trace.children.length === 0 ? <span className="stats-muted"> brak</span> : (
              <ul>{trace.children.map((c) => <li key={c.id}><FormulaLink f={c} onOpen={setCurrent} /></li>)}</ul>
            )}
          </div>
        </div>
      </section>

      <section className="sm-card">
        <h3 className="sm-card-title">Historia</h3>
        <div className="stats-table-wrap">
          <table className="stats-table">
            <thead><tr><th>Kiedy</th><th>Zdarzenie</th><th>Status</th><th>Kto</th><th>Powód</th></tr></thead>
            <tbody>
              {trace.events.slice().reverse().map((e) => (
                <tr key={e.id}>
                  <td>{dateTime(e.at)}</td>
                  <td>{e.kind}</td>
                  <td>{e.from_status ? `${e.from_status} → ` : ''}{e.to_status}</td>
                  <td>{e.actor}</td>
                  <td className="sig-reason">{e.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {retiring && <RetireDialog busy={busy} onCancel={() => setRetiring(false)}
        onConfirm={(reason) => act(() => api.retireQuantFormula(f.id, reason))} />}
    </div>
  );
};

export default FormulaDetail;
