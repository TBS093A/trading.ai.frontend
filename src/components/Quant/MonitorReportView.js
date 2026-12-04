import React, { useState } from 'react';
import { useSelector } from 'react-redux';
import api from '../../services/api';
import { selectIsAdmin } from '../../store/slices/authSlice';
import { DivergingBars } from '../Stats/charts/MiniCharts';
import { dateTime, dash } from '../Trading/tradingFormat';
import FormulaDetail from './FormulaDetail';
import useLoad, { errorText } from './useLoad';
import { STATUS_LABELS, edgeVerdict, num, signed, pctOf } from './quantFormat';
import './Quant.css';

/**
 * Real IC vs backtest: the goal of the paper phase. Per active formula: rank IC / Sharpe since paper next to
 * DEV, VALIDATION and HOLDOUT, and the share of the DEV edge that survived (real / DEV rank IC).
 */
const MonitorReportView = () => {
  const isAdmin = useSelector(selectIsAdmin);
  const [includeRetired, setIncludeRetired] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [notice, setNotice] = useState(null);
  const [{ loading, error, data }] = useLoad(
    async () => (await api.getQuantMonitorReport(includeRetired)).data,
    [includeRetired],
    { refreshMs: 300000 },
  );

  if (openId) return <FormulaDetail formulaId={openId} onBack={() => setOpenId(null)} />;

  const runMonitor = async () => {
    try {
      const { data: r } = await api.runQuantMonitor();
      setNotice(`Monitor zlecony (task ${r.task_id}).`);
    } catch (e) {
      setNotice(errorText(e, 'Nie udało się zlecić monitora'));
    }
  };
  const items = data?.formulas || [];
  const summary = data?.summary || {};
  const bars = items
    .filter((i) => i.real.days > 0 && i.real_vs_dev_rank_ic != null)
    .map((i) => ({ label: `#${i.id} ${i.formula.slice(0, 28)}`, value: i.real_vs_dev_rank_ic }));
  const median = summary.median_real_vs_dev_rank_ic;

  return (
    <div className="stats-view quant-view">
      <header className="stats-header sm-header">
        <div>
          <h2 className="stats-title">Realne IC vs backtest</h2>
          <p className="stats-subtitle">
            Monitor (00:30 UTC) liczy dla wzorów paper i live dzienny wynik na danych po promocji. Iloraz
            realnego rank IC do DEV mówi, ile przewagi z backtestu przetrwało; 1 = tyle samo, 0 = nic, &lt; 0 = sygnał się odwrócił.
          </p>
        </div>
        <div className="sm-actions">
          <label className="quant-toggle">
            <input type="checkbox" checked={includeRetired} onChange={(e) => setIncludeRetired(e.target.checked)} /> z emerytowanymi
          </label>
          {isAdmin && <button className="btn-small" onClick={runMonitor}>Monitor teraz</button>}
        </div>
      </header>
      {notice && <div className="notice-block">{notice}</div>}
      {error && <div className="stats-error">{error}</div>}

      <div className="sm-tiles">
        <div className="sm-tile"><span className="sm-tile-label">Wzory</span><span className="sm-tile-value">{summary.formulas ?? dash}</span>
          <span className="sm-tile-sub">z dniami na żywo: {summary.with_paper_days ?? 0}</span></div>
        <div className="sm-tile" title="Mediana ilorazu realne rank IC / DEV rank IC">
          <span className="sm-tile-label">Przetrwała przewaga (mediana)</span>
          <span className={`sm-tile-value ${edgeVerdict(median).cls}`}>{median == null ? dash : `${Math.round(median * 100)}%`}</span>
          <span className="sm-tile-sub">{edgeVerdict(median).label}</span>
        </div>
      </div>

      {bars.length > 0 && (
        <section className="sm-card">
          <h3 className="sm-card-title">Realne / DEV rank IC per wzór</h3>
          <DivergingBars rows={bars} format={(v) => `${Math.round(v * 100)}%`} />
        </section>
      )}

      <section className="sm-card">
        <div className="stats-table-wrap">
          {items.length === 0 ? <div className="stats-empty">{loading ? 'Ładowanie…' : 'Brak aktywnych wzorów'}</div> : (
            <table className="stats-table">
              <thead>
                <tr><th>#</th><th>Status</th><th>Wzór</th><th className="num">Dni</th>
                  <th className="num">rank IC realne</th><th className="num">DEV</th><th className="num">VALID.</th><th className="num">HOLDOUT</th>
                  <th className="num">Sharpe realny</th><th className="num">Sharpe DEV</th><th className="num">Wynik</th><th className="num">Max DD</th>
                  <th className="num">Realne / DEV</th></tr>
              </thead>
              <tbody>
                {items.map((i) => {
                  const v = edgeVerdict(i.real_vs_dev_rank_ic);
                  return (
                    <tr key={i.id} className="clickable" onClick={() => setOpenId(i.id)}>
                      <td>{i.id}</td>
                      <td><span className={`quant-status status-${i.status}`}>{STATUS_LABELS[i.status] || i.status}</span></td>
                      <td className="quant-formula" title={`od ${dateTime(i.status_changed_at)}`}>{i.formula}</td>
                      <td className="num">{i.real.days}</td>
                      <td className="num">{signed(i.real.rank_ic_mean, 4)}</td>
                      <td className="num">{signed(i.backtest.dev?.rank_ic_mean, 4)}</td>
                      <td className="num">{signed(i.backtest.validation?.rank_ic_mean, 4)}</td>
                      <td className="num">{signed(i.backtest.holdout?.rank_ic_mean, 4)}</td>
                      <td className="num">{num(i.real.sharpe_net)}</td>
                      <td className="num">{num(i.backtest.dev?.sharpe_net)}</td>
                      <td className="num">{pctOf(i.real.total_return)}</td>
                      <td className="num neg">{pctOf(i.real.max_drawdown)}</td>
                      <td className={`num ${v.cls}`} title={v.label}>
                        {i.real_vs_dev_rank_ic == null ? dash : `${Math.round(i.real_vs_dev_rank_ic * 100)}%`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
};

export default MonitorReportView;
