import React, { useState } from 'react';
import { useSelector } from 'react-redux';
import api from '../../services/api';
import { selectIsAdmin } from '../../store/slices/authSlice';
import { dateTime } from '../Trading/tradingFormat';
import FormulaDetail from './FormulaDetail';
import useLoad, { errorText } from './useLoad';
import { STATUSES, STATUS_LABELS, num, signed } from './quantFormat';
import './Quant.css';

const DEFAULT_FILTER = ['paper', 'live', 'validated'];

/**
 * Formula registry: every formula that went through the sieve in a generator run, with its lifecycle
 * status. Click -> metrics per period, real IC since paper, genealogy and history.
 */
const FormulasView = () => {
  const isAdmin = useSelector(selectIsAdmin);
  const [filter, setFilter] = useState(DEFAULT_FILTER);
  const [openId, setOpenId] = useState(null);
  const [notice, setNotice] = useState(null);
  const [{ loading, error, data }, reload] = useLoad(
    async () => (await api.getQuantFormulas(filter.join(','), 300)).data.formulas || [],
    [filter.join(',')],
    { refreshMs: 120000 },
  );

  if (openId) return <FormulaDetail formulaId={openId} onBack={() => { setOpenId(null); reload(); }} />;

  const toggle = (s) => setFilter((f) => (f.includes(s) ? f.filter((x) => x !== s) : [...f, s]));
  const runPromotion = async () => {
    try {
      const { data: r } = await api.runQuantPromotion();
      setNotice(`Promocja zlecona (task ${r.task_id}). Wynik za chwilę - odśwież listę.`);
    } catch (e) {
      setNotice(errorText(e, 'Nie udało się zlecić promocji'));
    }
  };
  const formulas = data || [];

  return (
    <div className="stats-view quant-view">
      <header className="stats-header sm-header">
        <div>
          <h2 className="stats-title">Wzory</h2>
          <p className="stats-subtitle">
            Rejestr wzorów quant: każdy, który przeszedł przez sito, z cyklem życia validated → paper → live → emerytura.
            Promocja do paper codziennie 01:30 UTC (HOLDOUT, deflated Sharpe, korelacja, sloty), live tylko ręcznie.
          </p>
        </div>
        {isAdmin && (
          <div className="sm-actions">
            <button className="btn-small" onClick={runPromotion}>Promocja teraz</button>
          </div>
        )}
      </header>
      {notice && <div className="notice-block">{notice}</div>}

      <div className="quant-chips" role="group" aria-label="Status">
        {STATUSES.map((s) => (
          <button key={s} className={`quant-chip status-${s} ${filter.includes(s) ? 'on' : ''}`} aria-pressed={filter.includes(s)}
            onClick={() => toggle(s)}>{STATUS_LABELS[s]}</button>
        ))}
      </div>

      {error && <div className="stats-error">{error}</div>}
      <section className="sm-card">
        <div className="stats-table-wrap">
          {formulas.length === 0 ? (
            <div className="stats-empty">{loading ? 'Ładowanie…' : 'Brak wzorów w wybranych statusach'}</div>
          ) : (
            <table className="stats-table">
              <thead>
                <tr><th>#</th><th>Status</th><th>Wzór</th><th>Generator</th><th className="num">Sharpe DEV</th>
                  <th className="num">rank IC DEV</th><th className="num">Sharpe HOLDOUT</th><th>Zmiana statusu</th></tr>
              </thead>
              <tbody>
                {formulas.map((f) => (
                  <tr key={f.id} className="clickable" onClick={() => setOpenId(f.id)}>
                    <td>{f.id}</td>
                    <td><span className={`quant-status status-${f.status}`}>{STATUS_LABELS[f.status] || f.status}</span></td>
                    <td className="quant-formula" title={f.hypothesis || ''}>{f.formula}</td>
                    <td>{f.generator}</td>
                    <td className="num">{num(f.score)}</td>
                    <td className="num">{signed(f.metrics?.dev?.rank_ic_mean, 4)}</td>
                    <td className="num">{num(f.metrics?.holdout?.sharpe_net)}</td>
                    <td>{dateTime(f.status_changed_at)}</td>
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

export default FormulasView;
