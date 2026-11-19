import { Fragment, useMemo } from 'react';
import { ChevronRight, List } from 'lucide-react';
import { toPercent } from '../analytics.ts';
import { classify, displayDate, formatAmount, units, type Account, type Trade } from '../model.ts';
import { Status } from './ui.tsx';
import { hasTradeEvidence, TradeEvidence } from './TradeEvidence.tsx';

export function TradeHistory({ account, trades, openTrade }: { account: Account; trades: Trade[]; openTrade: (trade: Trade) => void }) {
  const sorted = useMemo(() => [...trades].sort((a, b) => b.date.localeCompare(a.date) || b.time.localeCompare(a.time)), [trades]);
  const initial = units(account.initial);
  return <>
    <div className="page-heading"><div><h1>Historial</h1><p>Operaciones registradas · {account.name}</p></div></div>
    <section className="stat-panel history-panel">
      <header><h2><List size={20} /> Operaciones</h2><span className="muted">{trades.length} registradas</span></header>
      {sorted.length ? <div className="history-scroll"><table>
        <thead><tr><th scope="col">Fecha de cierre</th><th scope="col">Instrumento</th><th scope="col">Estado</th>
          <th scope="col">Resultado neto</th><th scope="col">Sobre capital inicial</th><th scope="col"><span className="sr-only">Ficha</span></th></tr></thead>
        <tbody>{sorted.map(trade => {
          const pnl = units(trade.amount);
          const rate = toPercent(pnl, initial);
          const outcome = classify(pnl, account);
          const symbol = trade.symbol || 'Operación';
          const hasEvidence = hasTradeEvidence(trade);
          return <Fragment key={trade.id}>
          <tr data-outcome={outcome} className={hasEvidence ? 'has-evidence' : undefined}>
            <td>{displayDate(trade.date, { day: 'numeric', month: 'short', year: 'numeric' })}{trade.time && <small>{trade.time}</small>}</td>
            <td>{symbol}</td><td><Status kind={outcome} /></td><td>{formatAmount(pnl, account.currency, true)}</td>
            <td>{rate === null ? '—' : (rate > 0 ? '+' : '') + rate.toLocaleString('es-ES', { maximumFractionDigits: 3 }) + ' %'}</td>
            <td><button className="icon-button" type="button" aria-label={`Abrir ficha de ${symbol}`} onClick={() => openTrade(trade)}><ChevronRight size={17} /></button></td>
          </tr>
          {hasEvidence && <tr className="history-evidence"><td colSpan={6}><TradeEvidence account={account.id} trade={trade} preview /></td></tr>}
          </Fragment>;
        })}</tbody>
      </table></div> : <p className="muted chart-empty">Las operaciones guardadas aparecerán aquí.</p>}
    </section>
  </>;
}
