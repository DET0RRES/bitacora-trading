export type Outcome = 'TP' | 'SL' | 'BE';
export type Direction = 'Compra' | 'Venta';
export const orderTypes = ['Mercado', 'Límite', 'Stop'] as const;
export type OrderType = typeof orderTypes[number];
export type Catalog = 'symbol' | 'confidence' | 'session';
export type OptionalField = Catalog | 'date' | 'time' | 'orderType' | 'prices' | 'checks' | 'notes' | 'images' | 'audio';

export const optionalFields: Record<OptionalField, string> = {
  date: 'Selector de fecha', time: 'Hora de cierre', orderType: 'Tipo de orden', symbol: 'Símbolo',
  confidence: 'Nivel de confianza', session: 'Sesión',
  prices: 'Precios, dirección y R:R', checks: 'Preguntas de ejecución',
  notes: 'Comentarios de la operación', images: 'Imágenes', audio: 'Grabaciones',
};

export const multiMonthPeriods = { quarter: 3, semester: 6, year: 12 } as const;

export interface Settings {
  theme: 'system' | 'dark' | 'light';
  microphoneDevice: string;
  weekends: boolean;
  weekPeriod: 'seven' | 'last-week';
  monthPeriod: 'thirty' | 'calendar';
  multiMonthPeriod: keyof typeof multiMonthPeriods;
  hidden: OptionalField[];
  catalogs: Record<Catalog, string[]>;
}

export const defaultSettings: Settings = {
  theme: 'system', microphoneDevice: '', weekends: false, weekPeriod: 'seven', monthPeriod: 'calendar', multiMonthPeriod: 'quarter', hidden: [],
  catalogs: {
    symbol: ['XAUUSD', 'NQ'],
    confidence: ['Alto', 'Medio', 'Bajo'],
    session: ['Asia', 'Londres', 'Nueva York'],
  },
};

export interface Profile { id: string; name: string }
export interface AccountFields { name: string; currency: string; initial: string; bePercent: string; consistencyPercent?: string }
export interface Account extends AccountFields { id: string }
export interface Attachment { id: string; name: string; mime: string; kind: 'image' | 'audio'; waveform?: number[] }
export type ExecutionAnswer = '' | 'Sí' | 'No' | 'No aplica';
export interface Execution { answer: ExecutionAnswer; explanation: string }
export interface TradeFields {
  date: string;
  time: string;
  entryDate: string;
  entryTime: string;
  orderType: OrderType | '';
  amount: string;
  symbol: string;
  confidence: string;
  session: string;
  direction: Direction | '';
  entry: string;
  exit: string;
  target: string;
  stop: string;
  rr: string;
  tpCorrect: Execution;
  slCorrect: Execution;
  entryCorrect: Execution;
  notes: string;
}
export interface Trade extends TradeFields { id: string; attachments: Attachment[] }
export interface Day { date: string; note: string; override: Outcome | ''; attachments?: Attachment[] }
export interface Withdrawal { id: string; date: string; amount: string; note: string }
export const phases = [1, 2, 3] as const;
export type Phase = typeof phases[number];
export interface PhaseCompletion { id: string; date: string; phase: Phase }
export interface Journal { trades: Trade[]; days: Day[]; withdrawals: Withdrawal[]; phaseCompletions: PhaseCompletion[] }
export interface ProfileState { profile: Profile; settings: Settings; accounts: Account[]; currentAccountId: string | null }

export const imageTypes: Readonly<Record<string, string>> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  avif: 'image/avif', gif: 'image/gif', bmp: 'image/bmp', tif: 'image/tiff',
  tiff: 'image/tiff', ico: 'image/x-icon',
};

export const emptyJournal: Journal = { trades: [], days: [], withdrawals: [], phaseCompletions: [] };

export const phaseLabel = (phase: Phase) => `Fase ${phase} superada`;

export function newTrade(date: string): TradeFields {
  return {
    date, time: '', entryDate: '', entryTime: '', orderType: '', amount: '', symbol: '', confidence: '', session: '',
    direction: '', entry: '', exit: '', target: '', stop: '', rr: '', notes: '',
    tpCorrect: { answer: '', explanation: '' },
    slCorrect: { answer: '', explanation: '' },
    entryCorrect: { answer: '', explanation: '' },
  };
}

const decimalScale = 10n ** 8n;

export function decimal(value: string): string | null {
  const input = value.trim().replace('−', '-').replace(',', '.');
  const match = /^([+-]?)(?:(\d{1,18})(?:\.(\d{0,8}))?|\.(\d{1,8}))$/.exec(input);
  if (!match) return null;
  const integer = (match[2] ?? '0').replace(/^0+(?=\d)/, '');
  const fraction = (match[3] ?? match[4] ?? '').replace(/0+$/, '');
  const negative = match[1] === '-' && (integer !== '0' || fraction);
  return (negative ? '-' : '') + integer + (fraction ? '.' + fraction : '');
}

export function units(value: string): bigint {
  const [integer, fraction = ''] = value.replace(/^-/, '').split('.');
  const result = BigInt(integer || '0') * decimalScale + BigInt(fraction.padEnd(8, '0'));
  return value.startsWith('-') ? -result : result;
}

