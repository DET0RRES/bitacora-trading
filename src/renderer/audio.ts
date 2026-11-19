export async function microphones() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter(device => device.kind === 'audioinput' && device.deviceId && !['default', 'communications'].includes(device.deviceId));
}

export async function openMicrophone(device: string) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('La grabación no está disponible en esta ventana.');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: device ? { deviceId: { exact: device } } : true,
    video: false,
  });
  if (stream.getAudioTracks().some(track => track.readyState === 'live')) return stream;
  stopMicrophone(stream);
  throw new Error('El micrófono no entregó una pista de audio.');
}

export function stopMicrophone(stream: MediaStream) {
  stream.getTracks().forEach(track => track.stop());
}

export function watchLevel(stream: MediaStream, update: (level: number) => void) {
  let context: AudioContext | undefined;
  try {
    context = new AudioContext();
    const input = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    input.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    void context.resume().catch(() => {});
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const rms = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
      update(Math.max(0, Math.min(100, (20 * Math.log10(Math.max(rms, 1e-6)) + 58) * 2)));
    }, 100);
    return () => {
      clearInterval(timer);
      void context?.close().catch(() => {});
    };
  } catch {
    void context?.close().catch(() => {});
    return () => {};
  }
}

export async function microphoneError(error: unknown) {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    const status = await window.journal.microphoneStatus().catch(() => 'unknown');
    if (status === 'denied' || status === 'restricted') {
      return 'El sistema bloquea el acceso al micrófono. Revisa Privacidad → Micrófono y permite el acceso a las aplicaciones de escritorio.';
    }
    return 'El sistema no ha concedido permiso al micrófono. Revisa el permiso en la configuración de privacidad.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'El micrófono seleccionado no está disponible. Elige otro en Ajustes → Micrófono o conecta el dispositivo.';
  }
  if (name === 'NotReadableError' || name === 'AbortError') {
    return 'No se pudo abrir el micrófono. Comprueba la conexión o cierra otra aplicación que lo esté usando.';
  }
  return error instanceof Error ? error.message : 'No se pudo abrir el micrófono.';
}
