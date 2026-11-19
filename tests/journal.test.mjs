import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import {
  calculatePlan, calendarDates, classify, compareRiskReward, decimal, defaultSettings,
  dailyTotals, newTrade, periodRanges, units,
} from '../src/model.ts';
import { JournalStore } from '../src/storage.ts';
import { accountBalance, balanceHistory, journalAnalytics } from '../src/analytics.ts';

test('the BE margin uses the original capital and exact decimal units', () => {
  const account = { initial: '100000', bePercent: '0.05' };
  assert.equal(classify(units('50'), account), 'BE');
  assert.equal(classify(units('-50'), account), 'BE');
  assert.equal(classify(units('50.00000001'), account), 'TP');
  assert.equal(classify(units('-50.01'), account), 'SL');
  assert.equal(decimal('-0,00'), '0');
  assert.equal(units('0.1') + units('0.2'), units('0.3'));
  assert.deepEqual(calculatePlan({ entry: '100,50', target: '95,50', stop: '102,50', direction: '' }), { direction: 'Venta', rr: '1:2,5' });
  assert.deepEqual(calculatePlan({ entry: '100', target: '99', stop: '98', direction: 'Venta' }), { direction: 'Venta', rr: '' });
  assert.equal(compareRiskReward('1:1'), 0);
  assert.equal(compareRiskReward('1:2,5'), 1);
  assert.equal(compareRiskReward('1:0,5'), -1);
  assert.equal(compareRiskReward('1:-0,5'), -1);
  assert.equal(compareRiskReward('0:1'), null);
  assert.equal(compareRiskReward('1:1:1'), null);
});

test('calendar weeks start on Monday and configured periods use calendar days', () => {
  assert.equal(calendarDates('2026-11-19', false).length, 25);
  assert.equal(calendarDates('2026-11-19', true)[0], '2026-10-26');
  assert.ok(!calendarDates('2026-11-19', false).includes('2026-11-21'));
  assert.deepEqual(periodRanges({ ...defaultSettings, weekPeriod: 'last-week' }, '2026-08-20', '2026-11-19'),
    { weekly: ['2026-11-09', '2026-11-15'], monthly: ['2026-08-01', '2026-08-31'], long: ['2026-08-20', '2026-11-19'] });
  assert.deepEqual(periodRanges(defaultSettings, '2026-11-19', '2026-11-19').weekly, ['2026-11-13', '2026-11-19']);
  assert.deepEqual(periodRanges({ ...defaultSettings, multiMonthPeriod: 'semester' }, '2026-11-19', '2026-11-19').long, ['2026-05-20', '2026-11-19']);
  assert.deepEqual(periodRanges({ ...defaultSettings, multiMonthPeriod: 'year' }, '2024-02-29', '2024-02-29').long, ['2023-03-01', '2024-02-29']);
  assert.deepEqual(periodRanges(defaultSettings, '2026-05-31', '2026-05-31').long, ['2026-03-01', '2026-05-31']);
});

test('analytics distinguishes daily and overall drawdown, withdrawals and trading metrics', () => {
  const makeTrade = (id, date, time, amount, patch = {}) => ({
    ...newTrade(date), id, time, amount, attachments: [], ...patch,
  });
  const journal = {
    trades: [
      makeTrade('a', '2026-11-16', '09:35', '100', { entryTime: '08:55', symbol: 'XAUUSD', session: 'Londres', orderType: 'Mercado' }),
      makeTrade('b', '2026-11-16', '10:15', '-70', { symbol: 'NQ', session: 'Londres', orderType: 'Stop' }),
      makeTrade('c', '2026-11-17', '09:00', '-60', { entryTime: '08:15', symbol: 'xauusd', session: 'Asia', orderType: 'Límite' }),
      makeTrade('d', '2026-11-18', '13:00', '200', { symbol: 'XAUUSD', session: 'Nueva York', orderType: 'Mercado' }),
    ],
    days: [],
    withdrawals: [{ id: 'w', date: '2026-11-16', amount: '500', note: '' }],
    phaseCompletions: [],
  };
  const data = journalAnalytics(journal);
  assert.equal(data.tradeCount, 4);
  assert.equal(data.tradingDays, 3);
  assert.equal(data.dailyMax, units('70'));
  assert.equal(data.maxDrawdown, units('130'));
  assert.equal(data.maxTradeLoss, units('70'));
  assert.equal(data.winRate, 50);
  assert.equal(data.profitFactor, 300 / 130);
  assert.equal(data.expectancy, units('42.5'));
  assert.equal(data.averageWin, units('150'));
  assert.equal(data.averageLoss, units('-65'));
  assert.equal(data.consistency, 100 * 200 / 140);
  assert.deepEqual(data.instrument, ['XAUUSD', 3]);
  assert.equal(data.orders.get('Mercado'), 2);
  assert.equal(data.sessions.get('Londres'), 2);
  assert.equal(data.topHour.hour, 13);
  assert.equal(data.bottomHour.hour, 10);
  assert.equal(data.busiest.hour, 8);
  assert.equal(accountBalance({ initial: '100000' }, journal), units('99670'));
});

