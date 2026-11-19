import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Camera, Mic, Pause, Play, Square, X } from 'lucide-react';
import type { Attachment } from '../model.ts';
import { microphoneError, openMicrophone, stopMicrophone, watchLevel } from './audio.ts';
import { Alert, errorMessage, Modal } from './ui.tsx';

export function useAttachments(account: string, initial: Attachment[] = []) {
  const [items, setItems] = useState(initial);
  const pending = useRef<string[]>([]);
  useEffect(() => () => {
    if (pending.current.length) void window.journal.discardMedia(account, pending.current).catch(() => {});
  }, [account]);
  function add(...added: Attachment[]) {
    if (!added.length) return;
    pending.current.push(...added.map(item => item.id));
    setItems(items => [...items, ...added]);
  }
  function remove(id: string) { setItems(items => items.filter(item => item.id !== id)); }
  async function settle() {
    if (!pending.current.length) return;
    await window.journal.discardMedia(account, pending.current);
    pending.current = [];
  }
  return { items, add, remove, settle };
}

export function useVoiceRecording(account: string, device: string, add: (recording: Attachment) => void) {
  const [state, setState] = useState<'idle' | 'opening' | 'recording' | 'saving'>('idle');
  const [level, setLevel] = useState(0);
  const [error, setError] = useState('');
  const [latest, setLatest] = useState('');
  const recording = useRef<MediaRecorder | null>(null);
  const release = useRef<(() => void) | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (recording.current) recording.current.onstop = null;
      release.current?.();
    };
  }, []);
  async function toggle() {
    if (state === 'recording') {
      setState('saving');
      if (recording.current?.state === 'recording') recording.current.stop();
      return;
    }
    if (state !== 'idle') return;
    setState('opening');
    setError('');
    let stream: MediaStream | undefined;
    try {
      stream = await openMicrophone(device);
      if (!mounted.current) { stopMicrophone(stream); return; }
      const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find(type => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const started = Date.now();
      const parts: Blob[] = [];
      const levels: number[] = [];
      let interval = 1;
      let ticks = 0;
      let bucket = 0;
      let failed = false;
      recorder.ondataavailable = event => { if (event.data.size) parts.push(event.data); };
      recorder.onerror = () => { failed = true; setError('La grabación se interrumpió. Comprueba el micrófono.'); };
      recorder.onstop = async () => {
        release.current?.();
        release.current = null;
        recording.current = null;
        setLevel(0);
        setState('saving');
        try {
          if (failed) return;
          const blob = new Blob(parts, { type: recorder.mimeType || parts[0]?.type || 'audio/webm' });
          if (!blob.size) throw new Error('La grabación está vacía.');
          const duration = Math.max(1, Math.round((Date.now() - started) / 1000));
          if (ticks || !levels.length) levels.push(bucket);
          const item = await window.journal.stageMedia(account, `Grabación · ${duration} s`, blob.type, 'audio', new Uint8Array(await blob.arrayBuffer()), levels);
          if (!mounted.current) { await window.journal.discardMedia(account, [item.id]); return; }
          add(item);
          setLatest(item.id);
        } catch (failure) { if (mounted.current) setError(errorMessage(failure)); }
        finally { if (mounted.current) setState('idle'); }
      };
      recorder.start();
      recording.current = recorder;
      const input = stream;
      const stopMeter = watchLevel(input, sample => {
        setLevel(sample);
        bucket = Math.max(bucket, sample);
        if (++ticks < interval) return;
        levels.push(bucket);
        bucket = ticks = 0;
        if (levels.length === 96) {
          for (let index = 0; index < 48; index++) levels[index] = Math.max(levels[index * 2], levels[index * 2 + 1]);
          levels.length = 48;
          interval *= 2;
        }
      });
      release.current = () => { stopMeter(); stopMicrophone(input); };
      setState('recording');
    } catch (failure) {
      if (stream) stopMicrophone(stream);
      if (mounted.current) {
        setState('idle');
        setError(await microphoneError(failure));
      }
    }
  }
  return { state, level, error, latest, toggle, busy: state !== 'idle' };
}

export function RecorderControls({ voice, disabled, ready }: {
  voice: ReturnType<typeof useVoiceRecording>; disabled?: boolean; ready?: boolean;
}) {
  return <div className="voice-controls stack compact">
    <button type="button" className={voice.state === 'recording' ? 'secondary recording' : 'secondary'}
      disabled={disabled || voice.busy && voice.state !== 'recording'} onClick={() => void voice.toggle()}>
      {voice.state === 'recording' ? <><Square size={16} /> Detener grabación</> : <><Mic size={17} /> {voice.state === 'saving' ? 'Preparando audio…' : voice.state === 'opening' ? 'Activando micrófono…' : 'Grabar audio'}</>}
    </button>
    {voice.state === 'recording' && <label className="input-level"><span>Nivel de entrada</span><meter min={0} max={100} value={voice.level} /></label>}
    {voice.state === 'idle' && ready && <small className="muted" role="status">Grabación lista para escuchar.</small>}
    <Alert>{voice.error}</Alert>
  </div>;
}

