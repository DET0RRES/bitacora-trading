import { useEffect, useMemo, useRef } from 'react';
import Chart, { type ChartConfiguration } from 'chart.js/auto';
import { Activity, CircleGauge, Crosshair, Timer } from 'lucide-react';
import { journalAnalytics } from '../analytics.ts';
import { displayDate, formatAmount, orderTypes, type Account, type Journal } from '../model.ts';

const numbers = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });
const countText = (value: number | null) => value === null ? '—' : value === Infinity ? '∞' : numbers.format(value);
const hoursLabel = (hour: number) => String(hour).padStart(2, '0') + ':00';
const clamp = (n: number) => Math.min(100, Math.max(0, n));
const shortDate = (date: string) => displayDate(date, { day: 'numeric', month: 'short' });

function Plot({ label, theme, build, variant = '' }: {
  label: string; theme: string; build: (color: (name: string) => string) => ChartConfiguration; variant?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const palette = getComputedStyle(document.documentElement);
    const chart = new Chart(ref.current, build(name => palette.getPropertyValue('--' + name).trim()));
    return () => chart.destroy();
  }, [build, theme]);
  return <div className={`analytics-plot ${variant}`}><canvas ref={ref} role="img" aria-label={label} /></div>;
}

function NumberGrid({ items, className = '' }: {
  items: { label: string; value: string; hint?: string; tone?: string }[]; className?: string;
}) {
  return <dl className={`analytics-metrics ${className}`}>{items.map(item => <div key={item.label} className="analytics-metric">
    <dt>{item.label}</dt><dd className={item.tone} data-long={item.value.length > 16 || undefined}>{item.value}</dd>{item.hint && <small>{item.hint}</small>}
  </div>)}</dl>;
}

function Radar({ title, theme, axes, max }: {
  title: string; theme: string; axes: { label: string; raw: string; score: number }[]; max: number;
}) {
  return <section className="stat-panel analytics-panel">
    <header><h3>{title}</h3></header>
    <Plot label={title} theme={theme} variant="radar-plot" build={color => ({
      type: 'radar', data: {
        labels: axes.map(axis => axis.label),
        datasets: [{ data: axes.map(axis => axis.score), backgroundColor: color('chart-fill'), borderColor: color('accent'),
          pointBackgroundColor: color('accent'), pointRadius: 4, borderWidth: 2 }],
      }, options: {
        animation: false, responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: item => axes[item.dataIndex].raw } } },
        scales: { r: { min: 0, suggestedMax: max, ticks: { display: false }, angleLines: { color: color('line') },
          grid: { color: color('line') }, pointLabels: { color: color('muted'), font: { size: 11 }, padding: 6 } } },
      },
    })} />
    <ul className="chart-values">{axes.map(axis => <li key={axis.label}><span>{axis.label}</span><strong>{axis.raw}</strong></li>)}</ul>
  </section>;
}

