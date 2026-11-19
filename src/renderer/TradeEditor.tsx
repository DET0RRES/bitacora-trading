import { useId, useRef, useState, type DragEvent } from 'react';
import { ChevronDown, CircleAlert, ImagePlus, Plus, Trash2, X } from 'lucide-react';
import {
  calculatePlan, compareRiskReward, decimal, displayDate, imageTypes, newTrade, orderTypes, type Account, type Catalog,
  type Execution, type Settings, type Trade, type TradeFields,
} from '../model.ts';
import { Alert, errorMessage, Field, Modal, useAction } from './ui.tsx';
import { Media, RecorderControls, useAttachments, useVoiceRecording } from './Attachments.tsx';

type Tone = 'gold' | 'blue' | 'green' | 'orange' | 'red' | 'violet';
const choices: Record<Catalog, Record<string, Tone>> = {
  symbol: { xauusd: 'gold', chusd: 'gold', oro: 'gold', nq: 'blue', mnq: 'blue', nas100: 'blue', nasdaq: 'blue' },
  confidence: { alto: 'green', alta: 'green', high: 'green', medio: 'gold', media: 'gold', medium: 'gold', bajo: 'orange', baja: 'orange', low: 'orange' },
  session: { asia: 'gold', londres: 'blue', london: 'blue', 'nueva york': 'red', 'new york': 'red', 'new york am': 'red', 'new york pm': 'red' },
};

function toneFor(catalog: Catalog, value: string): Tone | undefined {
  return value ? choices[catalog][value.trim().toLocaleLowerCase('es')] ?? 'violet' : undefined;
}

function CatalogField({ catalog, label, value, options, onChange }: {
  catalog: Catalog; label: string; value: string; options: string[]; onChange: (value: string) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [active, setActive] = useState(-1);
  const query = search.trim().toLocaleLowerCase('es');
  const matches = options.filter(option => option.toLocaleLowerCase('es').includes(query));
  const create = query && !options.some(option => option.toLocaleLowerCase('es') === query);
  const suggestions = create ? [...matches, search.trim()] : matches;
  function choose(option: string) { onChange(option); setOpen(false); setSearch(''); }
  return <div className="field catalog" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      if (search.trim()) onChange(search.trim());
      setOpen(false);
      setSearch('');
    }
  }}>
    <label htmlFor={id}>{label}</label>
    <div className="catalog-input" data-tone={toneFor(catalog, value)}>
      <input id={id} role="combobox" aria-expanded={open} aria-controls={id + '-options'}
        aria-autocomplete="list" aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
        value={open ? search : value} placeholder={value || 'Seleccionar o escribir'} maxLength={80}
        onFocus={() => { setSearch(''); setActive(-1); setOpen(true); }}
        onChange={event => { setSearch(event.target.value); setActive(-1); setOpen(true); }}
        onKeyDown={event => {
          if (event.key === 'Escape' && open) {
            event.stopPropagation(); event.preventDefault(); setOpen(false); setSearch('');
          }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault(); setOpen(true);
            setActive(index => Math.max(0, Math.min(suggestions.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1))));
          }
          if (event.key === 'Enter' && open) {
            event.preventDefault();
            const label = suggestions[active] ?? (search.trim()
              ? options.find(option => option.toLocaleLowerCase('es') === query) ?? search.trim() : '');
            if (label) choose(label);
          }
        }} />
      {value ? <button type="button" aria-label={`Quitar ${label.toLowerCase()}`} onClick={() => choose('')}><X size={14} /></button>
        : <ChevronDown aria-hidden="true" size={15} />}
    </div>
    {open && <ul className="catalog-options" id={id + '-options'} role="listbox" aria-label={label}>
      {suggestions.map((option, index) => <li key={option} id={`${id}-${index}`} role="option" aria-selected={index === active}
        onMouseDown={event => event.preventDefault()} onClick={() => choose(option)}>
        {create && index === suggestions.length - 1
          ? <><Plus size={14} /> Crear «{option}»</>
          : <span className="choice-tag" data-tone={toneFor(catalog, option)}>{option}</span>}
      </li>)}
      {!suggestions.length && <li className="muted" role="presentation">Escribe para crear una opción</li>}
    </ul>}
  </div>;
}

