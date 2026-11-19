import { useEffect, useMemo, useRef } from 'react';
import Chart from 'chart.js/auto';
import { ArrowDownLeft, CalendarDays, ChartNoAxesCombined, Wallet } from 'lucide-react';
import { AnalyticsDashboard } from './AnalyticsDashboard.tsx';
import { balanceHistory, latestPhaseCompletion } from '../analytics.ts';
import {
  addDays, dailyTotals, dateKey, displayDate, formatAmount, monthStart, periodRanges, phaseLabel, units,
  type Account, type Journal, type Settings,
} from '../model.ts';

const displayShort = (date: string) => displayDate(date, { day: 'numeric', month: 'short' });
const longTitles: Record<Settings['multiMonthPeriod'], string> = {
  quarter: 'Resultado trimestral', semester: 'Resultado semestral', year: 'Resultado anual',
};

function Balance({ points, currency, theme }: { points: ReturnType<typeof balanceHistory>; currency: string; theme: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const style = getComputedStyle(document.documentElement);
    const css = (key: string) => style.getPropertyValue(key).trim();
    const accent = css('--accent');
    const chart = new Chart(ref.current, {
      type: 'line',
      data: {
        labels: points.map(point => displayShort(point.date)),
        datasets: [{
          data: points.map(point => Number(point.value) / 1e8),
          borderColor: accent, borderWidth: 2.5, tension: 0.18, fill: true,
          pointBorderWidth: 0,
          pointRadius: points.map(point => point.phases.length ? 6 : point.withdrawal ? 5 : 2.5),
          pointHoverRadius: 6,
          pointStyle: points.map(point => point.phases.length ? 'rectRot' : 'circle'),
          pointBackgroundColor: points.map(point => point.phases.length ? css('--phase-ink') : point.withdrawal ? css('--gold') : accent),
          backgroundColor: context => {
            const area = context.chart.chartArea;
            if (!area) return 'transparent';
            const gradient = context.chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
            gradient.addColorStop(0, css('--chart-fill'));
            gradient.addColorStop(1, 'transparent');
            return gradient;
          },
        }],
      },
      options: {
        animation: false, responsive: true, maintainAspectRatio: false, normalized: true,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            displayColors: false,
            callbacks: {
              label: item => `Saldo ${formatAmount(points[item.dataIndex].value, currency)}`,
              afterLabel: item => {
                const point = points[item.dataIndex];
                const labels = point.phases.map(completion => phaseLabel(completion.phase));
                if (point.withdrawal) labels.push(`Retirada ${formatAmount(point.withdrawal, currency)}`);
                return labels;
              },
            },
          },
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: css('--muted'), maxTicksLimit: 8 }, border: { display: false } },
          y: {
            grid: { color: css('--line') }, border: { display: false },
            ticks: { color: css('--muted'), maxTicksLimit: 6, callback: value => Number(value).toLocaleString('es-ES', { notation: 'compact', maximumFractionDigits: 2 }) },
          },
        },
      },
    });
    return () => chart.destroy();
  }, [points, currency, theme]);
  return <div className="balance-canvas"><canvas ref={ref} role="img" aria-label="Evolución del saldo diario, con marcas de retiradas y fases superadas" /></div>;
}

