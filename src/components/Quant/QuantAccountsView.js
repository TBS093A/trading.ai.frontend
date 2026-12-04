import React, { useState } from 'react';
import { useSelector } from 'react-redux';
import api from '../../services/api';
import { selectIsAdmin } from '../../store/slices/authSlice';
import { LineChart } from '../Stats/charts/MiniCharts';
import { money, signedMoney, pctSigned, price, dateTime, tone, dash } from '../Trading/tradingFormat';
import useLoad, { errorText } from './useLoad';
import {
  EXCHANGES, QUANT_EVENT_LABELS, topWeights, rebalanceRow, cleanStreakDays, num, pctOf, signed, factorLabel,
} from './quantFormat';
import './Quant.css';

const TESTNET_CLEAN_DAYS = 14;
// |X^T w| above this after neutralization means something went wrong (exposures are z-scores, gross <= leverage)
const EXPOSURE_WARN = 0.05;

const Tile = ({ label, value, sub, cls, title }) => (
  <div className="sm-tile" title={title}>
    <span className="sm-tile-label">{label}</span>
    <span className={`sm-tile-value ${cls || ''}`}>{value}</span>
    {sub && <span className="sm-tile-sub">{sub}</span>}
  </div>
);

const exchangeLabel = (ex) => (EXCHANGES.find(([k]) => k === ex) || [ex, ex])[1];

