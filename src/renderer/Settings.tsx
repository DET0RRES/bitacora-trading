import { useState, type FormEvent } from 'react';
import { ArrowDownToLine, ArrowRight, CircleCheck, LogOut, Plus, Settings2, Upload, Wallet, X } from 'lucide-react';
import { optionalFields, type Account, type AccountFields, type Catalog, type OptionalField, type ProfileState, type Settings as Preferences } from '../model.ts';
import { Alert, Field, Modal, useAction } from './ui.tsx';
import { MicrophoneSettings } from './MicrophoneSettings.tsx';

export function AccountEditor({ account, onSaved, onClose }: {
  account?: Account; onSaved: (state: ProfileState) => void; onClose: () => void;
}) {
  const [fields, setFields] = useState<AccountFields>(account ?? { name: '', initial: '', currency: 'USD', bePercent: '0,05' });
  const [consistency, setConsistency] = useState(Boolean(account?.consistencyPercent));
  const action = useAction();
  const change = (field: keyof AccountFields, value: string) => setFields(previous => ({ ...previous, [field]: value }));
  function submit(event: FormEvent) {
    event.preventDefault();
    void action.run(async () => {
      const profile = await window.journal.saveAccount({ ...fields, consistencyPercent: consistency ? fields.consistencyPercent : '' }, account?.id);
      onSaved(profile); onClose();
    });
  }
  return <Modal title={account ? 'Editar cuenta de trading' : 'Nueva cuenta de trading'} onClose={() => !action.busy && onClose()}>
    <form onSubmit={submit}>
      <div className="dialog-body stack">
        <Field label="Nombre de la cuenta"><input required autoFocus maxLength={100} value={fields.name} placeholder="Mi cuenta"
          onChange={event => change('name', event.target.value)} /></Field>
        <div className="form-grid two">
          <Field label="Capital inicial"><input required inputMode="decimal" value={fields.initial}
            placeholder="100000" onChange={event => change('initial', event.target.value)} /></Field>
          <Field label="Moneda" hint={account ? 'La moneda se fija al crear la cuenta.' : undefined}>
            <input required value={fields.currency} list="currencies" maxLength={8} readOnly={Boolean(account)}
              onChange={event => change('currency', event.target.value)} />
            <datalist id="currencies">{['EUR', 'USD', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'MXN', 'BRL', 'COP', 'CLP', 'ARS'].map(value => <option key={value} value={value} />)}</datalist>
          </Field>
        </div>
        <Field label="Margen automático de BE (%)" hint="Margen simétrico sobre el capital inicial. Puedes corregir la etiqueta de cualquier día.">
          <input required inputMode="decimal" value={fields.bePercent} onChange={event => change('bePercent', event.target.value)} />
        </Field>
        <label className="check-line"><input type="checkbox" checked={consistency} onChange={event => {
          setConsistency(event.target.checked);
          if (event.target.checked && !fields.consistencyPercent) change('consistencyPercent', '20');
        }} /> Activar regla de consistencia</label>
        {consistency && <Field label="Límite de consistencia (%)" hint="Porcentaje máximo del beneficio neto atribuible al mejor día.">
          <input required inputMode="decimal" value={fields.consistencyPercent ?? ''} onChange={event => change('consistencyPercent', event.target.value)} />
        </Field>}
        <Alert>{action.error}</Alert>
      </div>
      <footer className="dialog-footer">
        <button type="button" className="secondary" onClick={onClose} disabled={action.busy}>Cancelar</button>
        <button className="primary" type="submit" disabled={action.busy}>{account ? 'Guardar cuenta' : 'Crear cuenta'}</button>
      </footer>
    </form>
  </Modal>;
}

const groups: { key: Catalog; title: string }[] = [
  { key: 'symbol', title: 'Símbolos' }, { key: 'confidence', title: 'Niveles de confianza' }, { key: 'session', title: 'Sesiones' },
];

function CatalogSettings({ title, values, save, busy }: { title: string; values: string[]; save: (next: string[]) => void; busy: boolean }) {
  const [candidate, setCandidate] = useState('');
  return <div className="catalog-settings">
    <h3>{title}</h3>
    <div className="option-list">{values.map(value => <span className="option-chip" key={value}>{value}
      <button type="button" aria-label={`Retirar ${value} del selector`} disabled={busy} onClick={() => save(values.filter(item => item !== value))}><X size={13} /></button>
    </span>)}</div>
    <form className="form-inline" onSubmit={event => {
      event.preventDefault();
      const name = candidate.trim();
      if (!busy && name && !values.some(value => value.toLocaleLowerCase('es') === name.toLocaleLowerCase('es'))) {
        save([...values, name]); setCandidate('');
      }
    }}>
      <input aria-label={`Añadir opción a ${title.toLowerCase()}`} value={candidate} maxLength={80} onChange={event => setCandidate(event.target.value)} placeholder="Nueva opción" />
      <button type="submit" className="secondary small" disabled={busy || !candidate.trim()}><Plus size={15} /> Añadir</button>
    </form>
  </div>;
}

