import { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { Attachment, Trade } from '../model.ts';
import { ImageLightbox, Media, Thumbnail } from './Attachments.tsx';

function explanations(trade: Trade) {
  return [
    { label: 'TP', text: trade.tpCorrect.explanation },
    { label: 'SL', text: trade.slCorrect.explanation },
    { label: 'Entrada', text: trade.entryCorrect.explanation },
  ].filter(item => item.text);
}

export function hasTradeEvidence(trade: Trade) {
  return Boolean(trade.notes || trade.attachments.length || explanations(trade).length);
}

export function TradeEvidence({ account, trade, preview = false }: {
  account: string; trade: Trade; preview?: boolean;
}) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState<Attachment | null>(null);
  const images = trade.attachments.filter(item => item.kind === 'image');
  const audio = trade.attachments.filter(item => item.kind === 'audio');
  const notes = explanations(trade);
  function imageButton(item: Attachment) {
    return <button key={item.id} type="button" className="evidence-image" aria-label={`Ampliar ${item.name}`} onClick={() => setSelected(item)}>
      <Thumbnail account={account} attachment={item} />
    </button>;
  }
  return <div className="trade-evidence">
    <div className="evidence-toolbar">
      {preview && !expanded && images[0] && imageButton(images[0])}
      <button type="button" className="evidence-toggle" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(current => !current)}>
        <ChevronDown size={16} /> {expanded ? 'Ocultar notas y adjuntos' : 'Ver notas y adjuntos'}
      </button>
    </div>
    <div id={id} className="evidence-body" hidden={!expanded}>
      {expanded && <>
        {images.length > 0 && <div className="evidence-gallery">{images.map(imageButton)}</div>}
        {trade.notes && <p className="evidence-text">{trade.notes}</p>}
        {notes.length > 0 && <dl className="evidence-explanations">{notes.map(item => <div key={item.label}>
          <dt>{item.label}</dt><dd className="evidence-text">{item.text}</dd>
        </div>)}</dl>}
        {audio.map(item => <Media key={item.id} account={account} attachment={item} />)}
      </>}
    </div>
    {selected && <ImageLightbox key={selected.id} account={account} attachment={selected} onClose={() => setSelected(null)} />}
  </div>;
}