function Period({ name, range, daily, currency, value, onChange, options, month, onMonth, byMonth = false }: {
  name: string; range: string[]; daily: ReturnType<typeof dailyTotals>; currency: string; value: string;
  onChange: (value: string) => void; options: [string, string][];
  month?: string; onMonth?: (value: string) => void;
  byMonth?: boolean;
}) {
  const buckets = new Map<string, bigint>();
  let net = 0n;
  for (let date = range[0]; date <= range[1]; date = addDays(date, 1)) {
    const pnl = daily.get(date)?.pnl ?? 0n;
    const key = byMonth ? monthStart(date) : date;
    buckets.set(key, (buckets.get(key) ?? 0n) + pnl);
    net += pnl;
  }
  const max = Math.max(1, ...Array.from(buckets.values(), pnl => Math.abs(Number(pnl))));
  return <section className="stat-panel period-panel">
    <header><h3>{name}</h3><select aria-label={name} value={value} onChange={event => onChange(event.target.value)}>
      {options.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </select></header>
    <strong className={`period-value ${net < 0n ? 'negative' : net > 0n ? 'positive' : ''}`}>{formatAmount(net, currency, true)}</strong>
    <div className="period-dates"><p className="muted">{displayShort(range[0])} – {displayShort(range[1])}</p>
      {month && value === 'calendar' && <input aria-label="Mes del calendario" type="month" value={month.slice(0, 7)}
        min="1900-01" onChange={event => {
          if (/^\d{4}-\d{2}$/.test(event.target.value)) onMonth?.(event.target.value + '-01');
        }} />}
      </div>
    <div className="period-bars" role="img" aria-label={`Resultado ${byMonth ? 'por mes' : 'por día'} de ${displayShort(range[0])} a ${displayShort(range[1])}`}>
      {[...buckets].map(([date, pnl]) => <div className="period-bar" key={date}
        title={`${byMonth ? displayDate(date, { month: 'long', year: 'numeric' }) : displayShort(date)} · ${formatAmount(pnl, currency, true)}`}>
        <span className={pnl < 0n ? 'bar negative-bar' : pnl ? 'bar positive-bar' : 'bar zero-bar'} style={{ height: pnl ? `${Math.max(7, Math.abs(Number(pnl)) / max * 50)}%` : '2px' }} />
      </div>)}
    </div>
  </section>;
}

export function ResultPeriods({ daily, account, settings, month, setMonth, onSettings }: {
  daily: ReturnType<typeof dailyTotals>; account: Account; settings: Settings; month: string;
  setMonth: (month: string) => void; onSettings: (settings: Settings) => void;
}) {
  const { weekly, monthly, long } = periodRanges(settings, month);
  return <>
    <Period name="Resultado semanal" range={weekly} daily={daily} currency={account.currency}
      value={settings.weekPeriod} onChange={value => onSettings({ ...settings, weekPeriod: value as Settings['weekPeriod'] })}
      options={ [['seven', 'Últimos 7 días'], ['last-week', 'Semana anterior completa']] } />
    <Period name="Resultado mensual" range={monthly} daily={daily} currency={account.currency}
      month={month} onMonth={setMonth}
      value={settings.monthPeriod} onChange={value => onSettings({ ...settings, monthPeriod: value as Settings['monthPeriod'] })}
      options={ [['thirty', 'Últimos 30 días'], ['calendar', 'Mes del calendario']] } />
    <Period name={longTitles[settings.multiMonthPeriod]} range={long} daily={daily} currency={account.currency} byMonth
      value={settings.multiMonthPeriod} onChange={value => onSettings({ ...settings, multiMonthPeriod: value as Settings['multiMonthPeriod'] })}
      options={ [['quarter', 'Últimos 3 meses'], ['semester', 'Últimos 6 meses'], ['year', 'Último año']] } />
  </>;
}

export function Statistics({ account, journal, settings, month, setMonth, theme, onSettings }: {
  account: Account; journal: Journal; settings: Settings; month: string; theme: string;
  setMonth: (month: string) => void; onSettings: (settings: Settings) => void;
}) {
  const initial = units(account.initial);
  const today = dateKey();
  const daily = useMemo(() => dailyTotals(journal), [journal]);
  const activity = useMemo(() => balanceHistory(initial, daily), [daily, initial]);
  const balance = activity.at(-1)?.value ?? initial;
  const points = useMemo(() => {
    const first = activity[0]?.date ?? today;
    const series = [{ date: addDays(first, -1), value: initial, withdrawal: 0n, phases: [] }, ...activity];
    if (series.at(-1)!.date < today) series.push({ date: today, value: balance, withdrawal: 0n, phases: [] });
    return series;
  }, [activity, initial, today, balance]);
  const withdrawn = journal.withdrawals.reduce((sum, item) => sum + units(item.amount), 0n);
  const phase = latestPhaseCompletion(journal);
  const pnl = journal.trades.reduce((sum, trade) => trade.date > (phase?.date ?? '') ? sum + units(trade.amount) : sum, 0n);
  return <>
    <div className="page-heading">
      <div><h1>Estadísticas</h1><p>Evolución de la cuenta · {account.name}</p></div>
    </div>
    <div className="metrics">
      <div className="metric"><Wallet size={18} /><span>Saldo actual</span><strong>{formatAmount(balance, account.currency)}</strong></div>
      <div className="metric"><ChartNoAxesCombined size={18} /><span>{phase ? 'Resultado desde la última fase' : 'Resultado acumulado'}</span><strong className={pnl < 0n ? 'negative' : pnl ? 'positive' : ''}>{formatAmount(pnl, account.currency, true)}</strong></div>
      <div className="metric"><ArrowDownLeft size={18} /><span>Retiradas</span><strong>{formatAmount(withdrawn, account.currency)}</strong></div>
    </div>
    <section className="stat-panel balance-panel">
      <header><div><h2>Evolución del saldo</h2><p className="muted">Capital inicial · {formatAmount(initial, account.currency)}</p></div>
        {(withdrawn > 0n || phase) && <div className="chart-legends">
          {withdrawn > 0n && <span className="chart-legend"><i className="legend-dot withdrawal" /> Retirada</span>}
          {phase && <span className="chart-legend"><i className="legend-dot phase" /> Fase superada</span>}
        </div>}</header>
      <Balance points={points} currency={account.currency} theme={theme} />
      {!activity.length && <p className="empty-chart"><CalendarDays size={17} /> Registra una operación para empezar a ver cambios en el saldo.</p>}
    </section>
    <div className="periods">
      <ResultPeriods daily={daily} account={account} settings={settings} month={month} setMonth={setMonth} onSettings={onSettings} />
    </div>
    <AnalyticsDashboard account={account} journal={journal} theme={theme} showOrderTypes={!settings.hidden.includes('orderType')} />
  </>;
}