export function Settings({ state, onUpdate, onRestore, onLogout }: {
  state: ProfileState; onUpdate: (state: ProfileState) => void;
  onRestore: (profiles: Awaited<ReturnType<Window['journal']['profiles']>>) => void;
  onLogout: () => Promise<void>;
}) {
  const [accountEditor, setAccountEditor] = useState<Account | 'new' | null>(null);
  const [feedback, setFeedback] = useState('');
  const action = useAction();
  const { settings } = state;
  function save(patch: Partial<Preferences>) {
    setFeedback('');
    void action.run(async () => onUpdate({ ...state, settings: await window.journal.saveSettings({ ...settings, ...patch }) }));
  }
  function toggle(field: OptionalField, visible: boolean) {
    save({ hidden: visible ? settings.hidden.filter(item => item !== field) : [...settings.hidden, field] });
  }

  return <>
    <div className="page-heading"><div><h1>Ajustes</h1><p>{state.profile.name} · Perfil local</p></div></div>
    <div className="settings-area">
      <section className="stat-panel settings-panel">
        <header><h2><Wallet size={19} /> Cuentas de trading</h2><button className="primary small" onClick={() => setAccountEditor('new')}><Plus size={17} /> Nueva cuenta</button></header>
        {state.accounts.length > 0 && <div className="entry-list settings-accounts">{state.accounts.map(account => <div className="entry-row" key={account.id}>
          <span className="entry-icon"><Wallet size={17} /></span>
          <div className="entry-text"><strong>{account.name}</strong><small>{account.currency} · BE {account.bePercent.replace('.', ',')} %{account.consistencyPercent ? ` · Consistencia ${account.consistencyPercent.replace('.', ',')} %` : ''}</small></div>
          {state.currentAccountId === account.id ? <span className="active-account"><CircleCheck size={15} /> Activa</span>
            : <button className="secondary small" disabled={action.busy} onClick={() => void action.run(async () => onUpdate(await window.journal.selectAccount(account.id)))}>
              Activar <ArrowRight size={15} /></button>}
          <button className="icon-button" aria-label={`Editar ${account.name}`} onClick={() => setAccountEditor(account)}><Settings2 size={17} /></button>
        </div>)}</div>}
      </section>
      <section className="stat-panel settings-panel"><header><h2>Apariencia y calendario</h2></header>
        <div className="form-grid two">
          <Field label="Tema"><select value={settings.theme} disabled={action.busy} onChange={event => save({ theme: event.target.value as Preferences['theme'] })}>
            <option value="system">Según el sistema</option><option value="light">Claro</option><option value="dark">Oscuro</option>
          </select></Field>
          <label className="check-line settings-weekends"><input type="checkbox" checked={settings.weekends} disabled={action.busy}
            onChange={event => save({ weekends: event.target.checked })} /> Mostrar sábados y domingos</label>
        </div>
      </section>
      <section className="stat-panel settings-panel"><header><h2>Campos de la operación</h2></header>
        <div className="checkbox-grid">{(Object.keys(optionalFields) as OptionalField[]).map(field => <label className="check-line" key={field}>
          <input type="checkbox" disabled={action.busy} checked={!settings.hidden.includes(field)} onChange={event => toggle(field, event.target.checked)} />
          {optionalFields[field]}
        </label>)}</div>
      </section>
      <MicrophoneSettings selected={settings.microphoneDevice} disabled={action.busy} save={id => save({ microphoneDevice: id })} />
      <section className="stat-panel settings-panel"><header><h2>Opciones de los selectores</h2></header>
        <div className="catalog-settings-grid">{groups.map(group => <CatalogSettings key={group.key} title={group.title} busy={action.busy}
          values={settings.catalogs[group.key]} save={next => save({ catalogs: { ...settings.catalogs, [group.key]: next } })} />)}</div>
      </section>
      <section className="stat-panel settings-panel"><header><h2>Copias y sesión</h2></header>
        <p className="muted">Las copias incluyen todos los perfiles, cuentas, notas, imágenes y grabaciones de este diario.</p>
        <div className="settings-actions">
          <button className="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
            setFeedback(''); if (await window.journal.exportBackup()) setFeedback('Copia exportada');
          })}><ArrowDownToLine size={17} /> Exportar copia</button>
          <button className="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
            setFeedback(''); const restored = await window.journal.restoreBackup(); if (restored) onRestore(restored);
          })}><Upload size={17} /> Restaurar copia</button>
          <button className="secondary" disabled={action.busy} onClick={() => void action.run(onLogout)}><LogOut size={17} /> Cerrar sesión</button>
        </div>
        <span className="muted" role="status">{feedback}</span>
      </section>
      <Alert>{action.error}</Alert>
    </div>
    {accountEditor && <AccountEditor account={accountEditor === 'new' ? undefined : accountEditor} onSaved={onUpdate} onClose={() => setAccountEditor(null)} />}
  </>;
}
