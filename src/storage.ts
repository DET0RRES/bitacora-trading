import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { copyFileSync, renameSync, rmSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import {
  compareRiskReward, decimal, defaultSettings, imageTypes, multiMonthPeriods, newTrade, optionalFields, orderTypes, phases, units, validDate,
  type Account, type AccountFields, type Attachment, type Catalog, type Day, type Execution,
  type Journal, type PhaseCompletion, type Profile, type ProfileState, type Settings, type TradeFields, type Withdrawal,
} from './model.ts';

const appId = 0x42495441;
const schemaVersion = 3;
const legacyBackupTables = ['profiles', 'accounts', 'trades', 'days', 'withdrawals', 'attachments', 'preferences'];
const backupTables = [...legacyBackupTables, 'phase_completions'];
const mediaTypes = new Set([...Object.values(imageTypes), 'image/vnd.microsoft.icon']);
const staged = 'trade IS NULL AND day_date IS NULL';
const accountColumns = "id, name, currency, initial, be_percent AS bePercent, COALESCE(consistency_percent,'') AS consistencyPercent";
const versionOneColumns: Record<string, string> = {
  accounts: 'id,profile,name,currency,initial,be_percent',
  attachments: 'id,account,trade,ordinal,name,mime,kind,data',
};

function requiredText(value: string, label: string, length = 100) {
  const text = String(value ?? '').trim();
  if (!text || text.length > length) throw new Error(`${label} debe tener entre 1 y ${length} caracteres.`);
  return text;
}
function numberInput(value: string, label: string) {
  const result = decimal(String(value ?? ''));
  if (result === null) throw new Error(`${label} requiere un número válido (hasta 8 decimales, sin separador de miles).`);
  return result;
}
function validDay(date: string) {
  if (!validDate(date)) throw new Error('Elige una fecha válida.');
}
function currencyCode(value: string) {
  const currency = requiredText(value, 'La moneda', 8);
  return /^[a-z]{3}$/i.test(currency) ? currency.toUpperCase() : currency;
}
function execution(value: Execution): Execution {
  if (!['', 'Sí', 'No', 'No aplica'].includes(value.answer)) throw new Error('Respuesta de ejecución incorrecta.');
  return { answer: value.answer, explanation: value.explanation.trim() };
}
function getTrade(input: TradeFields): TradeFields {
  validDay(input.date);
  if (input.entryDate) validDay(input.entryDate);
  for (const time of [input.time, input.entryTime]) {
    if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('Elige una hora válida.');
  }
  if (input.orderType && !orderTypes.includes(input.orderType)) throw new Error('Elige un tipo de orden válido.');
  if (!['', 'Compra', 'Venta'].includes(input.direction)) throw new Error('Elige Compra o Venta.');
  const result: TradeFields = {
    ...newTrade(input.date),
    time: input.time,
    entryDate: input.entryDate || '',
    entryTime: input.entryTime || '',
    orderType: input.orderType || '',
    amount: numberInput(input.amount, 'El resultado'),
    symbol: input.symbol.trim() ? requiredText(input.symbol, 'El símbolo', 80) : '',
    confidence: input.confidence.trim() ? requiredText(input.confidence, 'El nivel de confianza', 80) : '',
    session: input.session.trim() ? requiredText(input.session, 'La sesión', 80) : '',
    direction: input.direction,
    entry: input.entry.trim(), exit: input.exit.trim(), target: input.target.trim(), stop: input.stop.trim(),
    rr: input.rr.trim(), notes: input.notes.trim(),
    tpCorrect: execution(input.tpCorrect), slCorrect: execution(input.slCorrect), entryCorrect: execution(input.entryCorrect),
  };
  for (const [field, label] of [['entry', 'La entrada'], ['exit', 'La salida'], ['target', 'El TP'], ['stop', 'El SL']] as const) {
    if (result[field]) result[field] = numberInput(result[field], label);
  }
  if (result.rr && compareRiskReward(result.rr) === null) throw new Error('Escribe el R:R como 1:2,5, con un riesgo mayor que cero.');
  return result;
}

export class JournalStore {
  private db: DatabaseSync;
  private readonly path: string;
  private profileId: string | null = null;

  constructor(path: string) {
    this.path = path;
    this.db = new DatabaseSync(path);
    const existing = this.db.prepare('PRAGMA application_id').get()?.application_id;
    if (existing !== 0 && existing !== appId) throw new Error('Este archivo no corresponde a Bitácora Trading.');
    const version = this.db.prepare('PRAGMA user_version').get()?.user_version as number;
    if (version > schemaVersion) throw new Error('La base de datos requiere una versión más reciente de la aplicación.');
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA trusted_schema = OFF;
      PRAGMA foreign_keys = ON;
    `);
    if (version === 0) this.db.exec(`
      BEGIN;
      CREATE TABLE profiles (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        salt TEXT NOT NULL, verifier TEXT NOT NULL, settings TEXT NOT NULL, active_account TEXT) STRICT;
      CREATE TABLE accounts (id TEXT PRIMARY KEY, profile TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        name TEXT NOT NULL COLLATE NOCASE, currency TEXT NOT NULL, initial TEXT NOT NULL, be_percent TEXT NOT NULL,
        UNIQUE(profile, name)) STRICT;
      CREATE TABLE trades (id TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        date TEXT NOT NULL, fields TEXT NOT NULL) STRICT;
      CREATE INDEX trade_days ON trades(account, date);
      CREATE TABLE days (account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, date TEXT NOT NULL,
        note TEXT NOT NULL, override TEXT NOT NULL CHECK(override IN ('','TP','SL','BE')), PRIMARY KEY(account, date)) STRICT;
      CREATE TABLE withdrawals (id TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        date TEXT NOT NULL, amount TEXT NOT NULL, note TEXT NOT NULL) STRICT;
      CREATE INDEX withdrawal_days ON withdrawals(account, date);
      CREATE TABLE attachments (id TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        trade TEXT REFERENCES trades(id) ON DELETE CASCADE, ordinal INTEGER NOT NULL, name TEXT NOT NULL,
        mime TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('image','audio')), data BLOB NOT NULL) STRICT;
      CREATE INDEX attachment_trades ON attachments(account, trade, ordinal);
      CREATE TABLE preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
      PRAGMA application_id = ${appId};
      PRAGMA user_version = 1;
      COMMIT;
    `);
    if (version < 2) this.transaction(() => this.db.exec(`
      ALTER TABLE accounts ADD COLUMN consistency_percent TEXT;
      ALTER TABLE attachments ADD COLUMN day_date TEXT;
      ALTER TABLE attachments ADD COLUMN waveform TEXT;
      CREATE INDEX attachment_days ON attachments(account, day_date, ordinal);
      PRAGMA user_version = 2;
    `));
    if (version < 3) this.transaction(() => this.db.exec(`
      CREATE TABLE phase_completions (id TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        date TEXT NOT NULL, phase INTEGER NOT NULL CHECK(phase IN (1,2,3)), UNIQUE(account,date,phase)) STRICT;
      PRAGMA user_version = ${schemaVersion};
    `));
    this.db.exec(`DELETE FROM attachments WHERE ${staged}`);
  }

  private get<T>(query: string, ...args: SQLInputValue[]) {
    return this.db.prepare(query).get(...args) as T | undefined;
  }
  private all<T>(query: string, ...args: SQLInputValue[]) {
    return this.db.prepare(query).all(...args) as T[];
  }
  private run(query: string, ...args: SQLInputValue[]) {
    return this.db.prepare(query).run(...args);
  }
  private transaction<T>(work: () => T) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  private activeProfile(): string {
    if (!this.profileId) throw new Error('Selecciona un perfil e inicia sesión.');
    return this.profileId;
  }
  private ownedAccount(id: string) {
    const account = this.get<Account>(
      `SELECT ${accountColumns} FROM accounts WHERE id = ? AND profile = ?`,
      id, this.activeProfile());
    if (!account) throw new Error('La cuenta no pertenece al perfil activo.');
    return account;
  }

  profiles() {
    return {
      profiles: this.all<Profile>('SELECT id,name FROM profiles ORDER BY name'),
      last: this.get<{ value: string }>("SELECT value FROM preferences WHERE key = 'last_profile'")?.value ?? null,
    };
  }

  createProfile(name: string, secret: string) {
    name = requiredText(name, 'El nombre del perfil');
    if (secret.trim().length < 4 || secret.length > 256) throw new Error('Escribe un PIN o contraseña de entre 4 y 256 caracteres.');
    if (this.get('SELECT id FROM profiles WHERE name=?', name)) throw new Error('Ya existe un perfil con ese nombre.');
    const id = randomUUID();
    const salt = randomBytes(16).toString('hex');
    const hash = scryptSync(secret, salt, 64).toString('hex');
    this.run('INSERT INTO profiles VALUES (?,?,?,?,?,NULL)', id, name, salt, hash, JSON.stringify(defaultSettings));
    return this.login(id, secret);
  }
  login(id: string, secret: string) {
    const credentials = this.get<{ salt: string; verifier: string }>('SELECT salt,verifier FROM profiles WHERE id=?', id);
    if (!credentials || secret.length > 256 || !timingSafeEqual(Buffer.from(credentials.verifier, 'hex'), scryptSync(secret, credentials.salt, 64))) {
      throw new Error('El PIN o la contraseña no coincide.');
    }
    this.logout();
    this.run("INSERT OR REPLACE INTO preferences VALUES ('last_profile',?)", id);
    this.profileId = id;
    return this.profileState();
  }
  logout() {
    if (this.profileId) this.run(`DELETE FROM attachments WHERE ${staged} AND account IN (SELECT id FROM accounts WHERE profile=?)`, this.profileId);
    this.profileId = null;
    return this.profiles();
  }
  sessionState() {
    return this.profileId ? this.profileState() : null;
  }
  profileState(): ProfileState {
    const id = this.activeProfile();
    const profile = this.get<{ name: string; settings: string; active_account: string | null }>('SELECT name,settings,active_account FROM profiles WHERE id=?', id)!;
    const accounts = this.all<Account>(`SELECT ${accountColumns} FROM accounts WHERE profile=? ORDER BY rowid`, id);
    return {
      profile: { id, name: profile.name }, settings: { ...defaultSettings, ...JSON.parse(profile.settings) }, accounts,
      currentAccountId: accounts.find(account => account.id === profile.active_account)?.id ?? accounts[0]?.id ?? null,
    };
  }
  selectAccount(id: string) {
    this.ownedAccount(id);
    this.run('UPDATE profiles SET active_account=? WHERE id=?', id, this.activeProfile());
    return this.profileState();
  }
  saveAccount(patch: AccountFields, id?: string) {
    const profile = this.activeProfile();
    const accountId = id ?? randomUUID();
    const owned = id ? this.ownedAccount(id) : null;
    const name = requiredText(patch.name, 'El nombre de la cuenta');
    const currency = owned?.currency ?? currencyCode(patch.currency);
    const capital = numberInput(patch.initial, 'El capital inicial');
    const percentage = numberInput(patch.bePercent, 'El margen de break even');
    const threshold = patch.consistencyPercent === undefined ? owned?.consistencyPercent : patch.consistencyPercent;
    const consistency = threshold ? numberInput(threshold, 'El límite de consistencia') : null;
    if (units(capital) < 0n) throw new Error('El capital inicial debe ser mayor o igual a cero.');
    if (units(percentage) < 0n || units(percentage) > units('100')) throw new Error('El margen debe estar entre 0 y 100 %.');
    if (consistency && (units(consistency) <= 0n || units(consistency) > units('100'))) throw new Error('La consistencia debe ser mayor que 0 y como máximo 100 %.');
    if (this.get('SELECT id FROM accounts WHERE profile=? AND name=? AND id<>?', profile, name, accountId)) {
      throw new Error('Ya tienes una cuenta con ese nombre.');
    }
    this.transaction(() => {
      if (owned) this.run('UPDATE accounts SET name=?, initial=?, be_percent=?, consistency_percent=? WHERE id=?', name, capital, percentage, consistency, accountId);
      else {
        this.run('INSERT INTO accounts VALUES (?,?,?,?,?,?,?)', accountId, profile, name, currency, capital, percentage, consistency);
        this.run('UPDATE profiles SET active_account=? WHERE id=?', accountId, profile);
      }
    });
    return this.profileState();
  }
  saveSettings(input: Settings) {
    if (!['light', 'dark', 'system'].includes(input.theme)
      || !['seven', 'last-week'].includes(input.weekPeriod)
      || !['thirty', 'calendar'].includes(input.monthPeriod)
      || !Object.hasOwn(multiMonthPeriods, input.multiMonthPeriod)) throw new Error('Selecciona un ajuste válido.');
    const catalogs = Object.fromEntries((Object.keys(defaultSettings.catalogs) as Catalog[]).map(key => {
      const options = input.catalogs[key].map(option => requiredText(option, 'La opción', 80));
      return [key, [...new Map(options.map(option => [option.toLocaleLowerCase('es'), option])).values()]];
    })) as Settings['catalogs'];
    const settings: Settings = {
      theme: input.theme, microphoneDevice: typeof input.microphoneDevice === 'string' ? input.microphoneDevice : '',
      weekends: Boolean(input.weekends), weekPeriod: input.weekPeriod, monthPeriod: input.monthPeriod,
      multiMonthPeriod: input.multiMonthPeriod,
      hidden: [...new Set(input.hidden.filter(field => Object.hasOwn(optionalFields, field)))],
      catalogs,
    };
    this.run('UPDATE profiles SET settings=? WHERE id=?', JSON.stringify(settings), this.activeProfile());
    return settings;
  }

  journal(id: string): Journal {
    this.ownedAccount(id);
    const attachments = new Map<string, Attachment[]>();
    const dayAudio = new Map<string, Attachment[]>();
    const items = this.all<Omit<Attachment, 'waveform'> & { trade: string | null; day_date: string | null; waveform: string | null }>(
      'SELECT id,trade,day_date,name,mime,kind,waveform FROM attachments WHERE account=? AND (trade IS NOT NULL OR day_date IS NOT NULL) ORDER BY ordinal', id);
    for (const { trade, day_date, waveform, ...item } of items) {
      const collection = trade ? attachments : dayAudio;
      const key = trade ?? day_date!;
      const list = collection.get(key) ?? [];
      list.push(waveform ? { ...item, waveform: JSON.parse(waveform) } : item);
      collection.set(key, list);
    }
    return {
      trades: this.all<{ id: string; date: string; fields: string }>('SELECT id,date,fields FROM trades WHERE account=? ORDER BY date DESC,rowid DESC', id)
        .map(row => ({ ...newTrade(row.date), ...JSON.parse(row.fields), id: row.id, attachments: attachments.get(row.id) ?? [] })),
      days: this.all<Day>('SELECT date,note,override FROM days WHERE account=?', id)
        .map(day => dayAudio.has(day.date) ? { ...day, attachments: dayAudio.get(day.date) } : day),
      withdrawals: this.all<Withdrawal>('SELECT id,date,amount,note FROM withdrawals WHERE account=? ORDER BY date DESC, rowid DESC', id),
      phaseCompletions: this.all<PhaseCompletion>('SELECT id,date,phase FROM phase_completions WHERE account=? ORDER BY date DESC,phase', id),
    };
  }
  saveTrade(account: string, input: TradeFields, media: string[], id?: string) {
    this.ownedAccount(account);
    const data = getTrade(input);
    const existingTrade = id ? this.get<{ fields: string }>('SELECT fields FROM trades WHERE id=? AND account=?', id, account) : undefined;
    if (id && !existingTrade) throw new Error('No se encontró la operación.');
    const previous = existingTrade ? JSON.parse(existingTrade.fields) as TradeFields : null;
    const key = id ?? randomUUID();
    this.transaction(() => {
      if (id) this.run('UPDATE trades SET date=?,fields=? WHERE id=?', data.date, JSON.stringify(data), key);
      else this.run('INSERT INTO trades VALUES (?,?,?,?)', key, account, data.date, JSON.stringify(data));
      const selected = new Set(media);
      const existing = this.all<{ id: string }>('SELECT id FROM attachments WHERE trade=?', key);
      for (const row of existing) if (!selected.has(row.id)) this.run('DELETE FROM attachments WHERE id=?', row.id);
      [...selected].forEach((item, ordinal) => {
        const result = this.run('UPDATE attachments SET trade=?,ordinal=? WHERE account=? AND id=? AND day_date IS NULL AND (trade IS NULL OR trade=?)', key, ordinal, account, item, key);
        if (result.changes !== 1) throw new Error('Uno de los adjuntos ya no está disponible.');
      });
      const { settings } = this.profileState();
      let changed = false;
      for (const field of Object.keys(settings.catalogs) as Catalog[]) {
        const label = data[field];
        if (label && label !== previous?.[field] && !settings.catalogs[field].some(item => item.toLocaleLowerCase('es') === label.toLocaleLowerCase('es'))) {
          settings.catalogs[field].push(label);
          changed = true;
        }
      }
      if (changed) this.saveSettings(settings);
    });
    return key;
  }
  deleteTrade(account: string, id: string) {
    this.ownedAccount(account);
    this.run('DELETE FROM trades WHERE account=? AND id=?', account, id);
  }
  moveTrade(account: string, id: string, date: string) {
    this.ownedAccount(account);
    validDay(date);
    const result = this.run("UPDATE trades SET date=?, fields=json_set(fields, '$.date', ?) WHERE account=? AND id=?",
      date, date, account, id);
    if (!result.changes) throw new Error('No se encontró la operación.');
  }
  saveDay(account: string, day: Day, media?: string[]) {
    this.ownedAccount(account);
    validDay(day.date);
    const note = day.note.trim();
    this.transaction(() => {
      const existing = this.all<{ id: string }>('SELECT id FROM attachments WHERE account=? AND day_date=?', account, day.date);
      const selected = new Set(media ?? existing.map(item => item.id));
      for (const item of existing) if (!selected.has(item.id)) this.run('DELETE FROM attachments WHERE id=?', item.id);
      [...selected].forEach((id, ordinal) => {
        const result = this.run(`UPDATE attachments SET day_date=?,ordinal=? WHERE account=? AND id=?
          AND kind='audio' AND trade IS NULL AND (day_date IS NULL OR day_date=?)`, day.date, ordinal, account, id, day.date);
        if (!result.changes) throw new Error('Una de las grabaciones ya no está disponible.');
      });
      if (!note && !day.override && !selected.size) this.run('DELETE FROM days WHERE account=? AND date=?', account, day.date);
      else this.run(`INSERT INTO days VALUES (?,?,?,?) ON CONFLICT(account,date)
        DO UPDATE SET note=excluded.note,override=excluded.override`, account, day.date, note, day.override);
    });
  }
  saveWithdrawal(account: string, item: Omit<Withdrawal, 'id'>, id?: string) {
    this.ownedAccount(account);
    validDay(item.date);
    const amount = numberInput(item.amount, 'La retirada');
    if (units(amount) <= 0n) throw new Error('La retirada debe ser un importe positivo.');
    if (id) {
      if (this.run('UPDATE withdrawals SET date=?,amount=?,note=? WHERE account=? AND id=?',
        item.date, amount, item.note.trim(), account, id).changes !== 1) throw new Error('No se encontró la retirada.');
    } else this.run('INSERT INTO withdrawals VALUES (?,?,?,?,?)', randomUUID(), account, item.date, amount, item.note.trim());
  }
  deleteWithdrawal(account: string, id: string) {
    this.ownedAccount(account);
    this.run('DELETE FROM withdrawals WHERE account=? AND id=?', account, id);
  }
  savePhaseCompletion(account: string, item: Omit<PhaseCompletion, 'id'>, id?: string) {
    this.ownedAccount(account);
    validDay(item.date);
    if (!phases.includes(item.phase)) throw new Error('Elige la fase superada.');
    if (this.get('SELECT id FROM phase_completions WHERE account=? AND date=? AND phase=? AND id<>?', account, item.date, item.phase, id ?? '')) {
      throw new Error('Esta fase ya está registrada para ese día.');
    }
    if (id) {
      if (this.run('UPDATE phase_completions SET date=?,phase=? WHERE account=? AND id=?', item.date, item.phase, account, id).changes !== 1) {
        throw new Error('No se encontró la fase superada.');
      }
    } else this.run('INSERT INTO phase_completions VALUES (?,?,?,?)', randomUUID(), account, item.date, item.phase);
  }
  deletePhaseCompletion(account: string, id: string) {
    this.ownedAccount(account);
    this.run('DELETE FROM phase_completions WHERE account=? AND id=?', account, id);
  }
  stageMedia(account: string, name: string, mime: string, kind: Attachment['kind'], data: Uint8Array, samples?: number[]): Attachment {
    this.ownedAccount(account);
    if (!data.byteLength) throw new Error('El archivo está vacío.');
    if (!(kind === 'image' && mediaTypes.has(mime)) && !(kind === 'audio' && /^(audio\/(webm|ogg|mp4))([;].*)?$/.test(mime))) {
      throw new Error('Este formato de archivo no es compatible.');
    }
    const id = randomUUID();
    const waveform = kind === 'audio' && samples?.length ? samples.slice(0, 96).map(value => Number.isFinite(value) ? Math.round(Math.min(100, Math.max(0, value))) : 0) : undefined;
    this.run('INSERT INTO attachments VALUES (?,?,NULL,0,?,?,?,?,NULL,?)', id, account, name, mime, kind, data, waveform ? JSON.stringify(waveform) : null);
    return { id, name, mime, kind, waveform };
  }
  discardMedia(account: string, ids: string[]) {
    this.ownedAccount(account);
    this.transaction(() => {
      for (const id of ids) this.run(`DELETE FROM attachments WHERE account=? AND id=? AND ${staged}`, account, id);
    });
  }
  readMedia(account: string, id: string) {
    this.ownedAccount(account);
    const item = this.get<{ data: Uint8Array; mime: string }>('SELECT data,mime FROM attachments WHERE account=? AND id=?', account, id);
    if (!item) throw new Error('El adjunto no está disponible.');
    return item;
  }

  exportBackup(destination: string) {
    this.activeProfile();
    const temporary = destination + '.' + randomUUID() + '.tmp';
    try {
      this.run('VACUUM INTO ?', temporary);
      const snapshot = new DatabaseSync(temporary);
      try {
        if (snapshot.prepare(`DELETE FROM attachments WHERE ${staged}`).run().changes) snapshot.exec('VACUUM');
      } finally {
        snapshot.close();
      }
      renameSync(temporary, destination);
    } finally {
      rmSync(temporary, { force: true });
    }
  }
  validateBackup(source: string) {
    const backup = new DatabaseSync(source, { readOnly: true });
    try {
      backup.exec('PRAGMA trusted_schema=OFF');
      const version = Number(backup.prepare('PRAGMA user_version').get()?.user_version);
      if (backup.prepare('PRAGMA application_id').get()?.application_id !== appId
        || version < 1 || version > schemaVersion
        || backup.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok'
        || backup.prepare('PRAGMA foreign_key_check').get()) throw new Error('La copia no es válida o pertenece a otra versión.');
      for (const table of version >= 3 ? backupTables : legacyBackupTables) backup.prepare(`SELECT * FROM ${table} LIMIT 0`).all();
      return version;
    } finally {
      backup.close();
    }
  }
  restoreBackup(source: string) {
    const trustedCopy = this.path + '.' + randomUUID() + '.restore';
    copyFileSync(source, trustedCopy);
    try {
      const version = this.validateBackup(trustedCopy);
      this.run('ATTACH DATABASE ? AS imported', trustedCopy);
      try {
        this.transaction(() => {
          for (const table of [...backupTables].reverse()) this.db.exec(`DELETE FROM main.${table}`);
          for (const table of version >= 3 ? backupTables : legacyBackupTables) {
            const columns = version === 1 ? versionOneColumns[table] : undefined;
            this.db.exec(columns
              ? `INSERT INTO main.${table}(${columns}) SELECT ${columns} FROM imported.${table}`
              : `INSERT INTO main.${table} SELECT * FROM imported.${table}`);
          }
          this.db.exec(`DELETE FROM attachments WHERE ${staged}`);
        });
      } finally {
        this.db.exec('DETACH DATABASE imported');
      }
    } finally {
      rmSync(trustedCopy, { force: true });
    }
    this.profileId = null;
    return this.profiles();
  }
  close() { this.db.close(); }
}