function useSource(account: string, id: string, immediate: boolean, thumbnail = false) {
  const ref = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setSrc(''); setFailed(false);
    let mounted = true;
    let url = '';
    function load() {
      const result = thumbnail ? window.journal.readThumbnail(account, id) : window.journal.readMedia(account, id);
      void result.then(data => {
        if (!mounted || !data) return;
        url = URL.createObjectURL(new Blob([new Uint8Array(data.data)], { type: data.mime }));
        setSrc(url);
      }).catch(() => { if (mounted) setFailed(true); });
    }
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      load();
    }, { rootMargin: '120px' });
    if (immediate) load();
    else if (ref.current) observer.observe(ref.current);
    return () => { mounted = false; observer.disconnect(); if (url) URL.revokeObjectURL(url); };
  }, [account, id, immediate, thumbnail]);
  return { ref, src, failed, setFailed };
}

export function Thumbnail({ account, attachment }: { account: string; attachment: Attachment }) {
  const { ref, src } = useSource(account, attachment.id, false, true);
  return <div className="trade-thumbnail" ref={ref} aria-hidden="true">{src ? <img src={src} alt="" draggable={false} /> : <Camera size={16} />}</div>;
}

export function ImageLightbox({ account, attachment, onClose }: {
  account: string; attachment: Attachment; onClose: () => void;
}) {
  const { src, failed, setFailed } = useSource(account, attachment.id, true);
  return <Modal title="Imagen de la operación" subtitle={attachment.name} variant="lightbox" onClose={onClose}>
    {failed ? <div className="dialog-body"><Alert>No se pudo abrir la imagen.</Alert></div>
      : src ? <img src={src} alt={attachment.name} onError={() => setFailed(true)} />
        : <p className="dialog-body muted" role="status">Cargando imagen…</p>}
  </Modal>;
}

function audioTime(seconds: number) {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

function AudioWavePlayer({ src, waveform, onError }: { src: string; waveform?: number[]; onError: () => void }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const position = duration ? Math.min(time / duration, 1) : 0;
  const samples = waveform?.length ? waveform : [6];
  function readDuration(element: HTMLAudioElement) {
    const end = Number.isFinite(element.duration) ? element.duration : element.seekable.length ? element.seekable.end(element.seekable.length - 1) : 0;
    if (Number.isFinite(end) && end > 0) setDuration(end);
  }
  function toggle() {
    const element = audio.current;
    if (!element) return;
    if (!element.paused) element.pause();
    else void element.play().catch(error => { if (error.name !== 'AbortError') onError(); });
  }
  function seek(next: number) {
    if (!audio.current || !duration) return;
    audio.current.currentTime = next;
    setTime(next);
  }
  function seekAt(event: PointerEvent<HTMLInputElement>) {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const fraction = width ? (event.clientX - left) / width : 0;
    seek(Math.max(0, Math.min(fraction, 1)) * duration);
  }
  return <div className="audio-player">
    <audio ref={audio} src={src} preload="metadata" onError={onError}
      onLoadedMetadata={event => readDuration(event.currentTarget)} onDurationChange={event => readDuration(event.currentTarget)}
      onProgress={event => { if (!duration) readDuration(event.currentTarget); }}
      onTimeUpdate={event => setTime(event.currentTarget.currentTime)} onSeeked={event => setTime(event.currentTarget.currentTime)}
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
    <button type="button" className="audio-play secondary" aria-label={playing ? 'Pausar audio' : 'Reproducir audio'} onClick={toggle}>
      {playing ? <Pause size={16} /> : <Play size={16} />}
    </button>
    <div className="audio-timeline">
      <div className="audio-wave" aria-hidden="true">
        {samples.map((sample, index) => <i key={index} data-played={(index + 0.5) / samples.length <= position}
          style={{ height: `${Math.max(6, sample)}%` }} />)}
      </div>
      <input className="audio-seek" type="range" aria-label="Posición del audio" aria-valuetext={`${audioTime(time)} de ${audioTime(duration)}`}
        min={0} max={duration || 1} step="any" value={Math.min(time, duration)} disabled={!duration}
        onChange={event => seek(event.currentTarget.valueAsNumber)}
        onPointerDown={event => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.focus({ preventScroll: true });
          event.currentTarget.setPointerCapture(event.pointerId);
          seekAt(event);
        }}
        onPointerMove={event => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) seekAt(event);
        }}
        onPointerUp={event => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) seekAt(event);
        }} />
    </div>
    <span className="audio-time" aria-hidden="true">{audioTime(time)} / {duration ? audioTime(duration) : '—'}</span>
  </div>;
}

export function Media({ attachment, account, onRemove, openImage }: {
  attachment: Attachment; account: string; onRemove?: () => void; openImage?: (src: string) => void;
}) {
  const { ref, src, failed, setFailed } = useSource(account, attachment.id, attachment.kind === 'audio');
  return <div className={`media-item ${attachment.kind}`} ref={ref}>
    {attachment.kind === 'image' && <button type="button" className="media-view" onClick={() => src && openImage?.(src)} aria-label={`Ampliar ${attachment.name}`}>
      {src && !failed ? <img src={src} alt={attachment.name} onError={() => setFailed(true)} /> : <Camera size={22} />}
    </button>}
    <div className="media-info"><span title={attachment.name}>{attachment.name}</span>
      {attachment.kind === 'audio' && src && !failed && <AudioWavePlayer key={src} src={src} waveform={attachment.waveform} onError={() => setFailed(true)} />}
      {failed && <small className="muted">{attachment.kind === 'audio' ? 'No se pudo reproducir el audio' : 'Vista previa no disponible'}</small>}
    </div>
    {onRemove && <button type="button" className="icon-button" aria-label={`Quitar ${attachment.name}`} onClick={onRemove}><X size={15} /></button>}
  </div>;
}
