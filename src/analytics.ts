import { dailyTotals, units, type Account, type Journal, type PhaseCompletion } from './model.ts';

const divide = (amount: bigint, count: number) => {
  if (!count) return null;
  const divisor = BigInt(count);
  return (amount + (amount < 0n ? -divisor / 2n : divisor / 2n)) / divisor;
};

export function toPercent(amount: bigint, base: bigint) {
  return base > 0n ? (Number(amount) * 100) / Number(base) : null;
}

export function accountBalance(account: Account, journal: Journal) {
  const initial = units(account.initial);
  return balanceHistory(initial, dailyTotals(journal)).at(-1)?.value ?? initial;
}

export function balanceHistory(initial: bigint, daily: ReturnType<typeof dailyTotals>) {
  let value = initial;
  return [...daily].sort(([a], [b]) => a.localeCompare(b)).map(([date, day]) => {
    value = day.phases.length ? initial : value + day.pnl - day.withdrawn;
    return { date, value, withdrawal: day.withdrawn, phases: day.phases };
  });
}

export function latestPhaseCompletion(journal: Journal) {
  return journal.phaseCompletions.reduce<PhaseCompletion | undefined>((latest, item) =>
    !latest || item.date > latest.date || (item.date === latest.date && item.phase > latest.phase) ? item : latest, undefined);
}

export function journalAnalytics(journal: Journal) {
  const trades = journal.trades.map((trade, index) => ({ trade, index, pnl: units(trade.amount) }));
  trades.sort((a, b) => a.trade.date.localeCompare(b.trade.date)
    || (a.trade.time || '24:00').localeCompare(b.trade.time || '24:00') || b.index - a.index);
  let grossProfit = 0n;
  let grossLoss = 0n;
  let wins = 0;
  let losses = 0;
  let best: bigint | null = null;
  let worst: bigint | null = null;
  let running = 0n;
  let peak = 0n;
  let maxDrawdown = 0n;
  let currentDate = '';
  let dayRunning = 0n;
  let dayPeak = 0n;
  const dailyRisk = new Map<string, bigint>();
  const symbolCounts = new Map<string, number>();
  const sessions = new Map<string, number>();
  const orders = new Map<string, number>();
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0, pnl: 0n }));
  const count = (group: Map<string, number>, key: string) => { if (key) group.set(key, (group.get(key) ?? 0) + 1); };
  for (const { trade, pnl } of trades) {
    if (pnl > 0n) { wins++; grossProfit += pnl; }
    if (pnl < 0n) { losses++; grossLoss -= pnl; }
    if (best === null || pnl > best) best = pnl;
    if (worst === null || pnl < worst) worst = pnl;
    running += pnl;
    if (running > peak) peak = running;
    if (peak - running > maxDrawdown) maxDrawdown = peak - running;
    if (trade.date !== currentDate) {
      currentDate = trade.date;
      dayRunning = dayPeak = 0n;
      dailyRisk.set(currentDate, 0n);
    }
    dayRunning += pnl;
    if (dayRunning > dayPeak) dayPeak = dayRunning;
    if (dayPeak - dayRunning > dailyRisk.get(currentDate)!) dailyRisk.set(currentDate, dayPeak - dayRunning);
    count(symbolCounts, trade.symbol.toUpperCase());
    count(sessions, trade.session);
    count(orders, trade.orderType);
    const time = trade.entryTime || trade.time;
    if (time) {
      const slot = hours[Number(time.slice(0, 2))];
      if (slot) { slot.count++; slot.pnl += pnl; }
    }
  }
  const tradeCount = trades.length;
  const activeHours = hours.filter(hour => hour.count > 0);
  const topHour = activeHours.reduce<typeof hours[number] | null>((top, hour) => !top || hour.pnl > top.pnl ? hour : top, null);
  const bottomHour = activeHours.reduce<typeof hours[number] | null>((bottom, hour) => !bottom || hour.pnl < bottom.pnl ? hour : bottom, null);
  const busiest = activeHours.reduce<typeof hours[number] | null>((top, hour) => !top || hour.count > top.count ? hour : top, null);
  const instrument = [...symbolCounts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  const dailyMax = [...dailyRisk.values()].reduce((max, amount) => amount > max ? amount : max, 0n);
  const withdrawalDate = journal.withdrawals.reduce((latest, item) => item.date > latest ? item.date : latest, '');
  const phase = latestPhaseCompletion(journal);
  const consistencyStart = phase && phase.date >= withdrawalDate ? phase.date : withdrawalDate;
  let periodNet = 0n;
  let bestDay = 0n;
  for (const [date, day] of dailyTotals(journal)) {
    if (date <= consistencyStart) continue;
    periodNet += day.pnl;
    if (day.pnl > bestDay) bestDay = day.pnl;
  }
  return {
    tradeCount, tradingDays: dailyRisk.size, dailyMax, dailyRisk, maxDrawdown,
    maxTradeLoss: worst !== null && worst < 0n ? -worst : 0n, best, worst,
    averageWin: divide(grossProfit, wins), averageLoss: divide(-grossLoss, losses),
    winRate: tradeCount ? (wins * 100) / tradeCount : null,
    profitFactor: grossLoss ? Number(grossProfit) / Number(grossLoss) : grossProfit ? Infinity : null,
    winLossRatio: wins && losses ? (Number(grossProfit) * losses) / (Number(grossLoss) * wins) : null,
    expectancy: divide(running, tradeCount),
    consistency: toPercent(bestDay, periodNet), bestDay, periodNet, withdrawalDate, phase,
    sessions, orders, instrument, hours, topHour, bottomHour, busiest,
  };
}