test('accounts, labels, notes, attachments and withdrawals survive reopening and backup', () => {
  const directory = mkdtempSync(join(tmpdir(), 'bitacora-test-'));
  const path = join(directory, 'diario.sqlite');
  const copy = join(directory, 'portable.bitacora');
  const date = '2026-11-19';
  const accountFields = { name: 'Principal', currency: 'EUR', initial: '100000', bePercent: '0,05' };
  let store = new JournalStore(path);
  try {
    const { profile } = store.createProfile('Perfil A', '2468');
    const first = store.saveAccount(accountFields).currentAccountId;
    const second = store.saveAccount({ ...accountFields, name: 'Evaluación' }).currentAccountId;
    store.selectAccount(first);
    const bytes = new Uint8Array([4, 8, 15, 16, 23, 42]);
    const image = store.stageMedia(first, 'captura.png', 'image/png', 'image', bytes);
    const audio = store.stageMedia(first, 'audio', 'audio/webm;codecs=opus', 'audio', bytes);
    const abandoned = store.stageMedia(first, 'abandonada.png', 'image/png', 'image', bytes);
    const trade = store.saveTrade(first, { ...newTrade(date), entryDate: '2026-11-18', entryTime: '09:32', time: '11:47', orderType: 'Límite',
      amount: '120,40', symbol: 'DAX', confidence: 'Meh', notes: 'Nota de la operación' }, [image.id, audio.id]);
    store.saveTrade(first, { ...newTrade(date), amount: '-116' }, []);
    const dayAudio = store.stageMedia(first, 'audio del día', 'audio/webm;codecs=opus', 'audio', bytes, [6, 55, 80]);
    store.saveDay(first, { date, note: 'Nota del día', override: 'TP' }, [dayAudio.id]);
    store.saveWithdrawal(first, { date, amount: '500', note: 'Pago' });
    assert.deepEqual(dailyTotals(store.journal(first)).get(date), { pnl: units('4.4'), count: 2, withdrawn: units('500'), phases: [] });
    const nextDay = '2026-11-20';
    store.moveTrade(first, trade, nextDay);
    const moved = store.journal(first);
    assert.deepEqual(dailyTotals(moved).get(date), { pnl: units('-116'), count: 1, withdrawn: units('500'), phases: [] });
    assert.deepEqual(dailyTotals(moved).get(nextDay), { pnl: units('120.4'), count: 1, withdrawn: 0n, phases: [] });
    assert.equal(moved.days[0].note, 'Nota del día');
    assert.equal(moved.trades.find(item => item.id === trade).attachments.length, 2);
    assert.throws(() => store.moveTrade(second, trade, nextDay));
    assert.throws(() => store.moveTrade(first, trade, '2026-11-31'));
    assert.throws(() => store.saveTrade(first, { ...newTrade(date), amount: '50' }, [dayAudio.id]));
    store.saveAccount({ ...accountFields, consistencyPercent: '25' }, first);
    const legacy = new DatabaseSync(path);
    try {
      legacy.exec("UPDATE profiles SET settings=json_remove(settings, '$.microphoneDevice')");
      assert.equal(store.profileState().settings.microphoneDevice, '');
    } finally { legacy.close(); }
    store.saveSettings({ ...store.profileState().settings, microphoneDevice: 'input-demo', hidden: ['orderType'] });
    assert.ok(store.profileState().settings.catalogs.confidence.includes('Meh'));
    assert.equal(store.journal(second).trades.length, 0);
    assert.throws(() => store.saveTrade(first, { ...newTrade(date), amount: '999' }, [image.id]));
    assert.equal(store.journal(first).trades.length, 2);
    store.exportBackup(copy);
    assert.deepEqual(store.readMedia(first, abandoned.id).data, bytes);
    store.close();
    store = new JournalStore(path);
    assert.equal(store.profiles().last, profile.id);
    assert.throws(() => store.login(profile.id, 'bad'));
    assert.equal(store.login(profile.id, '2468').currentAccountId, first);
    assert.equal(store.profileState().settings.microphoneDevice, 'input-demo');
    assert.deepEqual(store.profileState().settings.hidden, ['orderType']);
    assert.deepEqual(store.readMedia(first, image.id).data, bytes);
    store.createProfile('Perfil B', '3333');
    assert.throws(() => store.journal(first), /no pertenece/);
    assert.throws(() => store.readMedia(first, image.id), /no pertenece/);
    assert.equal(store.restoreBackup(copy).profiles.length, 1);
    assert.equal(store.login(profile.id, '2468').currentAccountId, first);
    assert.throws(() => store.readMedia(first, abandoned.id), /no está disponible/);
    assert.equal(store.journal(first).days[0].note, 'Nota del día');
    assert.equal(store.journal(first).days[0].override, 'TP');
    assert.deepEqual(store.journal(first).days[0].attachments[0].waveform, [6, 55, 80]);
    assert.deepEqual(store.readMedia(first, dayAudio.id).data, bytes);
    assert.equal(store.profileState().accounts.find(account => account.id === first).consistencyPercent, '25');
    assert.equal(store.journal(first).withdrawals[0].amount, '500');
    const restored = store.journal(first).trades.find(item => item.id === trade);
    assert.equal(restored.date, nextDay);
    assert.equal(restored.notes, 'Nota de la operación');
    assert.equal(restored.entryDate, '2026-11-18');
    assert.equal(restored.entryTime, '09:32');
    assert.equal(restored.time, '11:47');
    assert.equal(restored.orderType, 'Límite');
    assert.deepEqual(restored.attachments.map(item => item.id), [image.id, audio.id]);
    store.deleteTrade(first, trade);
    assert.throws(() => store.readMedia(first, image.id), /no está disponible/);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('an older backup and its records remain readable after the upgrade', () => {
  const directory = mkdtempSync(join(tmpdir(), 'bitacora-v1-'));
  const oldPath = join(directory, 'old.bitacora');
  const currentPath = join(directory, 'current.sqlite');
  const fixture = new JournalStore(oldPath);
  const profile = fixture.createProfile('Anterior', '1234').profile;
  const account = fixture.saveAccount({ name: 'Histórica', currency: 'EUR', initial: '100', bePercent: '0,05' }).currentAccountId;
  fixture.saveTrade(account, { ...newTrade('2026-11-19'), amount: '8', time: '10:50' }, []);
  fixture.close();
  const legacy = new DatabaseSync(oldPath);
  try {
    legacy.exec(`DROP TABLE phase_completions;
      DROP INDEX attachment_days;
      ALTER TABLE accounts DROP COLUMN consistency_percent;
      ALTER TABLE attachments DROP COLUMN day_date;
      ALTER TABLE attachments DROP COLUMN waveform;
      UPDATE trades SET fields=json_remove(fields, '$.entryDate', '$.entryTime', '$.orderType');
      PRAGMA user_version=1; PRAGMA journal_mode=DELETE;`);
  } finally { legacy.close(); }
  const current = new JournalStore(currentPath);
  try {
    assert.equal(current.validateBackup(oldPath), 1);
    current.restoreBackup(oldPath);
    assert.equal(current.login(profile.id, '1234').accounts[0].consistencyPercent, '');
    assert.equal(current.journal(account).trades[0].entryTime, '');
    assert.equal(current.journal(account).trades[0].time, '10:50');
    assert.deepEqual(current.journal(account).phaseCompletions, []);
    const migrated = new JournalStore(oldPath);
    try {
      migrated.login(profile.id, '1234');
      assert.equal(migrated.journal(account).trades[0].amount, '8');
    } finally { migrated.close(); }
  } finally {
    current.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('phase completions reset only the account balance at the end of a day and survive backup', () => {
  const directory = mkdtempSync(join(tmpdir(), 'bitacora-phase-'));
  const path = join(directory, 'diario.sqlite');
  const copy = join(directory, 'fases.bitacora');
  const v2 = join(directory, 'v2.bitacora');
  const store = new JournalStore(path);
  try {
    const { profile } = store.createProfile('Evaluación', '1234');
    const fields = { name: 'Principal', currency: 'EUR', initial: '100000', bePercent: '0,05' };
    const account = store.saveAccount(fields).currentAccountId;
    const other = store.saveAccount({ ...fields, name: 'Otra cuenta' }).currentAccountId;
    const first = '2026-11-16';
    const passed = '2026-11-17';
    const next = '2026-11-18';
    const nextCompletion = '2026-11-19';
    for (const [date, amount] of [[first, '5000'], [passed, '200'], [next, '-150'], [nextCompletion, '250']]) {
      store.saveTrade(account, { ...newTrade(date), amount }, []);
    }
    store.saveWithdrawal(account, { date: passed, amount: '100', note: 'Retirada de la fase' });
    store.saveWithdrawal(account, { date: next, amount: '50', note: '' });
    store.exportBackup(v2);
    const old = new DatabaseSync(v2);
    try { old.exec('DROP TABLE phase_completions; PRAGMA user_version=2; PRAGMA journal_mode=DELETE;'); }
    finally { old.close(); }
    store.savePhaseCompletion(account, { date: passed, phase: 1 });
    assert.throws(() => store.savePhaseCompletion(account, { date: passed, phase: 1 }), /ya está registrada/);
    assert.throws(() => store.savePhaseCompletion(account, { date: passed, phase: 4 }), /Elige la fase/);
    assert.throws(() => store.savePhaseCompletion(account, { date: '2026-11-31', phase: 2 }), /fecha válida/);
    const firstPhase = store.journal(account).phaseCompletions[0];
    assert.throws(() => store.savePhaseCompletion(other, { date: passed, phase: 2 }, firstPhase.id), /No se encontró/);
    const journal = store.journal(account);
    const timeline = balanceHistory(units(fields.initial), dailyTotals(journal));
    assert.deepEqual(timeline.map(point => point.value), ['105000', '100000', '99800', '100050'].map(units));
    assert.equal(timeline[1].withdrawal, units('100'));
    assert.equal(timeline[1].phases[0].phase, 1);
    assert.equal(dailyTotals(journal).get(passed).pnl, units('200'));
    assert.equal(journalAnalytics(journal).periodNet, units('250'));
    assert.equal(accountBalance(fields, journal), units('100050'));
    assert.equal(accountBalance(fields, store.journal(other)), units('100000'));
    store.savePhaseCompletion(account, { date: nextCompletion, phase: 2 });
    const secondPhase = store.journal(account).phaseCompletions[0];
    store.savePhaseCompletion(account, { date: nextCompletion, phase: 3 }, secondPhase.id);
    assert.equal(accountBalance(fields, store.journal(account)), units('100000'));
    assert.equal(journalAnalytics(store.journal(account)).periodNet, 0n);
    store.exportBackup(copy);
    store.deletePhaseCompletion(account, secondPhase.id);
    assert.equal(accountBalance(fields, store.journal(account)), units('100050'));
    assert.equal(store.validateBackup(v2), 2);
    store.restoreBackup(v2);
    store.login(profile.id, '1234');
    assert.equal(store.journal(account).phaseCompletions.length, 0);
    assert.equal(store.journal(account).trades.length, 4);
    store.restoreBackup(copy);
    store.login(profile.id, '1234');
    assert.deepEqual(store.journal(account).phaseCompletions.map(item => item.phase), [3, 1]);
    assert.equal(accountBalance(fields, store.journal(account)), units('100000'));
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