export function formatAmount(value: bigint, currency: string, signed = false): string {
  const absolute = value < 0n ? -value : value;
  const integer = (absolute / decimalScale).toLocaleString('es-ES', { useGrouping: true });
  const minor = (absolute % decimalScale).toString().padStart(8, '0').replace(/0+$/, '');
  let currencyDigits = 2;
  try {
    currencyDigits = new Intl.NumberFormat('es-ES', { style: 'currency', currency }).resolvedOptions().minimumFractionDigits ?? 2;
  } catch { /* The account can use a custom currency symbol. */ }
  const fraction = minor.padEnd(currencyDigits, '0');
  const sign = value < 0n ? '−' : signed && value > 0n ? '+' : '';
  return sign + integer + (fraction ? ',' + fraction : '') + ' ' + currency;
}

export function classify(net: bigint, account: Pick<Account, 'initial' | 'bePercent'>): Outcome {
  const absolute = net < 0n ? -net : net;
  if (absolute * decimalScale * 100n <= units(account.initial) * units(account.bePercent)) return 'BE';
  return net > 0n ? 'TP' : 'SL';
}

export function calculatePlan(fields: Pick<TradeFields, 'entry' | 'target' | 'stop' | 'direction'>) {
  const entry = decimal(fields.entry);
  const target = decimal(fields.target);
  const stop = decimal(fields.stop);
  if (entry === null || target === null) return { direction: fields.direction, rr: '' };
  const movement = units(target) - units(entry);
  const direction = fields.direction || (movement > 0n ? 'Compra' : movement < 0n ? 'Venta' : '');
  if (stop === null || !direction) return { direction, rr: '' };
  const risk = direction === 'Compra' ? units(entry) - units(stop) : units(stop) - units(entry);
  const reward = direction === 'Compra' ? movement : -movement;
  if (risk <= 0n || reward <= 0n) return { direction, rr: '' };
  const hundredths = (reward * 100n + risk / 2n) / risk;
  return { direction, rr: `1:${hundredths / 100n}${hundredths % 100n ? ',' + (hundredths % 100n).toString().padStart(2, '0').replace(/0$/, '') : ''}` };
}

export function compareRiskReward(ratio: string): -1 | 0 | 1 | null {
  const [left, right, extra] = ratio.split(':');
  const risk = decimal(left);
  const reward = decimal(right ?? '');
  if (extra !== undefined || risk === null || reward === null || units(risk) <= 0n) return null;
  const difference = units(reward) - units(risk);
  return difference === 0n ? 0 : difference > 0n ? 1 : -1;
}

export function dateKey(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function fromKey(key: string) { return new Date(key + 'T12:00:00'); }
export function addDays(date: string, amount: number): string {
  const next = fromKey(date);
  next.setDate(next.getDate() + amount);
  return dateKey(next);
}
export function validDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && dateKey(fromKey(value)) === value && value >= '1900-01-01';
}
export function monthStart(date: string) { return date.slice(0, 7) + '-01'; }
export function moveMonth(date: string, offset: number) {
  const next = fromKey(monthStart(date));
  next.setMonth(next.getMonth() + offset);
  return dateKey(next);
}
export function monday(date: string) { return addDays(date, -((fromKey(date).getDay() + 6) % 7)); }
export function calendarDates(month: string, weekends: boolean) {
  const beginning = monthStart(month);
  const firstWeekday = fromKey(beginning).getDay();
  const first = !weekends && [0, 6].includes(firstWeekday) ? addDays(monday(beginning), 7) : monday(beginning);
  const last = addDays(moveMonth(month, 1), -1);
  const end = addDays(monday(last), 6);
  const dates = [];
  for (let date = first; date <= end; date = addDays(date, 1)) {
    if (weekends || ![0, 6].includes(fromKey(date).getDay())) dates.push(date);
  }
  return dates;
}
export function displayDate(date: string, options: Intl.DateTimeFormatOptions) {
  return fromKey(date).toLocaleDateString('es-ES', options);
}

export function dailyTotals(journal: Journal) {
  type DailyTotal = { pnl: bigint; count: number; withdrawn: bigint; phases: PhaseCompletion[] };
  const totals = new Map<string, DailyTotal>();
  const getDay = (date: string) => {
    const existing = totals.get(date);
    if (existing) return existing;
    const daily: DailyTotal = { pnl: 0n, count: 0, withdrawn: 0n, phases: [] };
    totals.set(date, daily);
    return daily;
  };
  for (const trade of journal.trades) {
    const day = getDay(trade.date);
    day.pnl += units(trade.amount);
    day.count++;
  }
  for (const withdrawal of journal.withdrawals) getDay(withdrawal.date).withdrawn += units(withdrawal.amount);
  for (const completion of journal.phaseCompletions) getDay(completion.date).phases.push(completion);
  return totals;
}

export function periodRanges(settings: Settings, month: string, today = dateKey()) {
  const thisMonday = monday(today);
  const weekly = settings.weekPeriod === 'seven'
    ? [addDays(today, -6), today] : [addDays(thisMonday, -7), addDays(thisMonday, -1)];
  const monthly = settings.monthPeriod === 'thirty'
    ? [addDays(today, -29), today] : [monthStart(month), addDays(moveMonth(month, 1), -1)];
  const months = multiMonthPeriods[settings.multiMonthPeriod];
  const startMonth = moveMonth(today, -months);
  const lastDay = Number(addDays(moveMonth(startMonth, 1), -1).slice(-2));
  const boundary = Math.min(Number(today.slice(-2)), lastDay);
  const long = [addDays(startMonth, boundary), today];
  return { weekly, monthly, long };
}
