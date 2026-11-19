import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowRight, CalendarDays, ChartNoAxesCombined, ChevronRight, List, LockKeyhole, Plus, Settings2, Wallet } from 'lucide-react';
import {
  dateKey, emptyJournal, type Journal, type ProfileState, type Settings as Preferences, type Trade,
} from '../model.ts';
import type {} from '../bridge.ts';
import { Calendar, DayPanel } from './Calendar.tsx';
import { Statistics } from './Statistics.tsx';
import { AccountEditor, Settings } from './Settings.tsx';
import { TradeEditor } from './TradeEditor.tsx';
import { TradeHistory } from './TradeHistory.tsx';
import { Alert, Brand, errorMessage, Field, useAction } from './ui.tsx';
import './styles.css';

type Profiles = Awaited<ReturnType<Window['journal']['profiles']>>;
type Page = 'calendar' | 'stats' | 'history' | 'settings';

const navigation = [
  { id: 'calendar', label: 'Calendario', icon: CalendarDays },
  { id: 'stats', label: 'Estadísticas', icon: ChartNoAxesCombined },
  { id: 'history', label: 'Historial', icon: List },
  { id: 'settings', label: 'Ajustes', icon: Settings2 },
] as const;

function SignIn({ available, onOpen }: { available: Profiles; onOpen: (state: ProfileState) => void }) {
  const [creating, setCreating] = useState(available.profiles.length === 0);
  const [profile, setProfile] = useState(available.last ?? available.profiles[0]?.id ?? '');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const action = useAction();

  return <main className="login-page">
    <div className="login-container">
      <Brand />
      <section className="login-card">
        <div className="onboard-icon"><LockKeyhole size={23} /></div>
        <h1>{creating ? 'Crea tu perfil' : 'Abre tu diario'}</h1>
        <p className="muted">{creating ? 'Tu perfil y tus operaciones se guardan en este ordenador.' : 'Elige el perfil que quieres abrir.'}</p>
        <form className="stack login-form" onSubmit={event => { event.preventDefault(); void action.run(async () => {
          const opened = creating ? await window.journal.createProfile(name, password) : await window.journal.login(profile, password);
          setPassword(''); onOpen(opened);
        }); }}>
          {creating ? <Field label="Nombre del perfil"><input required maxLength={100} autoFocus value={name} onChange={event => setName(event.target.value)} /></Field>
            : <Field label="Perfil"><select value={profile} onChange={event => setProfile(event.target.value)}>
              {available.profiles.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
            </select></Field>}
          <Field label="PIN o contraseña" hint={creating ? 'Al menos 4 caracteres.' : undefined}>
            <input required type="password" minLength={creating ? 4 : undefined} maxLength={256} autoFocus={!creating}
              autoComplete={creating ? 'new-password' : 'current-password'} value={password} onChange={event => setPassword(event.target.value)} />
          </Field>
          <Alert>{action.error}</Alert>
          <button type="submit" className="primary" disabled={action.busy}>{creating ? 'Crear perfil' : 'Entrar'} <ArrowRight size={17} /></button>
        </form>
        {available.profiles.length > 0 && <button className="link-button" disabled={action.busy}
          onClick={() => { setCreating(!creating); setPassword(''); action.setError(''); }}>
          {creating ? 'Volver a iniciar sesión' : 'Crear otro perfil'}
        </button>}
      </section>
    </div>
  </main>;
}

function App() {
  const [available, setAvailable] = useState<Profiles | null>(null);
  const [state, setState] = useState<ProfileState | null>(null);
  const [loaded, setLoaded] = useState<{ id: string; data: Journal } | null>(null);
  const [error, setError] = useState('');
  const [page, setPage] = useState<Page>('calendar');
  const [month, setMonth] = useState(dateKey);
  const [day, setDay] = useState('');
  const [editor, setEditor] = useState<{ date: string; trade?: Trade } | null>(null);
  const [createAccount, setCreateAccount] = useState(false);
  const [systemDark, setSystemDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  const account = state?.accounts.find(item => item.id === state.currentAccountId);
  const journal = account?.id === loaded?.id ? loaded?.data ?? emptyJournal : emptyJournal;
  const theme = state?.settings.theme === 'dark' || ((!state || state.settings.theme === 'system') && systemDark) ? 'dark' : 'light';

  useEffect(() => {
    if (!window.journal) {
      setError('No se pudo conectar con el diario local. Cierra la aplicación y vuelve a abrirla.');
      return;
    }
    void Promise.all([window.journal.profiles(), window.journal.sessionState()]).then(([profiles, current]) => {
      setAvailable(profiles); setState(current);
    }).catch(failure => setError(errorMessage(failure)));
    const media = matchMedia('(prefers-color-scheme: dark)');
    const change = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => {
    if (!account) return;
    let active = true;
    void window.journal.journal(account.id).then(data => {
      if (active) setLoaded({ id: account.id, data });
    }).catch(failure => { if (active) setError(errorMessage(failure)); });
    return () => { active = false; };
  }, [account?.id]);

  async function refresh() {
    if (!account) return;
    const [data, updated] = await Promise.all([window.journal.journal(account.id), window.journal.profileState()]);
    setLoaded({ id: account.id, data });
    setState(updated);
  }
  function loggedOut(profiles: Profiles) {
    setAvailable(profiles); setState(null); setLoaded(null); setError(''); setPage('calendar');
    setEditor(null); setDay('');
  }
  function updateState(updated: ProfileState) {
    if (updated.currentAccountId !== state?.currentAccountId) {
      setLoaded(null);
      setDay('');
      setEditor(null);
      setPage('calendar');
    }
    setState(updated);
  }
  async function setPreferences(next: Preferences) {
    try {
      const saved = await window.journal.saveSettings(next);
      setState(current => current && ({ ...current, settings: saved }));
    } catch (failure) { setError(errorMessage(failure)); }
  }

  if (!available) return <main className="login-page"><div className="login-container"><Brand /><Alert>{error}</Alert></div></main>;
  if (!state) return <SignIn key={available.last ?? 'new'} available={available} onOpen={opened => {
    setState(opened); setMonth(dateKey()); setPage('calendar');
  }} />;

  return <div className="app-shell">
    <aside className="sidebar">
      <Brand />
      <nav aria-label="Navegación principal">
        {navigation.map(({ id, label, icon: Icon }) => <button className={page === id ? 'nav-item current' : 'nav-item'}
          aria-current={page === id ? 'page' : undefined} onClick={() => { setPage(id); setError(''); }} key={id}>
          <Icon size={19} /> <span>{label}</span>
        </button>)}
      </nav>
      <button className="profile-button" onClick={() => setPage('settings')}>
        <span className="avatar">{state.profile.name.slice(0, 1).toLocaleUpperCase('es')}</span>
        <span className="profile-text"><strong>{state.profile.name}</strong><small>Perfil local</small></span><ChevronRight size={16} />
      </button>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <button className="account-button" aria-label="Ajustes de la cuenta activa" onClick={() => setPage('settings')}>
          <Wallet size={17} /><strong>{account?.name ?? 'Sin cuenta activa'}</strong>{account && <span>{account.currency}</span>}<ChevronRight size={15} />
        </button>
      </header>
      <main className={`main-pane pane-${page}`}>
        <Alert>{error}</Alert>
        {page === 'settings' ? <Settings state={state} onUpdate={updateState} onRestore={loggedOut}
          onLogout={async () => loggedOut(await window.journal.logout())} />
          : !account ? <section className="no-account">
            <div className="onboard-icon"><Wallet size={27} /></div>
            <h1>Crea una cuenta de trading</h1>
            <p className="muted">Añade su nombre, capital inicial y moneda para abrir su calendario.</p>
            <button className="primary" onClick={() => setCreateAccount(true)}><Plus size={18} /> Nueva cuenta</button>
          </section>
            : page === 'calendar' ? <Calendar account={account} journal={journal} settings={state.settings} month={month} setMonth={setMonth}
              openDay={setDay} addTrade={() => setEditor({ date: dateKey() })}
              editTrade={trade => setEditor({ date: trade.date, trade })} refresh={refresh} onSettings={next => void setPreferences(next)} />
              : page === 'history' ? <TradeHistory account={account} trades={journal.trades} openTrade={trade => setEditor({ date: trade.date, trade })} />
              : <Statistics account={account} journal={journal} settings={state.settings} month={month} setMonth={setMonth} theme={theme}
                onSettings={next => void setPreferences(next)} />}
      </main>
    </div>
    {createAccount && <AccountEditor onSaved={updateState} onClose={() => setCreateAccount(false)} />}
    {day && account && <DayPanel key={day} account={account} journal={journal} date={day} microphone={state.settings.microphoneDevice} onClose={() => setDay('')} refresh={refresh}
      editTrade={trade => setEditor({ date: day, trade })} />}
    {editor && account && <TradeEditor account={account} settings={state.settings} date={editor.date} trade={editor.trade}
      onClose={() => setEditor(null)} onSaved={async () => { await refresh(); setEditor(null); }} />}
  </div>;
}

createRoot(document.getElementById('root')!).render(<App />);
