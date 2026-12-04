import React, { useState } from 'react';
import { useSelector } from 'react-redux';
import api from '../../services/api';
import { selectIsAdmin } from '../../store/slices/authSlice';
import { ColumnChart } from '../Stats/charts/MiniCharts';
import { dateTime, dash } from '../Trading/tradingFormat';
import useLoad, { errorText } from './useLoad';
import { generatorRows, stageBreakdown, usd } from './quantFormat';
import './Quant.css';

const pctRate = (v) => (v == null ? dash : `${(v * 100).toFixed(v < 0.01 ? 2 : 1)}%`);

/**
 * Generator comparison: how many candidates each generator (LLM, random, baseline) proposed, what share
 * survived the sieve (DEV + VALIDATION), where the rest died, and what the LLM runs cost.
 */
const GeneratorsView = () => {
  const isAdmin = useSelector(selectIsAdmin);
  const [notice, setNotice] = useState(null);
  const [{ loading, error, data }, reload] = useLoad(async () => {
    const [stats, runs] = await Promise.all([api.getQuantTrialStats(), api.getQuantResearchRuns(50)]);
    return { stats: stats.data, runs: runs.data.runs || [] };
  }, [], { refreshMs: 120000 });

  const stats = data?.stats;
  const runs = data?.runs || [];
  const rows = generatorRows(stats);
  const llmRuns = runs.filter((r) => r.cost_usd != null);
  const totalCost = llmRuns.reduce((s, r) => s + Number(r.cost_usd || 0), 0);
  const llmValidated = llmRuns.reduce((s, r) => s + Number(r.n_validated || 0), 0);

  const start = (label, fn) => async () => {
    try {
      const { data: r } = await fn();
      setNotice(`${label} zlecony (task ${r.task_id}). Wynik pojawi się po zakończeniu przebiegu.`);
    } catch (e) {
      setNotice(errorText(e, `Nie udało się zlecić: ${label}`));
    }
  };

  return (
    <div className="stats-view quant-view">
      <header className="stats-header sm-header">
        <div>
          <h2 className="stats-title">Generatory wzorów</h2>
          <p className="stats-subtitle">
            Każdy kandydat przechodzi to samo sito (sanity, DEV, VALIDATION, korekta na liczbę prób). Odsetek
            przepuszczonych mówi, czy LLM daje coś ponad losowe wzory i baseline.
          </p>
        </div>
        <div className="sm-actions">
          <button className="btn-small" onClick={reload}>Odśwież</button>
          {isAdmin && (
            <>
              <button className="btn-small" onClick={start('Generator LLM', api.runQuantGenerator)}>Generator LLM</button>
              <button className="btn-small" onClick={start('Random', () => api.runQuantResearch('random'))}>Random</button>
              <button className="btn-small" onClick={start('Baseline', () => api.runQuantResearch('baseline'))}>Baseline</button>
            </>
          )}
        </div>
      </header>
      {notice && <div className="notice-block">{notice}</div>}
      {error && <div className="stats-error">{error}</div>}

      <div className="sm-tiles">
        <div className="sm-tile"><span className="sm-tile-label">Próby</span><span className="sm-tile-value">{stats?.trials ?? dash}</span>
          <span className="sm-tile-sub">wzorów w rejestrze: {stats?.formulas ?? dash}</span></div>
        <div className="sm-tile"><span className="sm-tile-label">Koszt LLM (ostatnie {llmRuns.length} przebiegów)</span>
          <span className="sm-tile-value">{usd(totalCost)}</span>
          <span className="sm-tile-sub">{llmValidated ? `${usd(totalCost / llmValidated)} za wzór validated` : 'brak validated'}</span></div>
      </div>

      <section className="sm-card">
        <h3 className="sm-card-title">Odsetek przechodzących sito</h3>
        <ColumnChart data={rows.map((r) => ({ label: r.generator, value: (r.passRate || 0) * 100 }))}
          height={180} color="#3987e5" yFormat={(v) => `${Number(v).toFixed(1)}%`} tooltipLabel="przechodzi"
          empty={loading ? 'Ładowanie…' : 'Brak prób'} />
        <div className="stats-table-wrap">
          {rows.length > 0 && (
            <table className="stats-table">
              <thead><tr><th>Generator</th><th className="num">Próby</th><th className="num">Validated</th>
                <th className="num">Odsetek</th><th>Gdzie odpadają</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.generator}>
                    <td>{r.generator}</td>
                    <td className="num">{r.trials}</td>
                    <td className="num">{r.validated}</td>
                    <td className="num">{pctRate(r.passRate)}</td>
                    <td><div className="quant-stages">
                      {stageBreakdown(stats, r.generator).map(([stage, n]) => <span key={stage}>{stage}: {n}</span>)}
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <section className="sm-card">
        <h3 className="sm-card-title">Przebiegi</h3>
        <div className="stats-table-wrap">
          {runs.length === 0 ? <div className="stats-empty">{loading ? 'Ładowanie…' : 'Brak przebiegów'}</div> : (
            <table className="stats-table">
              <thead><tr><th>#</th><th>Start</th><th>Generator</th><th>Model</th><th>Status</th><th className="num">Zaproponowane</th>
                <th className="num">Poprawne</th><th className="num">Validated</th><th className="num">Tokeny</th><th className="num">Koszt</th></tr></thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id}>
                    <td>{r.id}</td>
                    <td>{dateTime(r.created_at)}</td>
                    <td>{r.generator}</td>
                    <td>{r.model || dash}</td>
                    <td title={r.error || ''}><span className={`quant-status status-${r.status}`}>{r.status}</span></td>
                    <td className="num">{r.n_proposed ?? dash}</td>
                    <td className="num">{r.n_valid ?? dash}</td>
                    <td className="num">{r.n_validated ?? dash}</td>
                    <td className="num">{r.prompt_tokens == null ? dash : `${r.prompt_tokens} / ${r.output_tokens ?? 0}`}</td>
                    <td className="num">{r.cost_usd == null ? dash : usd(r.cost_usd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
};

export default GeneratorsView;
