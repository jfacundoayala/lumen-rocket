// Sonido opcional y muy suave, generado con Web Audio (sin archivos).
// Está apagado por defecto y la preferencia se guarda en este navegador.

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  try {
    if (!ctx) ctx = new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

export const sonidoGuardado = () => localStorage.getItem("lr:sonido") === "1";
export const guardarSonido = (on: boolean) => localStorage.setItem("lr:sonido", on ? "1" : "0");

/** Zumbido del motor que sube de tono con el multiplicador. */
export function crearMotor() {
  const a = audio();
  if (!a) return { tono: (_m: number) => {}, parar: () => {} };
  const osc = a.createOscillator();
  const gan = a.createGain();
  osc.type = "triangle";
  osc.frequency.value = 110;
  gan.gain.value = 0;
  gan.gain.linearRampToValueAtTime(0.04, a.currentTime + 0.2);
  osc.connect(gan).connect(a.destination);
  osc.start();
  return {
    tono: (m: number) => osc.frequency.setTargetAtTime(110 + 90 * Math.log2(Math.max(1, m)), a.currentTime, 0.05),
    parar: () => {
      gan.gain.setTargetAtTime(0, a.currentTime, 0.05);
      osc.stop(a.currentTime + 0.3);
    },
  };
}

/** Explosión con una ráfaga corta de ruido que se apaga. */
export function sonarExplosion() {
  const a = audio();
  if (!a) return;
  const largo = Math.floor(a.sampleRate * 0.5);
  const buf = a.createBuffer(1, largo, a.sampleRate);
  const datos = buf.getChannelData(0);
  for (let i = 0; i < largo; i++) datos[i] = (Math.random() * 2 - 1) * (1 - i / largo) ** 2;
  const src = a.createBufferSource();
  const gan = a.createGain();
  gan.gain.value = 0.12;
  src.buffer = buf;
  src.connect(gan).connect(a.destination);
  src.start();
}

/** Salto ganador con dos notas cortas hacia arriba. */
export function sonarSalto() {
  const a = audio();
  if (!a) return;
  [660, 990].forEach((f, i) => {
    const osc = a.createOscillator();
    const gan = a.createGain();
    const t = a.currentTime + i * 0.11;
    osc.type = "sine";
    osc.frequency.value = f;
    gan.gain.setValueAtTime(0.06, t);
    gan.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    osc.connect(gan).connect(a.destination);
    osc.start(t);
    osc.stop(t + 0.2);
  });
}
