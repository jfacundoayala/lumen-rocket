import { useEffect, useRef, useState } from "react";
import { mult } from "./stellar";
import { crearMotor, sonarExplosion, sonarSalto } from "./sonido";

export type Vuelo = { explosion_x100: number; salida_x100: number; gano: boolean };

type Props = {
  /** Vuelo a animar (null = cohete en la plataforma). */
  vuelo: Vuelo | null;
  /** Salida elegida, para dibujar la línea aunque todavía no haya vuelo. */
  salida_x100: number;
  cargado: boolean;
  /** Sonido opcional (apagado por defecto). */
  sonido: boolean;
  alTerminar: () => void;
};

type Fase = "quieto" | "subiendo" | "boom";
type Particula = { x: number; y: number; vx: number; vy: number; vida: number; max: number; r: number; tono: number };
type Estrella = { x: number; y: number; capa: number; fase: number };

const COLOR = {
  curva: "#ffb547",
  curvaFin: "#ff6a3d",
  gano: "#3ee08f",
  perdio: "#ff4d5e",
  grilla: "rgba(255,255,255,0.06)",
  etiqueta: "rgba(238,240,255,0.38)",
};
const FUENTE = "'Space Grotesk Variable', system-ui, sans-serif";
const PAUSA_FINAL_MS = 1400;
const MARGEN = { izq: 28, der: 52, arriba: 104, abajo: 34 };

/** Velocidad de subida. x2 en ~1,2 s y los vuelos larguísimos se comprimen a ~6 s. */
const velocidad = (E: number) => Math.max(0.6, Math.log(Math.max(E, 1.0001)) / 6);

/** Escalones "redondos" para la grilla del eje vertical. */
function marcas(tope: number): number[] {
  const visibles = [1.5, 2, 3, 5, 10, 20, 50, 100, 200, 500, 1000].filter((c) => c < tope);
  const paso = Math.max(1, Math.ceil(visibles.length / 4));
  return visibles.filter((_, i) => (visibles.length - 1 - i) % paso === 0);
}

/**
 * Escena del vuelo dibujada en canvas. El multiplicador crece exponencial y el
 * cohete sigue la curva hasta el punto de explosión. Si ganaste, se marca dónde
 * saltaste y el cohete sigue hasta explotar, para ver cuánto más aguantó.
 */
