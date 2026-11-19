import { useId, useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, ChevronLeft, ChevronRight, NotebookPen, Plus, ReceiptText, Save, Trash2, Trophy, Wallet } from 'lucide-react';
import {
  calculatePlan, calendarDates, classify, dailyTotals, dateKey, decimal, displayDate,
  formatAmount, moveMonth, phaseLabel, phases, units, type Account, type Day, type Journal, type Outcome,
  type Phase, type PhaseCompletion, type Settings, type Trade, type Withdrawal,
} from '../model.ts';
import { Alert, Field, Modal, Status, useAction } from './ui.tsx';
import { Media, RecorderControls, Thumbnail, useAttachments, useVoiceRecording } from './Attachments.tsx';
import { accountBalance } from '../analytics.ts';
import { ResultPeriods } from './Statistics.tsx';
import { hasTradeEvidence, TradeEvidence } from './TradeEvidence.tsx';

const weekdays = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const tradeDragType = 'application/x-bitacora-trade';

export function Calendar({ account, journal, settings, month, setMonth, openDay, addTrade, editTrade, refresh, onSettings }: {
  account: Account; journal: Journal; settings: Settings; month: string; setMonth: (month: string) => void;
  openDay: (day: string) => void; addTrade: (day: string) => void;
  editTrade: (trade: Trade) => void; refresh: () => Promise<void>; onSettings: (settings: Settings) => void;
}) {
  const today = dateKey();
  const dates = calendarDates(month, settings.weekends);
  const columns = settings.weekends ? 7 : 5;
  const weeks = dates.length / columns;
  const totals = useMemo(() => dailyTotals(journal), [journal]);
  const tradesByDay = useMemo(() => {
    const groups = new Map<string, Trade[]>();
    for (const trade of journal.trades) {
      const entries = groups.get(trade.date);
      if (entries) entries.push(trade);
      else groups.set(trade.date, [trade]);
    }
    return groups;
  }, [journal]);
  const [destination, setDestination] = useState('');
  const [dragged, setDragged] = useState<Trade | null>(null);
  const moving = useAction();
  function clearDrag() { setDestination(''); setDragged(null); }
  const labels = new Map(journal.days.map(day => [day.date, day.override]));
  const dateTitle = displayDate(month, { month: 'long', year: 'numeric' });
  return <>
    <div className="page-heading calendar-heading">
      <div><h1>Calendario</h1><p>Diario de operaciones · {account.name}</p></div>
      <section className="calendar-balance" aria-label="Saldo de la cuenta">
        <span><Wallet size={15} />Saldo actual</span>
        <strong>{formatAmount(accountBalance(account, journal), account.currency)}</strong>
      </section>
      <button className="primary" onClick={() => addTrade(today)}><Plus size={18} /> Nueva operación</button>
    </div>
    <Alert>{moving.error}</Alert>
    <div className="calendar-layout">
    <section className="calendar-panel">
      <header className="calendar-header">
        <div className="month-controls">
          <h2>{dateTitle}</h2>
          <div className="arrow-group">
            <button className="icon-button" aria-label="Mes anterior" onClick={() => setMonth(moveMonth(month, -1))}><ChevronLeft size={20} /></button>
            <button className="icon-button" aria-label="Mes siguiente" onClick={() => setMonth(moveMonth(month, 1))}><ChevronRight size={20} /></button>
          </div>
        </div>
        <button className="secondary small" onClick={() => setMonth(today)}>Hoy</button>
      </header>
      <div className="calendar-grid" style={{
        gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
        gridTemplateRows: `auto repeat(${weeks}, minmax(clamp(78px, calc((100vh - 375px) / ${weeks}), 123px), auto))`,
      }}>
        {weekdays.slice(0, columns).map(day => <div className="weekday" key={day}>{day}</div>)}
        {dates.map(date => {
          const total = totals.get(date);
          const outcome = total?.count ? labels.get(date) || classify(total.pnl, account) : null;
          const withdrawal = Boolean(total?.withdrawn);
          const completions = total?.phases ?? [];
          const amount = total ? formatAmount(total.pnl, account.currency, true) : '';
          const descriptor = displayDate(date, { day: 'numeric', month: 'long', year: 'numeric' });
          return <article key={date} className={`calendar-day ${date.slice(0,7) !== month.slice(0,7) ? 'outside' : ''} ${date === today ? 'is-today' : ''} ${withdrawal ? 'has-withdrawal' : outcome ? 'has-' + outcome.toLowerCase() : ''}${completions.length ? ' has-phase' : ''}${destination === date ? ' drag-destination' : ''}`}
            data-date={date} onDragOver={event => {
              if (!dragged || dragged.date === date || !event.dataTransfer.types.includes(tradeDragType)) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
              setDestination(date);
            }} onDragLeave={event => {
              if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
                setDestination(current => current === date ? '' : current);
              }
            }} onDrop={event => {
              const id = event.dataTransfer.getData(tradeDragType);
              if (!dragged || dragged.id !== id || dragged.date === date) return;
              event.preventDefault();
              clearDrag();
              void moving.run(async () => {
                await window.journal.moveTrade(account.id, id, date);
                await refresh();
              });
            }}>
            <div className="day-top">
              <button type="button" className="day-create" onClick={() => addTrade(date)}
                aria-label={[`Nueva operación el ${descriptor}`, outcome ? `Total ${outcome} · ${amount}` : '',
                  withdrawal ? 'Retirada' : '', ...completions.map(completion => phaseLabel(completion.phase))].filter(Boolean).join(', ')}
                aria-current={date === today ? 'date' : undefined}>
                <span className="day-number">{Number(date.slice(-2))}</span>
              </button>
              <button type="button" className="day-details icon-button" aria-label={`Detalle del ${descriptor}`} title="Detalle del día" onClick={() => openDay(date)}>
                <NotebookPen size={15} />
              </button>
            </div>
            {(tradesByDay.get(date) ?? []).map(trade => {
              const result = units(trade.amount);
              const formatted = formatAmount(result, account.currency, true);
              const image = trade.attachments.find(item => item.kind === 'image');
              return <button type="button" key={trade.id} className={`calendar-trade${dragged?.id === trade.id ? ' dragging' : ''}`}
                data-outcome={classify(result, account)}
                draggable={!moving.busy} title={`${trade.symbol || 'Operación'} · ${formatted}. Arrastra para cambiar de día.`}
                onClick={() => editTrade(trade)} onDragStart={event => {
                  event.dataTransfer.setData(tradeDragType, trade.id);
                  event.dataTransfer.effectAllowed = 'move';
                  setDragged(trade);
                }} onDragEnd={clearDrag}>
                {image && <Thumbnail account={account.id} attachment={image} />}
                <span className="trade-tile-label"><span>{trade.symbol || 'Operación'}</span><strong>{formatted}</strong></span>
              </button>;
            })}
            <div className="day-markers">
              {outcome && <div className="day-total"><span>Total</span><Status kind={outcome}>{amount}</Status></div>}
              {withdrawal && <Status kind="withdrawal">{formatAmount(total!.withdrawn, account.currency)}</Status>}
              {completions.map(completion => <Status key={completion.id} kind="phase">{phaseLabel(completion.phase)}</Status>)}
            </div>
          </article>;
        })}
      </div>
      <footer className="calendar-legend">
        <span><i className="legend-dot tp" /> TP</span><span><i className="legend-dot be" /> BE</span>
        <span><i className="legend-dot sl" /> SL</span><span><i className="legend-dot withdrawal" /> Retirada</span>
        <span><i className="legend-dot phase" /> Fase superada</span>
      </footer>
    </section>
    <aside className="calendar-results" aria-label="Resultados del calendario">
      <ResultPeriods daily={totals} account={account} settings={settings} month={month} setMonth={setMonth} onSettings={onSettings} />
    </aside>
    </div>
  </>;
}

