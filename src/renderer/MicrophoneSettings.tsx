import { useEffect, useRef, useState } from 'react';
import { Mic, RefreshCw, Square } from 'lucide-react';
import { microphoneError, microphones, openMicrophone, stopMicrophone, watchLevel } from './audio.ts';
import { Alert, Field, useAction } from './ui.tsx';

export function MicrophoneSettings({ selected, save, disabled }: {
  selected: string; save: (id: string) => void; disabled: boolean;
}) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [inputError, setInputError] = useState('');
  const [testing, setTesting] = useState(false);
  const [level, setLevel] = useState(0);
  const stopTest = useRef<(() => void) | null>(null);
  const mounted = useRef(false);
  const action = useAction();
  useEffect(() => {
    mounted.current = true;
    async function update() {
      try {
        const refreshed = await microphones();
        if (mounted.current) setDevices(refreshed);
      } catch { /* The explicit Detectar button reports permission or device errors. */ }
    }
    void update();
    navigator.mediaDevices?.addEventListener('devicechange', update);
    return () => {
      mounted.current = false;
      navigator.mediaDevices?.removeEventListener('devicechange', update);
      stopTest.current?.();
    };
  }, []);
  async function activate(test: boolean) {
    await action.run(async () => {
      setInputError('');
      let stream: MediaStream | undefined;
      try {
        stream = await openMicrophone(test ? selected : '');
        if (!mounted.current) return;
        setDevices(await microphones());
        if (!test || !mounted.current) return;
        const input = stream;
        const stopMeter = watchLevel(input, setLevel);
        stopTest.current = () => { stopMeter(); stopMicrophone(input); };
        stream = undefined;
        setTesting(true);
      } catch (failure) {
        if (mounted.current) setInputError(await microphoneError(failure));
      } finally {
        if (stream) stopMicrophone(stream);
      }
    });
  }
  return <section className="stat-panel settings-panel">
    <header><h2><Mic size={19} /> Micrófono</h2></header>
    <div className="microphone-settings">
      <Field label="Dispositivo de entrada">
        <select value={selected} disabled={disabled || action.busy || testing} onChange={event => save(event.target.value)}>
          <option value="">Micrófono predeterminado del sistema</option>
          {selected && !devices.some(device => device.deviceId === selected) &&
            <option value={selected}>Dispositivo guardado · detecta micrófonos para identificarlo</option>}
          {devices.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Micrófono ${index + 1}`}</option>)}
        </select>
      </Field>
      <div className="settings-actions">
        <button type="button" className="secondary small" disabled={action.busy || testing} onClick={() => void activate(false)}><RefreshCw size={15} /> Detectar micrófonos</button>
        <button type="button" className="secondary small" disabled={action.busy} onClick={() => {
          if (testing) {
            stopTest.current?.(); stopTest.current = null; setTesting(false); setLevel(0);
          } else void activate(true);
        }}>{testing ? <><Square size={15} /> Detener prueba</> : <><Mic size={15} /> Probar micrófono</>}</button>
      </div>
    </div>
    {testing && <label className="input-level"><span>Nivel de entrada</span><meter min={0} max={100} value={level} /></label>}
    <Alert>{inputError || action.error}</Alert>
  </section>;
}
