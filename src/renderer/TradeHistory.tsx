import { Fragment, useMemo } from 'react';
import { ChevronRight, List, NotebookPen } from 'lucide-react';
import { toPercent } from '../analytics.ts';
import { classify, displayDate, formatAmount, units, type Account, type Day, type Journal, type Trade } from '../model.ts';
import { Status } from './ui.tsx';
import { hasTradeEvidence, TradeEvidence } from './TradeEvidence.tsx';
import { Media } from './Attachments.tsx';

export function TradeHistory({ account, journal, openTrade }: { account: Account; journal: Journal; openTrade: (trade: Trade) => void }) {
  const groups = useMemo(() => {
    const byDate = new Map<string, { trades: Trade[]; day?: Day }>();
    for (const day of journal.days) {
      if (day.note || day.attachments?.length) byDate.set(day.date, { trades: [], day });
    }
    for (const trade of [...journal.trades].sort((a, b) => b.time.localeCompare(a.time))) {
      const group = byDate.get(trade.date);
      if (group) group.trades.push(trade);
      else byDate.set(trade.date, { trades: [trade] });
    }
    return [...byDate].sort(([a], [b]) => b.localeCompare(a));
  }, [journal]);
  const initial = units(account.initial);
  return <>
    <div className="page-heading"><div><h1>Historial</h1><p>Operaciones registradas · {account.name}</p></div></div>
    <section className="stat-panel history-panel">
      <header><h2><List size={20} /> Operaciones</h2><span className="muted">{journal.trades.length} registradas</span></header>
      {groups.length ? <div className="history-scroll"><table>
        <thead><tr><th scope="col">Hora de cierre</th><th scope="col">Instrumento</th><th scope="col">Estado</th>
          <th scope="col">Resultado neto</th><th scope="col">Sobre capital inicial</th><th scope="col"><span className="sr-only">Ficha</span></th></tr></thead>
        {groups.map(([date, { trades, day }]) => <tbody className="history-day" key={date}>
          <tr><th className="history-date" scope="rowgroup" colSpan={6}><time dateTime={date}>
            {displayDate(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </time></th></tr>
          {day && <tr className="history-day-media"><td colSpan={6}><div className="history-day-note stack compact">
            <h3><NotebookPen size={15} />{day.note ? 'Nota del día' : 'Audio del día'}</h3>
            {day.note && <p className="evidence-text">{day.note}</p>}
            {day.attachments?.map(item => <Media key={item.id} account={account.id} attachment={item} />)}
          </div></td></tr>}
          {trades.map(trade => {
            const pnl = units(trade.amount);
            const rate = toPercent(pnl, initial);
            const outcome = classify(pnl, account);
            const symbol = trade.symbol || 'Operación';
            const hasEvidence = hasTradeEvidence(trade);
            return <Fragment key={trade.id}>
              <tr data-outcome={outcome} className={hasEvidence ? 'has-evidence' : undefined}>
                <td>{trade.time || '—'}</td><td>{symbol}</td><td><Status kind={outcome} /></td><td>{formatAmount(pnl, account.currency, true)}</td>
                <td>{rate === null ? '—' : (rate > 0 ? '+' : '') + rate.toLocaleString('es-ES', { maximumFractionDigits: 3 }) + ' %'}</td>
                <td><button className="icon-button" type="button" aria-label={`Abrir ficha de ${symbol}`} onClick={() => openTrade(trade)}><ChevronRight size={17} /></button></td>
              </tr>
              {hasEvidence && <tr className="history-evidence"><td colSpan={6}><TradeEvidence account={account.id} trade={trade} preview /></td></tr>}
            </Fragment>;
          })}
        </tbody>)}
      </table></div> : <p className="muted chart-empty">Las operaciones guardadas aparecerán aquí.</p>}
    </section>
  </>;
}