function ExecutionField({ label, value, onChange }: { label: string; value: Execution; onChange: (value: Execution) => void }) {
  return <div className="execution-field">
    <Field label={label}>
      <select value={value.answer} data-tone={value.answer === 'Sí' ? 'green' : value.answer === 'No' ? 'red' : undefined} onChange={event => onChange({ ...value, answer: event.target.value as Execution['answer'] })}>
        <option value="">Sin respuesta</option><option>Sí</option><option>No</option><option>No aplica</option>
      </select>
    </Field>
    <Field label="Explicación"><input value={value.explanation} onChange={event => onChange({ ...value, explanation: event.target.value })} /></Field>
  </div>;
}

const derivedPrices = ['exit', 'target', 'stop'] as const;
const priceLabels = { entry: 'Precio de entrada', exit: 'Precio de salida', target: 'TP previsto', stop: 'SL previsto' };

export function TradeEditor({ account, settings, date, trade, onClose, onSaved }: {
  account: Account; settings: Settings; date: string; trade?: Trade; onClose: () => void; onSaved: () => Promise<void>;
}) {
  const [fields, setFields] = useState<TradeFields>(() => trade ?? newTrade(date));
  const attachments = useAttachments(account.id, trade?.attachments);
  const voice = useVoiceRecording(account.id, settings.microphoneDevice, attachments.add);
  const [mediaError, setMediaError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [lightbox, setLightbox] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [amountIssue, setAmountIssue] = useState('');
  const editedPrices = useRef(new Set(derivedPrices.filter(key => trade?.[key])));
  const amountField = useRef<HTMLInputElement>(null);
  const amountMessage = useId();
  const action = useAction();
  const visible = (field: Settings['hidden'][number]) => !settings.hidden.includes(field);
  const showTiming = visible('orderType') || visible('date') || visible('time');
  const timingLabel = visible('orderType') ? visible('date') || visible('time') ? 'Tipo de orden y fechas' : 'Tipo de orden' : 'Fechas y horas';
  const locked = action.busy || uploading || voice.busy;
  const plan = calculatePlan(fields);
  const comparison = compareRiskReward(fields.rr || plan.rr);
  const ratioTone = comparison === 0 ? 'blue' : comparison === 1 ? 'green' : comparison === -1 ? 'red' : undefined;
  function set<K extends keyof TradeFields>(key: K, value: TradeFields[K]) {
    setFields(previous => ({ ...previous, [key]: value }));
  }
  function setPrice(key: keyof typeof priceLabels, value: string) {
    if (key !== 'entry') {
      editedPrices.current.add(key);
      set(key, value);
      return;
    }
    const auto = derivedPrices.filter(price => !editedPrices.current.has(price));
    const seed = decimal(value) !== null ? value : '';
    setFields(previous => {
      const next = { ...previous, entry: value };
      for (const price of auto) next[price] = seed;
      return next;
    });
  }
  function close() {
    if (locked) return;
    onClose();
  }
  async function addImages(files: File[]) {
    if (!files.length) return;
    setUploading(true); setMediaError('');
    const failures = [];
    for (const file of files) {
      try {
        const mime = file.type || imageTypes[file.name.split('.').at(-1)?.toLowerCase() ?? ''] || '';
        const blob = await window.journal.stageMedia(account.id, file.name, mime, 'image', new Uint8Array(await file.arrayBuffer()));
        attachments.add(blob);
      } catch (failure) { failures.push(`${file.name}. ${errorMessage(failure)}`); }
    }
    if (failures.length) setMediaError(failures.join('\n'));
    setUploading(false);
  }
  async function chooseImages() {
    setUploading(true);
    try {
      const chosen = await window.journal.chooseImages(account.id);
      if (chosen.attachments.length || chosen.errors.length) setMediaError(chosen.errors.join('\n'));
      attachments.add(...chosen.attachments);
    } catch (failure) { setMediaError(errorMessage(failure)); }
    finally { setUploading(false); }
  }
  function drop(event: DragEvent<HTMLButtonElement>) {
    event.preventDefault();
    setDropping(false);
    if (!locked) void addImages(Array.from(event.dataTransfer.files));
  }
  async function submit() {
    if (decimal(fields.amount) === null) {
      setAmountIssue(fields.amount.trim() ? 'Introduce un importe válido, con hasta 8 decimales.' : 'Introduce el resultado neto para guardar la operación.');
      amountField.current?.focus();
      return;
    }
    await action.run(async () => {
      await window.journal.saveTrade(account.id, fields, attachments.items.map(item => item.id), trade?.id);
      await attachments.settle();
      await onSaved();
    });
  }
  const subtitle = `${account.name} · ${displayDate(fields.date, { day: 'numeric', month: 'long', year: 'numeric' })}`;
  return <Modal title={trade ? 'Editar operación' : 'Nueva operación'} subtitle={subtitle} onClose={close}
    variant={`trade-dialog${amountIssue ? ' trade-dialog-invalid' : ''}`} implicitDismiss={false}>
    <form noValidate onSubmit={event => { event.preventDefault(); if (!locked) void submit(); }} onPaste={event => {
      const images = Array.from(event.clipboardData.files).filter(file => file.type.startsWith('image/'));
      if (images.length && visible('images') && !locked) { event.preventDefault(); void addImages(images); }
    }}>
      <div className="dialog-body stack">
        {(visible('audio') || visible('images') || visible('notes')) && <section className="trade-media stack compact" aria-label="Imágenes, audio y comentarios">
          {(visible('audio') || visible('images')) && <div className="attachment-buttons">
            {visible('images') && <button type="button" className={`image-drop-zone ${dropping ? 'is-dropping' : ''}`}
              disabled={locked} onClick={() => void chooseImages()}
              onDragOver={event => {
                if (!locked && event.dataTransfer.types.includes('Files')) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; setDropping(true); }
              }}
              onDragLeave={event => {
                if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDropping(false);
              }} onDrop={drop}>
              <ImagePlus size={20} /><span><strong>Añadir imágenes</strong><small>Arrastra archivos, pega una captura o haz clic</small></span>
            </button>}
            {visible('audio') && <RecorderControls voice={voice} disabled={action.busy || uploading}
              ready={attachments.items.some(item => item.id === voice.latest)} />}
          </div>}
          {attachments.items.length > 0 && <div className="media-grid">{attachments.items
            .filter(item => visible(item.kind === 'image' ? 'images' : 'audio'))
            .map(item => <Media key={item.id} account={account.id} attachment={item} openImage={setLightbox}
              onRemove={() => attachments.remove(item.id)} />)}</div>}
          <Alert>{mediaError}</Alert>
          {visible('notes') && <Field label="Comentarios de la operación"><textarea rows={2} value={fields.notes}
            onChange={event => set('notes', event.target.value)} /></Field>}
        </section>}
        <div className="trade-basics">
          <Field label={`Resultado neto · ${account.currency}`}><input ref={amountField} required inputMode="decimal" className="amount-input" autoFocus
            aria-invalid={Boolean(amountIssue)} aria-describedby={amountIssue ? amountMessage : undefined}
            value={fields.amount} placeholder="0,00" onChange={event => {
              const value = event.target.value;
              set('amount', value);
              if (amountIssue && decimal(value) !== null) setAmountIssue('');
            }} /></Field>
          {amountIssue && <p id={amountMessage} className="trade-amount-issue" role="alert"><CircleAlert size={16} />{amountIssue}</p>}
        </div>
        {(visible('prices') || Object.keys(labels).some(key => visible(key as Catalog))) && <div className="form-grid trade-context">
          {(Object.keys(labels) as Catalog[]).filter(visible).map(key => <CatalogField key={key} catalog={key} label={labels[key]} value={fields[key]}
            options={settings.catalogs[key]} onChange={value => set(key, value)} />)}
          {visible('prices') && <Field label="Dirección"><select value={fields.direction} data-tone={plan.direction === 'Compra' ? 'green' : plan.direction === 'Venta' ? 'red' : undefined}
            onChange={event => set('direction', event.target.value as TradeFields['direction'])}>
            <option value="">Automática{plan.direction && !fields.direction ? ` · ${plan.direction}` : ''}</option><option>Compra</option><option>Venta</option>
          </select></Field>}
        </div>}
        {visible('prices') && <details className="form-section" open>
          <summary>Precios y R:R <ChevronDown size={17} /></summary>
          <div className="form-grid">
            {(['entry', ...derivedPrices] as const).map(key => <Field key={key} label={priceLabels[key]}>
              <input inputMode="decimal" data-tone={key === 'target' ? 'green' : key === 'stop' ? 'red' : undefined}
                value={fields[key]} onChange={event => setPrice(key, event.target.value)} />
            </Field>)}
            <Field label="R:R" hint={plan.rr && !fields.rr ? `Automático: ${plan.rr}` : undefined}><input data-tone={ratioTone} placeholder={plan.rr || '1:2,5'} value={fields.rr}
              onChange={event => set('rr', event.target.value)} /></Field>
          </div>
        </details>}
        {visible('checks') && <details className="form-section" open={trade && [trade.tpCorrect, trade.slCorrect, trade.entryCorrect].some(answer => answer.answer || answer.explanation)}>
          <summary>Preguntas de ejecución <ChevronDown size={17} /></summary>
          <ExecutionField label="¿Colocaste bien el TP?" value={fields.tpCorrect} onChange={value => set('tpCorrect', value)} />
          <ExecutionField label="¿Colocaste bien el SL?" value={fields.slCorrect} onChange={value => set('slCorrect', value)} />
          <ExecutionField label="¿Ejecutaste bien la entrada?" value={fields.entryCorrect} onChange={value => set('entryCorrect', value)} />
        </details>}
        {showTiming && <details className="form-section trade-timing" open={Boolean(trade && (
          (visible('orderType') && trade.orderType) || (visible('date') && trade.entryDate) || (visible('time') && (trade.entryTime || trade.time))))}>
          <summary>{timingLabel} <ChevronDown size={17} /></summary>
          <div className="form-grid">
            {visible('orderType') && <Field label="Tipo de orden"><select value={fields.orderType} onChange={event => set('orderType', event.target.value as TradeFields['orderType'])}>
              <option value="">Sin especificar</option>{orderTypes.map(type => <option key={type}>{type}</option>)}
            </select></Field>}
            {visible('date') && <Field label="Fecha de entrada"><input type="date" min="1900-01-01" value={fields.entryDate}
              onChange={event => set('entryDate', event.target.value)} /></Field>}
            {visible('time') && <Field label="Hora de entrada"><input type="time" step={60} value={fields.entryTime}
              onChange={event => set('entryTime', event.target.value)} /></Field>}
            {visible('date') && <Field label="Fecha de cierre"><input type="date" value={fields.date} min="1900-01-01"
              onChange={event => set('date', event.target.value || date)} /></Field>}
            {visible('time') && <Field label="Hora de cierre"><input type="time" step={60} value={fields.time}
              onChange={event => set('time', event.target.value)} /></Field>}
          </div>
        </details>}
        <Alert>{action.error}</Alert>
      </div>
      <footer className="dialog-footer">
        {trade && <button type="button" className="text-danger" disabled={locked} onClick={() => setDeleting(true)}><Trash2 size={16} /> Eliminar</button>}
        <div className="spacer" />
        <button type="submit" className="primary" disabled={locked}>{action.busy ? 'Guardando…' : 'Guardar operación'}</button>
      </footer>
    </form>
    {lightbox && <Modal title="Captura de la operación" variant="lightbox" onClose={() => setLightbox('')}><img src={lightbox} alt="Captura ampliada de la operación" /></Modal>}
    {deleting && <Modal title="Eliminar operación" onClose={() => !action.busy && setDeleting(false)} variant="confirm-dialog">
      <div className="dialog-body"><p>Se eliminará esta operación y sus adjuntos.</p><Alert>{action.error}</Alert></div>
      <footer className="dialog-footer"><button type="button" className="secondary" onClick={() => setDeleting(false)}>Cancelar</button>
        <button type="button" className="danger" disabled={action.busy} onClick={() => void action.run(async () => {
          await window.journal.deleteTrade(account.id, trade!.id);
          await attachments.settle();
          await onSaved();
        })}>Eliminar operación</button></footer>
    </Modal>}
  </Modal>;
}

const labels: Record<Catalog, string> = { symbol: 'Símbolo', confidence: 'Nivel de confianza', session: 'Sesión' };