export function AnalyticsDashboard({ account, journal, theme, showOrderTypes }: { account: Account; journal: Journal; theme: string; showOrderTypes: boolean }) {
  const data = useMemo(() => journalAnalytics(journal), [journal]);
  const money = (value: bigint | null, signed = false) => value === null ? '—' : formatAmount(value, account.currency, signed);
  const pct = (value: number | null) => value === null ? '—' : countText(value) + ' %';
  const threshold = account.consistencyPercent ? Number(account.consistencyPercent) : null;
  const withinRule = threshold !== null && data.consistency !== null && data.consistency <= threshold;
  const period = data.phase && data.phase.date >= data.withdrawalDate
    ? `Desde el día siguiente a la fase superada del ${shortDate(data.phase.date)}`
    : data.withdrawalDate ? `Desde el día siguiente a la retirada del ${shortDate(data.withdrawalDate)}` : 'Desde el inicio de la cuenta';
  const axes = [
    { label: 'Tasa de éxito', raw: pct(data.winRate), score: data.winRate ?? 0 },
    { label: 'Factor de beneficio', raw: countText(data.profitFactor), score: clamp((data.profitFactor ?? 0) / 3 * 100) },
    { label: 'Media ganancia/pérdida', raw: countText(data.winLossRatio), score: clamp((data.winLossRatio ?? 0) / 3 * 100) },
    { label: 'Consistencia', raw: pct(data.consistency), score: data.consistency === null ? 0 : clamp(100 - data.consistency) },
    { label: 'Esperanza', raw: money(data.expectancy, true), score: data.expectancy === null ? 0 :
      clamp(50 + Number(data.expectancy) / Math.max(1, Math.abs(Number(data.averageLoss ?? data.averageWin ?? 0n))) * 50) },
  ];
  const sessionNames = Array.from(new Set(['Asia', 'Londres', 'Nueva York', ...data.sessions.keys()]));
  const sessionAxes = sessionNames.map(label => ({ label, raw: String(data.sessions.get(label) ?? 0), score: data.sessions.get(label) ?? 0 }));
  const orderCounts = orderTypes.map(type => data.orders.get(type) ?? 0);
  const untyped = data.tradeCount - orderCounts.reduce((sum, count) => sum + count, 0);
  const dates = [...data.dailyRisk];
  const displayHour = (slot: typeof data.topHour) => slot ? hoursLabel(slot.hour) : '—';
  return <div className="analytics-dashboard">
    <section className="stat-panel analytics-panel">
      <header><h2><CircleGauge size={20} /> Riesgo y consistencia</h2></header>
      <NumberGrid items={[
        { label: 'Drawdown diario máximo', value: money(data.tradeCount ? -data.dailyMax : null), hint: 'Caída realizada dentro de un día' },
        { label: 'Máxima pérdida general', value: money(data.tradeCount ? -data.maxDrawdown : null), hint: 'Mayor caída desde un máximo acumulado' },
        { label: 'Pérdida máxima por operación', value: money(data.tradeCount ? -data.maxTradeLoss : null) },
        { label: 'Nivel de consistencia', value: pct(data.consistency), tone: threshold !== null && data.consistency !== null ? withinRule ? 'positive' : 'negative' : '',
          hint: threshold === null ? 'Regla desactivada' : `${withinRule ? 'Dentro del límite · ' : data.consistency === null ? '' : 'Sobre el límite · '}${pct(threshold)} máximo` },
      ]} />
      <div className="analytics-caption"><strong>Drawdown por día</strong><span>Resultados realizados · {period.toLowerCase()} para consistencia</span></div>
      {dates.length ? <Plot label="Drawdown realizado por día" theme={theme} variant="risk-plot" build={color => ({
        type: 'bar',
        data: { labels: dates.map(([date]) => shortDate(date)), datasets: [{ data: dates.map(([, risk]) => -Number(risk) / 1e8), backgroundColor: color('negative'), borderRadius: 4 }] },
        options: { animation: false, responsive: true, maintainAspectRatio: false,
          plugins: { legend: { display: false }, tooltip: { callbacks: { label: item => money(-dates[item.dataIndex][1]) } } },
          scales: { x: { grid: { display: false }, ticks: { color: color('muted'), maxTicksLimit: 10 } },
            y: { max: 0, suggestedMin: -1, grid: { color: color('line') }, ticks: { color: color('muted') } } } },
      })} /> : <p className="muted">Las operaciones con resultado aparecerán aquí.</p>}
    </section>
    <section className="stat-panel analytics-panel">
      <header><h2><Crosshair size={20} /> Rendimiento de operaciones</h2></header>
      <NumberGrid className="performance-metrics" items={[
        { label: 'Tasa de éxito', value: pct(data.winRate), hint: 'Operaciones positivas / total' },
        { label: 'Factor de beneficio', value: countText(data.profitFactor) },
        { label: 'Esperanza por operación', value: money(data.expectancy, true) },
        { label: 'Ganancia promedio', value: money(data.averageWin, true), tone: 'positive' },
        { label: 'Pérdida promedio', value: money(data.averageLoss), tone: 'negative' },
        { label: 'Mejor operación', value: money(data.best, true) },
        { label: 'Peor operación', value: money(data.worst, true) },
        { label: 'Total de operaciones', value: String(data.tradeCount) },
        { label: 'Días operados', value: String(data.tradingDays) },
        { label: 'Instrumento más operado', value: data.instrument?.[0] ?? '—', hint: data.instrument ? `${data.instrument[1]} operaciones` : undefined },
      ]} />
    </section>
    <div className={`analytics-chart-grid${showOrderTypes ? '' : ' without-orders'}`}>
      <Radar title="Perfil de rendimiento" theme={theme} axes={axes} max={100} />
      <Radar title="Operaciones por sesión" theme={theme} axes={sessionAxes} max={Math.max(1, ...sessionAxes.map(axis => axis.score))} />
      {showOrderTypes && <section className="stat-panel analytics-panel">
        <header><h3>Tipos de órdenes</h3></header>
        {data.orders.size ? <Plot label="Distribución de órdenes de mercado, límite y stop" theme={theme} variant="orders-plot" build={color => ({
          type: 'doughnut', data: { labels: [...orderTypes], datasets: [{ data: orderCounts, backgroundColor: [color('accent'), color('blue'), color('gold')], borderWidth: 0, hoverOffset: 6 }] },
          options: { animation: false, responsive: true, maintainAspectRatio: false, cutout: '66%', plugins: { legend: { display: false } } },
        })} /> : <p className="muted chart-empty">Registra algún tipo de orden para ver su distribución.</p>}
        <ul className="chart-values">{orderTypes.map((type, index) => <li key={type}><span>{type}</span><strong>{orderCounts[index]}</strong></li>)}</ul>
        {untyped > 0 && <small className="muted">{untyped} sin tipo registrado</small>}
      </section>}
    </div>
    <section className="stat-panel analytics-panel">
      <header><h2><Timer size={20} /> Actividad intradía</h2></header>
      <NumberGrid items={[
        { label: 'Mejor hora', value: displayHour(data.topHour), hint: data.topHour ? money(data.topHour.pnl, true) : undefined },
        { label: 'Peor hora', value: displayHour(data.bottomHour), hint: data.bottomHour ? money(data.bottomHour.pnl, true) : undefined },
        { label: 'Hora más activa', value: displayHour(data.busiest), hint: data.busiest ? `${data.busiest.count} operaciones` : undefined },
      ]} />
      {data.busiest ? <Plot label="Resultado neto por hora del día" theme={theme} variant="risk-plot" build={color => ({
        type: 'bar', data: { labels: data.hours.map(slot => hoursLabel(slot.hour)), datasets: [{
          data: data.hours.map(slot => Number(slot.pnl) / 1e8), borderRadius: 4,
          backgroundColor: data.hours.map(slot => color(slot.pnl < 0n ? 'negative' : slot.pnl > 0n ? 'positive' : 'line')),
        }] },
        options: { animation: false, responsive: true, maintainAspectRatio: false,
          plugins: { legend: { display: false }, tooltip: { callbacks: {
            label: item => money(data.hours[item.dataIndex].pnl, true),
            afterLabel: item => `${data.hours[item.dataIndex].count} operaciones`,
          } } }, scales: { x: { grid: { display: false }, ticks: { color: color('muted'), maxTicksLimit: 12 } },
            y: { grid: { color: color('line') }, ticks: { color: color('muted') } } } },
      })} /> : <p className="muted"><Activity size={15} /> Añade la hora a las operaciones para ver esta gráfica.</p>}
      <small className="muted">Agrupado por hora de entrada. Se usa la hora de cierre cuando falta la de entrada.</small>
    </section>
  </div>;
}