type Movement = Withdrawal | PhaseCompletion;

function MovementEditor({ account, date, item, onClose, refresh }: {
  account: Account; date: string; item?: Movement; onClose: () => void; refresh: () => Promise<void>;
}) {
  const savedPhase = item && 'phase' in item ? item : undefined;
  const withdrawal = item && 'amount' in item ? item : undefined;
  const [kind, setKind] = useState<'withdrawal' | 'phase'>(savedPhase ? 'phase' : 'withdrawal');
  const [phase, setPhase] = useState<Phase | ''>(savedPhase?.phase ?? '');
  const [amount, setAmount] = useState(withdrawal?.amount ?? '');
  const [note, setNote] = useState(withdrawal?.note ?? '');
  const [confirm, setConfirm] = useState(false);
  const action = useAction();
  const label = kind === 'phase' ? 'fase superada' : 'retirada';
  const submit = () => action.run(async () => {
    if (kind === 'phase') {
      if (!phase) throw new Error('Elige la fase superada.');
      await window.journal.savePhaseCompletion(account.id, { date, phase }, item?.id);
    } else await window.journal.saveWithdrawal(account.id, { date, amount, note }, item?.id);
    await refresh(); onClose();
  });
  return <Modal title={item ? `Editar ${label}` : 'Registrar movimiento'} onClose={() => !action.busy && onClose()}>
    <form onSubmit={event => { event.preventDefault(); void submit(); }}>
      <div className="dialog-body stack">
        {!item && <div className="movement-toggle" role="group" aria-label="Tipo de movimiento">
          <button type="button" className="secondary" aria-pressed={kind === 'withdrawal'} disabled={action.busy} onClick={() => { setKind('withdrawal'); action.setError(''); }}><ArrowDownLeft size={16} />Retirada</button>
          <button type="button" className="secondary" aria-pressed={kind === 'phase'} disabled={action.busy} onClick={() => { setKind('phase'); action.setError(''); }}><Trophy size={16} />Fase superada</button>
        </div>}
        {kind === 'phase' ? <>
          <Field label="Fase superada"><select required value={phase} onChange={event => setPhase(event.target.value ? Number(event.target.value) as Phase : '')}>
            <option value="">Seleccionar fase</option>{phases.map(value => <option key={value} value={value}>Fase {value}</option>)}
          </select></Field>
          <p className="muted">Al cierre de este día, el saldo volverá a {formatAmount(units(account.initial), account.currency)}. El resultado acumulado de la nueva fase empezará en cero.</p>
        </> : <>
          <Field label={`Importe de la retirada · ${account.currency}`}><input inputMode="decimal" required value={amount}
            onChange={event => setAmount(event.target.value)} placeholder="0,00" /></Field>
          <Field label="Nota"><textarea rows={3} value={note} onChange={event => setNote(event.target.value)} /></Field>
          <p className="muted">La retirada se restará del saldo desde este día.</p>
        </>}
        <Alert>{action.error}</Alert>
        {confirm && <div className="confirm-inline">
          <span>¿Eliminar esta {label}?</span>
          <button type="button" className="secondary small" onClick={() => setConfirm(false)}>Conservar</button>
          <button type="button" className="danger small" disabled={action.busy} onClick={() => void action.run(async () => {
            if (savedPhase) await window.journal.deletePhaseCompletion(account.id, savedPhase.id);
            if (withdrawal) await window.journal.deleteWithdrawal(account.id, withdrawal.id);
            await refresh(); onClose();
          })}>Eliminar</button>
        </div>}
      </div>
      <footer className="dialog-footer">
        {item && !confirm && <button type="button" className="text-danger" onClick={() => setConfirm(true)}><Trash2 size={16} /> Eliminar</button>}
        <div className="spacer" /><button type="button" className="secondary" onClick={onClose} disabled={action.busy}>Cancelar</button>
        <button type="submit" className="primary" disabled={action.busy || confirm}>Guardar {label}</button>
      </footer>
    </form>
  </Modal>;
}