export function Cohete({ vuelo, salida_x100, cargado, sonido, alTerminar }: Props) {
  const lienzo = useRef<HTMLCanvasElement>(null);
  const hud = useRef<HTMLDivElement>(null);
  const [fase, setFase] = useState<Fase>("quieto");
  const [salto, setSalto] = useState(false);
  const terminar = useRef(alTerminar);
  terminar.current = alTerminar;
  const conSonido = useRef(sonido);
  conSonido.current = sonido;

  // Estado que lee el bucle de dibujo sin reiniciarse.
  const escena = useRef({
    salida: salida_x100 / 100,
    cargado,
    vuelo: null as Vuelo | null,
    inicio: 0,
    fase: "quieto" as Fase,
    m: 1,
    boomEn: 0,
    explotar: false,
    particulas: [] as Particula[],
    estrellas: [] as Estrella[],
    desplazamiento: 0,
  });
  escena.current.salida = salida_x100 / 100;
  escena.current.cargado = cargado;

  // Arranque de cada vuelo con tiempos, sonido y aviso al terminar.
  useEffect(() => {
    const s = escena.current;
    s.vuelo = vuelo;
    s.particulas = [];
    setSalto(false);
    if (!vuelo) {
      s.fase = "quieto";
      s.m = 1;
      setFase("quieto");
      return;
    }
    const E = vuelo.explosion_x100 / 100;
    const duracionMs = E < 1 ? 0 : (Math.log(E) / velocidad(E)) * 1000;
    const motor = conSonido.current && E >= 1 ? crearMotor() : null;
    s.inicio = performance.now();
    s.m = 1;
    s.fase = "subiendo";
    setFase("subiendo");

    let saltoAvisado = false;
    const seguimiento = setInterval(() => {
      motor?.tono(s.m);
      if (vuelo.gano && !saltoAvisado && s.m >= vuelo.salida_x100 / 100) {
        saltoAvisado = true;
        setSalto(true);
        if (conSonido.current) sonarSalto();
      }
    }, 50);
    const explota = setTimeout(() => {
      motor?.parar();
      clearInterval(seguimiento);
      if (vuelo.gano) setSalto(true);
      if (conSonido.current) sonarExplosion();
      s.m = Math.max(E, 1);
      s.fase = "boom";
      s.boomEn = performance.now();
      s.explotar = true;
      setFase("boom");
    }, duracionMs);
    const fin = setTimeout(() => terminar.current(), duracionMs + PAUSA_FINAL_MS);
    return () => {
      motor?.parar();
      clearInterval(seguimiento);
      clearTimeout(explota);
      clearTimeout(fin);
    };
  }, [vuelo]);

  // El bucle de dibujo corre siempre (estrellas y llama en la plataforma).
  useEffect(() => {
    const canvas = lienzo.current!;
    const ctx = canvas.getContext("2d")!;
    const s = escena.current;
    if (!s.estrellas.length) {
      s.estrellas = Array.from({ length: 140 }, () => ({
        x: Math.random(),
        y: Math.random(),
        capa: 1 + Math.floor(Math.random() * 3),
        fase: Math.random() * Math.PI * 2,
      }));
    }
    const sinMovimiento = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let previo = performance.now();

    const dibujar = (ahora: number) => {
      const dt = Math.min(0.05, (ahora - previo) / 1000);
      previo = ahora;
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // Estado del vuelo en este instante.
      const v = s.vuelo;
      const E = v ? v.explosion_x100 / 100 : 1;
      const k = velocidad(E);
      const T = v && E >= 1 ? Math.log(E) / k : 0;
      const t = s.fase === "subiendo" ? Math.min(T, (ahora - s.inicio) / 1000) : s.fase === "boom" ? T : 0;
      if (s.fase === "subiendo") s.m = Math.exp(k * t);
      const m = s.m;

      // La ventana visible crece con el vuelo para que la curva nunca se salga.
      const xMax = Math.max(2.5, t * 1.15);
      const yMax = Math.max(2, m * 1.25, s.salida * 1.12);
      const ancho = w - MARGEN.izq - MARGEN.der;
      const alto = h - MARGEN.arriba - MARGEN.abajo;
      const px = (tt: number) => MARGEN.izq + (tt / xMax) * ancho;
      const py = (mm: number) => h - MARGEN.abajo - ((Math.max(mm, 1) - 1) / (yMax - 1)) * alto;

      // Estrellas en tres capas, más rápidas cuanto más rápido sube el cohete.
      const empuje = s.fase === "subiendo" && !sinMovimiento ? 18 + 40 * k * m : 0;
      s.desplazamiento += empuje * dt;
      for (const e of s.estrellas) {
        const y = (e.y * h + s.desplazamiento * e.capa * 0.6) % h;
        const x = (e.x * w - s.desplazamiento * e.capa * 0.25 + w * 1000) % w;
        const brillo = 0.2 + 0.18 * e.capa + (sinMovimiento ? 0 : 0.12 * Math.sin(ahora / 700 + e.fase));
        const r = e.capa * 0.5;
        ctx.fillStyle = `rgba(220,226,255,${brillo.toFixed(2)})`;
        if (empuje > 60) ctx.fillRect(x, y - r * 5, r, r * 6);
        else ctx.fillRect(x, y, r * 1.5, r * 1.5);
      }

      // Grilla de multiplicadores con etiquetas a la derecha.
      ctx.font = `600 11px ${FUENTE}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      let yPrevia = Infinity;
      for (const marca of [1, ...marcas(yMax)]) {
        const y = py(marca);
        if (yPrevia - y < 22) continue;
        yPrevia = y;
        ctx.strokeStyle = COLOR.grilla;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(MARGEN.izq, y);
        ctx.lineTo(w - MARGEN.der + 6, y);
        ctx.stroke();
        ctx.fillStyle = COLOR.etiqueta;
        ctx.fillText(`${marca}x`, w - MARGEN.der + 12, y);
      }

      // Línea de salida del jugador.
      const salidaVuelo = v ? v.salida_x100 / 100 : s.salida;
      const ySalida = py(salidaVuelo);
      const saltoHecho = !!v?.gano && m >= salidaVuelo;
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = saltoHecho ? COLOR.gano : "rgba(62,224,143,0.5)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(MARGEN.izq, ySalida);
      ctx.lineTo(w - MARGEN.der + 6, ySalida);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = COLOR.gano;
      ctx.font = `600 12px ${FUENTE}`;
      ctx.textBaseline = "bottom";
      ctx.fillText(`Tu salida ${salidaVuelo.toFixed(2)}x`, MARGEN.izq + 6, ySalida - 6);

      // Curva del vuelo con relleno degradado.
      const perdio = s.fase === "boom" && !!v && !v.gano;
      const xs = px(t);
      const ys = py(m);
      if (t > 0) {
        const trazo = new Path2D();
        trazo.moveTo(px(0), py(1));
        const pasos = 90;
        for (let i = 1; i <= pasos; i++) {
          const ti = (t * i) / pasos;
          trazo.lineTo(px(ti), py(Math.exp(k * ti)));
        }
        const area = new Path2D(trazo);
        area.lineTo(xs, py(1));
        area.closePath();
        const relleno = ctx.createLinearGradient(0, ys, 0, py(1));
        relleno.addColorStop(0, perdio ? "rgba(255,77,94,0.26)" : "rgba(255,181,71,0.24)");
        relleno.addColorStop(1, "rgba(255,181,71,0)");
        ctx.fillStyle = relleno;
        ctx.fill(area);
        const linea = ctx.createLinearGradient(px(0), 0, xs, 0);
        linea.addColorStop(0, perdio ? COLOR.perdio : COLOR.curva);
        linea.addColorStop(1, perdio ? COLOR.perdio : COLOR.curvaFin);
        ctx.strokeStyle = linea;
        ctx.lineWidth = 3;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.shadowColor = perdio ? COLOR.perdio : COLOR.curvaFin;
        ctx.shadowBlur = 14;
        ctx.stroke(trazo);
        ctx.shadowBlur = 0;

        // Punto donde saltó el jugador, con su paracaídas.
        if (saltoHecho) {
          const tSalto = Math.log(salidaVuelo) / k;
          const x = px(tSalto);
          const y = py(salidaVuelo);
          ctx.fillStyle = COLOR.gano;
          ctx.beginPath();
          ctx.arc(x, y, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "rgba(62,224,143,0.3)";
          ctx.lineWidth = 6;
          ctx.stroke();
          dibujarParacaidas(ctx, x, y - 24 - Math.min(18, (t - tSalto) * 10));
        }
      }

      // Cohete en la plataforma o siguiendo la curva.
      const xc = t > 0 ? xs : px(0) + 6;
      const yc = t > 0 ? ys : py(1) - 4;
      let angulo = -Math.PI / 2;
      if (t > 0) {
        const tAntes = Math.max(0, t - 0.08);
        const dx = xs - px(tAntes) || 1;
        const dy = ys - py(Math.exp(k * tAntes));
        angulo = Math.max(-Math.PI / 2 + 0.15, Math.min(-0.3, Math.atan2(dy, dx)));
      }
      if (s.explotar) {
        s.explotar = false;
        estallar(s.particulas, xc, yc);
      }
      const encendido = s.fase === "subiendo" || (s.fase === "quieto" && s.cargado);
      if (encendido && !sinMovimiento) emitirEscape(s.particulas, xc, yc, angulo, s.fase === "subiendo" ? 3 : 1);
      if (s.fase !== "boom") dibujarCohete(ctx, xc, yc, angulo, encendido, ahora);

      // Partículas de escape y de explosión.
      ctx.globalCompositeOperation = "lighter";
      s.particulas = s.particulas.filter((p) => (p.vida -= dt) > 0);
      for (const p of s.particulas) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.96;
        p.vy = p.vy * 0.96 + 30 * dt;
        const f = p.vida / p.max;
        ctx.fillStyle = `hsla(${p.tono - (1 - f) * 25}, 100%, ${45 + 25 * f}%, ${f.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * (0.4 + 0.6 * f), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalCompositeOperation = "source-over";

      // Onda expansiva de la explosión.
      if (s.fase === "boom" && s.boomEn) {
        const edad = (ahora - s.boomEn) / 1000;
        if (edad < 0.6) {
          ctx.strokeStyle = `rgba(255,140,80,${(1 - edad / 0.6).toFixed(2)})`;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(xc, yc, 10 + edad * 160, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      if (hud.current) {
        const valor = s.fase === "quieto" ? 1 : s.fase === "boom" && v ? E : m;
        hud.current.textContent = `${valor.toFixed(2)}x`;
      }
      raf = requestAnimationFrame(dibujar);
    };
    raf = requestAnimationFrame(dibujar);
    return () => cancelAnimationFrame(raf);
  }, []);

  const perdio = !!vuelo && !vuelo.gano && fase === "boom";
  let estado = cargado ? "Listo para despegar" : "En la plataforma";
  if (vuelo && fase === "boom")
    estado = perdio
      ? "El cohete explotó antes de tu salida"
      : `Saltaste en ${mult(vuelo.salida_x100)} · el cohete siguió hasta ${mult(vuelo.explosion_x100)}`;
  else if (vuelo && salto) estado = `Saltaste en ${mult(vuelo.salida_x100)}`;
  else if (vuelo) estado = "En vuelo";

  return (
    <div className={`cielo ${fase} ${perdio ? "perdio" : ""} ${salto ? "gano" : ""}`}>
      <canvas ref={lienzo} className="lienzo" aria-hidden="true" />
      <div className="hud" aria-live="polite">
        <div ref={hud} className="multiplicador">
          1.00x
        </div>
        <div className="estado">{estado}</div>
      </div>
    </div>
  );
}

function emitirEscape(lista: Particula[], x: number, y: number, angulo: number, cantidad: number) {
  const atras = angulo + Math.PI;
  const cx = x + Math.cos(atras) * 16;
  const cy = y + Math.sin(atras) * 16;
  for (let i = 0; i < cantidad; i++) {
    const abertura = (Math.random() - 0.5) * 0.7;
    const rapidez = 50 + Math.random() * 90;
    const max = 0.3 + Math.random() * 0.4;
    lista.push({
      x: cx,
      y: cy,
      vx: Math.cos(atras + abertura) * rapidez,
      vy: Math.sin(atras + abertura) * rapidez,
      vida: max,
      max,
      r: 2 + Math.random() * 3,
      tono: 38,
    });
  }
}

function estallar(lista: Particula[], x: number, y: number) {
  for (let i = 0; i < 90; i++) {
    const a = Math.random() * Math.PI * 2;
    const rapidez = 40 + Math.random() * 260;
    const max = 0.6 + Math.random() * 0.8;
    lista.push({
      x,
      y,
      vx: Math.cos(a) * rapidez,
      vy: Math.sin(a) * rapidez,
      vida: max,
      max,
      r: 1.5 + Math.random() * 4,
      tono: 20 + Math.random() * 30,
    });
  }
}

function dibujarCohete(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angulo: number,
  encendido: boolean,
  ahora: number,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angulo + Math.PI / 2);
  if (encendido) {
    const largo = 12 + Math.sin(ahora / 40) * 3;
    const llama = ctx.createLinearGradient(0, 13, 0, 13 + largo * 1.4);
    llama.addColorStop(0, "#fff3c4");
    llama.addColorStop(0.4, "#ffb547");
    llama.addColorStop(1, "rgba(255,106,61,0)");
    ctx.fillStyle = llama;
    ctx.beginPath();
    ctx.moveTo(-5, 13);
    ctx.quadraticCurveTo(0, 13 + largo * 1.6, 5, 13);
    ctx.fill();
  }
  // Aletas
  ctx.fillStyle = "#ff6a3d";
  ctx.beginPath();
  ctx.moveTo(-6.5, 3);
  ctx.lineTo(-13, 15);
  ctx.lineTo(-6, 12);
  ctx.closePath();
  ctx.moveTo(6.5, 3);
  ctx.lineTo(13, 15);
  ctx.lineTo(6, 12);
  ctx.closePath();
  ctx.fill();
  // Cuerpo
  const cuerpo = ctx.createLinearGradient(-8, 0, 8, 0);
  cuerpo.addColorStop(0, "#b9bedc");
  cuerpo.addColorStop(0.45, "#ffffff");
  cuerpo.addColorStop(1, "#8d93ba");
  ctx.fillStyle = cuerpo;
  ctx.beginPath();
  ctx.moveTo(0, -20);
  ctx.bezierCurveTo(9, -12, 9, 4, 7, 13);
  ctx.lineTo(-7, 13);
  ctx.bezierCurveTo(-9, 4, -9, -12, 0, -20);
  ctx.fill();
  // Punta
  ctx.fillStyle = "#ff6a3d";
  ctx.beginPath();
  ctx.moveTo(0, -20);
  ctx.bezierCurveTo(4, -17.5, 6, -14, 6.8, -11);
  ctx.lineTo(-6.8, -11);
  ctx.bezierCurveTo(-6, -14, -4, -17.5, 0, -20);
  ctx.fill();
  // Ventana
  ctx.fillStyle = "#1b2140";
  ctx.beginPath();
  ctx.arc(0, -2, 3.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#ffb547";
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();
}

function dibujarParacaidas(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = "rgba(62,224,143,0.9)";
  ctx.beginPath();
  ctx.arc(0, 0, 10, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "rgba(62,224,143,0.7)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-10, 0);
  ctx.lineTo(0, 12);
  ctx.lineTo(10, 0);
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 12);
  ctx.stroke();
  ctx.fillStyle = "#eef0ff";
  ctx.fillRect(-2, 12, 4, 5);
  ctx.restore();
}