const NewAccountForm = ({ onCreated, onCancel }) => {
  const [form, setForm] = useState({
    name: '', exchange: 'paper', starting_equity: 10000, leverage: 2, max_weight: 0.1, target_vol_annual: 0.2,
  });
  const [neutralize, setNeutralize] = useState(null);   // null = backend default until the list loads
  const [{ data: risk }] = useLoad(async () => (await api.getQuantRiskFactors()).data, []);
  const factors = risk?.factors || [];
  const chosen = neutralize ?? risk?.default ?? [];
  const toggle = (name) => setNeutralize(
    chosen.includes(name) ? chosen.filter((n) => n !== name) : factors.map((f) => f.name).filter((n) => n === name || chosen.includes(n)),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = {
        name: form.name.trim(),
        exchange: form.exchange,
        settings: {
          leverage: Number(form.leverage), max_weight: Number(form.max_weight), target_vol_annual: Number(form.target_vol_annual),
          ...(neutralize ? { neutralize } : {}),
        },
      };
      if (form.exchange === 'paper') body.starting_equity = Number(form.starting_equity);
      const { data } = await api.createQuantAccount(body);
      onCreated(data?.account?.id ?? data?.id);
    } catch (err) {
      setError(errorText(err, 'Nie udało się utworzyć konta'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="sm-card">
      <h3 className="sm-card-title">Nowe konto wzorów</h3>
      <p className="sm-card-sub">
        Konto handluje portfelem ze wszystkich wzorów paper i live. Testnet bierze kapitał z salda giełdy;
        jedno konto na klucz API.
      </p>
      <form className="quant-form" onSubmit={submit}>
        <label className="add-field"><span className="stats-label">Nazwa</span>
          <input className="input" required maxLength={100} value={form.name} onChange={set('name')} /></label>
        <label className="add-field"><span className="stats-label">Giełda</span>
          <select className="input" value={form.exchange} onChange={set('exchange')}>
            {EXCHANGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select></label>
        {form.exchange === 'paper' && (
          <label className="add-field"><span className="stats-label">Kapitał startowy (USDT)</span>
            <input className="input" type="number" min="100" step="100" value={form.starting_equity} onChange={set('starting_equity')} /></label>
        )}
        <label className="add-field"><span className="stats-label">Dźwignia (1-5)</span>
          <input className="input" type="number" min="1" max="5" step="1" value={form.leverage} onChange={set('leverage')} /></label>
        <label className="add-field"><span className="stats-label">Maks. waga symbolu</span>
          <input className="input" type="number" min="0.01" max="1" step="0.01" value={form.max_weight} onChange={set('max_weight')} /></label>
        <label className="add-field"><span className="stats-label">Docelowa zmienność roczna</span>
          <input className="input" type="number" min="0.02" max="2" step="0.01" value={form.target_vol_annual} onChange={set('target_vol_annual')} /></label>
        {factors.length > 0 && (
          <fieldset className="quant-factors">
            <legend className="stats-label">Neutralizacja faktorów ryzyka</legend>
            {factors.map((f) => (
              <label key={f.name} className="quant-factor" title={f.doc}>
                <input type="checkbox" checked={chosen.includes(f.name)} onChange={() => toggle(f.name)} />
                <span>{factorLabel(f.name)}</span>
              </label>
            ))}
            <span className="stats-muted">
              {chosen.length ? 'Portfel bez ekspozycji na zaznaczone faktory - zostaje tylko alfa wzorów.'
                : 'Bez neutralizacji: tylko neutralność dolarowa (long = short).'}
              {risk?.research && ` Sito i monitor neutralizują: ${risk.research.map(factorLabel).join(', ') || 'nic'}.`}
            </span>
          </fieldset>
        )}
        {error && <div className="stats-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn-small" onClick={onCancel}>Anuluj</button>
          <button type="submit" className="btn-small primary" disabled={busy || !form.name.trim()}>{busy ? '…' : 'Utwórz'}</button>
        </div>
      </form>
    </section>
  );
};

const WeightList = ({ title, rows }) => (
  <div>
    <span className="stats-label">{title}</span>
    {rows.length === 0 ? <div className="stats-muted">brak</div> : (
      <ul>{rows.map(([s, w]) => <li key={s}><span>{s}</span><span className={tone(w)}>{pctOf(w)}</span></li>)}</ul>
    )}
  </div>
);

/**
 * One formula account: equity, open positions, latest target weights, rebalance history (with the reconcile
 * check of testnet), fills and the event log.
 */
const AccountDetail = ({ accountId, onBack }) => {
  const isAdmin = useSelector(selectIsAdmin);
  const [tab, setTab] = useState('rebalances');
  const [notice, setNotice] = useState(null);
  const [{ loading, error, data }, reload] = useLoad(async () => {
    const [view, eq, reb, fills, ev] = await Promise.all([
      api.getQuantAccount(accountId),
      api.getAccountEquity(accountId),
      api.getQuantRebalances(accountId, 90),
      api.getQuantFills(accountId, 200),
      api.getAccountEvents(accountId, 200),
    ]);
    return {
      view: view.data, equity: eq.data.equity || [], rebalances: reb.data.rebalances || [],
      fills: fills.data.fills || [], events: ev.data.events || [],
    };
  }, [accountId], { refreshMs: 60000 });

  if (loading && !data) return <div className="stats-empty">Ładowanie konta…</div>;
  if (!data) return <div className="stats-error">{error}</div>;

  const { view, equity, rebalances, fills, events } = data;
  const a = view.account;
  const cur = a.base_currency || 'USDT';
  const ret = a.starting_equity ? view.equity / a.starting_equity - 1 : null;
  const weights = topWeights(view.target?.weights_json, 8);
  const formulasUsed = view.target?.formulas_json ? Object.keys(view.target.formulas_json).length : 0;
  const streak = cleanStreakDays(rebalances);
  const isExchange = a.exchange !== 'paper';
  const rows = rebalances.map(rebalanceRow);

  const rebalanceNow = async () => {
    try {
      const { data: r } = await api.runQuantRebalance();
      setNotice(`Rebalans zlecony (task ${r.task_id}). Odśwież za chwilę.`);
    } catch (e) {
      setNotice(errorText(e, 'Nie udało się zlecić rebalansu'));
    }
  };

  return (
    <div className="stats-view quant-view">
      <header className="stats-header sm-header">
        <div>
          <button className="link-btn" onClick={onBack}>← Wszystkie konta</button>
          <h2 className="stats-title">{a.name}</h2>
          <p className="stats-subtitle">
            {exchangeLabel(a.exchange)} · dźwignia {view.settings?.leverage ?? dash}× · maks. waga {pctOf(view.settings?.max_weight, 0)}
            {' '}· vol {pctOf(view.settings?.target_vol_annual, 0)} · statusy wzorów: {(view.settings?.formula_statuses || []).join(', ')}
            {' '}· neutralizacja: {(view.settings?.neutralize || []).map(factorLabel).join(', ') || 'brak'}
          </p>
        </div>
        <div className="sm-actions">
          <button className="btn-small" onClick={reload}>Odśwież</button>
          {isAdmin && <button className="btn-small" onClick={rebalanceNow}>Rebalans teraz</button>}
        </div>
      </header>
      {notice && <div className="notice-block">{notice}</div>}
      {a.kill_switch && <div className="notice-block danger-block">Kill switch włączony: {a.kill_reason || 'bez powodu'}</div>}
      {error && <div className="stats-error">{error}</div>}

      <div className="sm-tiles">
        <Tile label="Kapitał" value={money(view.equity, cur)} sub={`niezrealizowane ${signedMoney(view.unrealized, cur)}`} />
        <Tile label="Zwrot" value={pctSigned(ret == null ? null : ret * 100)} cls={tone(ret)} sub={`start ${money(a.starting_equity, cur, 0)}`} />
        <Tile label="Pozycje" value={view.positions.length} sub={`cel: ${weights.count} symboli z ${formulasUsed} wzorów`} />
        {isExchange ? (
          <Tile label="Dni bez rozjazdu" value={streak} cls={streak >= TESTNET_CLEAN_DAYS ? 'pos' : ''}
            title="Kolejne udane rebalanse bez różnicy pozycji giełda vs księga po wykonaniu"
            sub={`kryterium testnetu: ${TESTNET_CLEAN_DAYS} dni`} />
        ) : (
          <Tile label="Ekspozycja celu" value={`${num(weights.gross)}×`} sub={`netto ${pctOf(weights.net)}`} />
        )}
      </div>

      <section className="sm-card">
        <h3 className="sm-card-title">Kapitał</h3>
        <LineChart
          series={[{ key: 'eq', label: 'Kapitał', color: '#3987e5', points: equity.map((e) => ({ x: Date.parse(e.market_time) || e.market_time, y: e.equity })) }]}
          height={220} yFormat={(v) => money(v, cur, 0)} refLines={[{ y: a.starting_equity, label: 'start' }]}
          empty="Brak punktów kapitału - pojawią się po pierwszym rebalansie" />
      </section>

      <section className="sm-card">
        <h3 className="sm-card-title">Ostatnie wagi docelowe</h3>
        <p className="sm-card-sub">
          {view.target ? `z ${dateTime(view.target.at)} · brutto ${num(weights.gross)}× · netto ${pctOf(weights.net)}` : 'Jeszcze nie było rebalansu'}
        </p>
        {view.target && (
          <div className="quant-weights">
            <WeightList title="Long" rows={weights.longs} />
            <WeightList title="Short" rows={weights.shorts} />
          </div>
        )}
      </section>

      <section className="sm-card">
        <h3 className="sm-card-title">Otwarte pozycje</h3>
        <div className="stats-table-wrap">
          {view.positions.length === 0 ? <div className="stats-empty">Brak pozycji</div> : (
            <table className="stats-table">
              <thead><tr><th>Symbol</th><th className="num">Ilość</th><th className="num">Śr. cena</th><th className="num">Mark</th>
                <th className="num">Niezrealiz.</th><th className="num">Zrealiz.</th><th className="num">Opłaty</th><th className="num">Funding</th></tr></thead>
              <tbody>
                {view.positions.map((p) => {
                  const upnl = p.mark_price != null ? (p.mark_price - p.avg_price) * p.qty : null;
                  return (
                    <tr key={p.symbol}>
                      <td>{p.symbol} <span className={p.qty > 0 ? 'pos' : 'neg'}>{p.qty > 0 ? 'long' : 'short'}</span></td>
                      <td className="num">{Math.abs(p.qty).toPrecision(4)}</td>
                      <td className="num">{price(p.avg_price)}</td>
                      <td className="num">{price(p.mark_price)}</td>
                      <td className={`num ${tone(upnl)}`}>{signedMoney(upnl, cur)}</td>
                      <td className={`num ${tone(p.realized_pnl)}`}>{signedMoney(p.realized_pnl, cur)}</td>
                      <td className="num">{money(p.fees, cur)}</td>
                      <td className={`num ${tone(-p.funding)}`}>{signedMoney(-p.funding, cur)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <section className="sm-card">
        <div className="hub-tabs inline-tabs">
          {[['rebalances', `Rebalanse (${rows.length})`], ['fills', `Wypełnienia (${fills.length})`], ['events', `Zdarzenia (${events.length})`]].map(([k, l]) => (
            <button key={k} className={`hub-tab ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)}>{l}</button>
          ))}
        </div>

        {tab === 'rebalances' && (
          <div className="stats-table-wrap">
            {rows.length === 0 ? <div className="stats-empty">Brak rebalansów (cron 00:05 UTC)</div> : (
              <table className="stats-table">
                <thead><tr><th>Kiedy</th><th>Status</th><th className="num">Wzory</th><th className="num">Zlecenia</th><th className="num">Wypełn.</th>
                  <th className="num">Obrót</th><th className="num">Opłaty</th><th className="num">Funding</th><th className="num">Kapitał</th>
                  <th className="num" title="Największa ekspozycja portfela na neutralizowany faktor (X^T w); blisko 0 = neutralizacja działa">Ekspozycja</th>
                  {isExchange && <th className="num" title="Różnice pozycji przed / po wykonaniu">Rekoncyl.</th>}<th>Powód</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>{dateTime(r.at)}</td>
                      <td><span className={`quant-status status-${r.status}`}>{r.status}</span></td>
                      <td className="num">{r.formulas ?? dash}</td>
                      <td className="num">{r.orders}</td>
                      <td className="num">{r.fills}</td>
                      <td className="num">{num(r.turnover)}</td>
                      <td className="num">{r.fees == null ? dash : money(r.fees, cur)}</td>
                      <td className="num">{r.funding == null ? dash : signedMoney(-r.funding, cur)}</td>
                      <td className="num">{r.equity == null ? dash : money(r.equity, cur, 0)}</td>
                      <td className={`num ${r.exposure && r.exposure.max > EXPOSURE_WARN ? 'warn' : ''}`} title={r.exposure?.title}>
                        {r.exposure ? `${factorLabel(r.exposure.name)} ${signed(r.exposure.value, 3)}` : dash}</td>
                      {isExchange && <td className={`num ${r.reconcileAfter > 0 ? 'neg' : ''}`}>{r.reconcileBefore} / {r.reconcileAfter}</td>}
                      <td className="sig-reason">{r.reason || ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {tab === 'fills' && (
          <div className="stats-table-wrap">
            {fills.length === 0 ? <div className="stats-empty">Brak wypełnień</div> : (
              <table className="stats-table">
                <thead><tr><th>Kiedy</th><th>Symbol</th><th>Strona</th><th className="num">Ilość</th><th className="num">Cena</th>
                  <th className="num">Opłata</th><th className="num">Zrealiz.</th></tr></thead>
                <tbody>
                  {fills.map((f) => (
                    <tr key={f.id}>
                      <td>{dateTime(f.at)}</td>
                      <td>{f.symbol}{f.reduce_only ? <span className="stats-muted"> reduce</span> : null}</td>
                      <td className={f.side === 'buy' ? 'pos' : 'neg'}>{f.side}</td>
                      <td className="num">{Number(f.qty).toPrecision(4)}</td>
                      <td className="num">{price(f.price)}</td>
                      <td className="num">{money(f.fee, cur)}</td>
                      <td className={`num ${tone(f.realized_pnl)}`}>{signedMoney(f.realized_pnl, cur)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {tab === 'events' && (
          <ul className="event-log">
            {events.length === 0 && <li className="stats-muted">Brak wpisów</li>}
            {events.map((e, i) => (
              <li key={`${e.created_at}-${i}`} className={`event ${e.kind}`}>
                <span className="event-time">{dateTime(e.market_time || Date.parse(e.created_at))}</span>
                <span className="event-kind">{QUANT_EVENT_LABELS[e.kind] || e.kind}</span>
                <span className="event-msg">{e.message}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};

/**
 * Formula accounts (strategy='formula'): paper simulation or Binance Futures testnet, trading the combined
 * portfolio of paper / live formulas once a day.
 */
const QuantAccountsView = () => {
  const isAdmin = useSelector(selectIsAdmin);
  const [openId, setOpenId] = useState(null);
  const [creating, setCreating] = useState(false);
  const [{ loading, error, data }, reload] = useLoad(
    async () => (await api.getQuantAccounts()).data.accounts || [], [], { refreshMs: 60000 },
  );

  if (openId) return <AccountDetail accountId={openId} onBack={() => { setOpenId(null); reload(); }} />;
  const accounts = data || [];

  return (
    <div className="stats-view quant-view">
      <header className="stats-header sm-header">
        <div>
          <h2 className="stats-title">Konta wzorów</h2>
          <p className="stats-subtitle">
            Portfel łączy sygnały wzorów paper i live (normalizacja, kowariancja Ledoit-Wolf, vol targeting) i raz dziennie
            (00:05 UTC) rebalansuje konto. Konta wzorów nie pojawiają się w zakładce kont setupów.
          </p>
        </div>
        {isAdmin && !creating && (
          <div className="sm-actions"><button className="btn-small primary" onClick={() => setCreating(true)}>Nowe konto</button></div>
        )}
      </header>
      {error && <div className="stats-error">{error}</div>}
      {creating && (
        <NewAccountForm onCancel={() => setCreating(false)}
          onCreated={(id) => { setCreating(false); reload(); if (id) setOpenId(id); }} />
      )}

      <section className="sm-card">
        <div className="stats-table-wrap">
          {accounts.length === 0 ? <div className="stats-empty">{loading ? 'Ładowanie…' : 'Brak kont wzorów'}</div> : (
            <table className="stats-table">
              <thead><tr><th>Konto</th><th>Giełda</th><th className="num">Kapitał</th><th className="num">Zwrot</th>
                <th className="num">Pozycje</th><th>Ostatni cel</th><th>Stan</th></tr></thead>
              <tbody>
                {accounts.map((v) => {
                  const a = v.account;
                  const cur = a.base_currency || 'USDT';
                  const ret = a.starting_equity ? v.equity / a.starting_equity - 1 : null;
                  return (
                    <tr key={a.id} className="clickable" onClick={() => setOpenId(a.id)}>
                      <td>{a.name}</td>
                      <td>{exchangeLabel(a.exchange)}</td>
                      <td className="num">{money(v.equity, cur)}</td>
                      <td className={`num ${tone(ret)}`}>{pctSigned(ret == null ? null : ret * 100)}</td>
                      <td className="num">{v.positions.length}</td>
                      <td>{v.target ? dateTime(v.target.at) : dash}</td>
                      <td>{a.kill_switch ? <span className="neg">kill switch</span> : a.enabled ? 'aktywne' : 'wyłączone'}</td>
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

export default QuantAccountsView;