export function DayPanel({ account, journal, date, microphone, onClose, editTrade, refresh }: {
  account: Account; journal: Journal; date: string; microphone: string; onClose: () => void; editTrade: (trade: Trade) => void; refresh: () => Promise<void>;
}) {
  const trades = journal.trades.filter(trade => trade.date === date);
  const withdrawals = journal.withdrawals.filter(withdrawal => withdrawal.date === date);
  const completions = journal.phaseCompletions.filter(completion => completion.date === date);
  const saved = journal.days.find(day => day.date === date);
  const [day, setDay] = useState<Day>(saved ?? { date, note: '', override: '' });
  const formId = useId();
  const recordings = useAttachments(account.id, saved?.attachments);
  const voice = useVoiceRecording(account.id, microphone, recording => {
    recordings.add(recording);
    setFeedback('');
  });
  const dirty = day.note !== (saved?.note ?? '') || day.override !== (saved?.override ?? '')
    || recordings.items.map(item => item.id).join() !== (saved?.attachments ?? []).map(item => item.id).join();
  const [movement, setMovement] = useState<Movement | 'new' | null>(null);
  const [feedback, setFeedback] = useState('');
  const action = useAction();
  const pnl = trades.reduce((sum, trade) => sum + units(trade.amount), 0n);
  const outcome = saved?.override || classify(pnl, account);
  const title = displayDate(date, { weekday: 'long', day: 'numeric', month: 'long' });
  return <Modal title={title} subtitle={account.name} onClose={() => { if (!voice.busy && !action.busy) onClose(); }}
    implicitDismiss={!dirty && !voice.busy && !action.busy} variant="day-drawer">
    <div className="dialog-body day-detail stack">
      <section className="day-summary">
        <span>Resultado del día</span>
        <div>{trades.length > 0 ? <><strong className={pnl < 0n ? 'negative' : pnl ? 'positive' : ''}>{formatAmount(pnl, account.currency, true)}</strong><Status kind={outcome} /></> : <strong>—</strong>}</div>
      </section>
      <div className="day-actions">
        <button className="secondary" disabled={voice.busy} onClick={() => setMovement('new')}><ArrowDownLeft size={17} /> Registrar movimiento</button>
      </div>
      <section className="stack compact">
        <div className="section-title"><h3>Operaciones</h3><span>{trades.length}</span></div>
        {trades.length === 0 ? <div className="day-empty"><ReceiptText size={19} /><p>Sin operaciones registradas</p></div>
          : <div className="entry-list">{trades.map(trade => {
            const plan = calculatePlan(trade);
            const amount = units(trade.amount);
            const description = [trade.direction || plan.direction, trade.session, trade.time].filter(Boolean).join(' · ');
            return <div className="day-trade-entry" key={trade.id}>
              <button className="entry-row" disabled={voice.busy} onClick={() => editTrade(trade)}>
                <div className="entry-icon"><ArrowUpRight size={17} /></div>
                <div className="entry-text"><strong>{trade.symbol || 'Operación'}</strong>{description && <small>{description}</small>}</div>
                <strong className={amount < 0n ? 'negative' : amount ? 'positive' : ''}>{formatAmount(amount, account.currency, true)}</strong>
                <ChevronRight size={16} className="muted" />
              </button>
              {hasTradeEvidence(trade) && <TradeEvidence account={account.id} trade={trade} />}
            </div>;
          })}</div>}
      </section>
      {(withdrawals.length > 0 || completions.length > 0) && <section className="stack compact">
        <div className="section-title"><h3>Movimientos</h3><span>{withdrawals.length + completions.length}</span></div>
        <div className="entry-list">{withdrawals.map(item => <button className="entry-row" key={item.id} onClick={() => setMovement(item)}>
          <div className="entry-icon gold"><ArrowDownLeft size={17} /></div>
          <div className="entry-text"><strong>Retirada</strong>{item.note && <small>{item.note}</small>}</div>
          <strong className="gold">{formatAmount(-units(item.amount), account.currency)}</strong><ChevronRight size={16} className="muted" />
        </button>)}
          {completions.map(item => <button className="entry-row" key={item.id} onClick={() => setMovement(item)}>
            <div className="entry-icon phase"><Trophy size={17} /></div><div className="entry-text"><strong>{phaseLabel(item.phase)}</strong></div>
            <ChevronRight size={16} className="muted" />
          </button>)}
        </div>
      </section>}
      <form id={formId} className="day-notes stack compact" onSubmit={event => {
        event.preventDefault();
        if (voice.busy) return;
        void action.run(async () => {
          await window.journal.saveDay(account.id, day, recordings.items.map(item => item.id));
          await recordings.settle();
          await refresh();
          setDay(previous => ({ ...previous, note: previous.note.trim() }));
          setFeedback('Cambios guardados');
        });
      }}>
        {trades.length > 0 && <Field label="Etiqueta del día"><select value={day.override} onChange={event => {
          setDay(previous => ({ ...previous, override: event.target.value as Outcome | '' })); setFeedback('');
        }}>
          <option value="">Automática · {classify(pnl, account)}</option><option>TP</option><option>BE</option><option>SL</option>
        </select></Field>}
        <div className="section-title"><h3><NotebookPen size={16} /> Nota del día</h3></div>
        <textarea aria-label="Nota del día" rows={4} value={day.note} onChange={event => { setDay(previous => ({ ...previous, note: event.target.value })); setFeedback(''); }} />
        <RecorderControls voice={voice} disabled={action.busy} ready={recordings.items.some(item => item.id === voice.latest)} />
        {recordings.items.map(item => <Media key={item.id} account={account.id} attachment={item} onRemove={() => {
          recordings.remove(item.id); setFeedback('');
        }} />)}
        <Alert>{action.error}</Alert>
      </form>
    </div>
    <footer className="dialog-footer day-save">
      <span role="status" className="muted">{dirty ? 'Cambios sin guardar' : feedback}</span>
      <button className="primary" type="submit" form={formId} disabled={action.busy || voice.busy}><Save size={17} /> Guardar cambios del día</button>
    </footer>
    {movement && <MovementEditor account={account} date={date} item={movement === 'new' ? undefined : movement}
      onClose={() => setMovement(null)} refresh={refresh} />}
  </Modal>;
}
