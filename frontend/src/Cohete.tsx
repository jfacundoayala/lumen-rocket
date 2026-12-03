import React, { useEffect, useRef, useState } from "react";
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

/**
 * El cohete sube con el multiplicador (crece exponencial) hasta el punto de explosión.
 * Si ganaste, ves cuándo saltaste y cuánto más aguantó.
 */
export function Cohete({ vuelo, salida_x100, cargado, sonido, alTerminar }: Props) {
  const [m, setM] = useState(1);
  const [fase, setFase] = useState<"quieto" | "subiendo" | "boom">("quieto");
  const terminar = useRef(alTerminar);
  terminar.current = alTerminar;
  const conSonido = useRef(sonido);
  conSonido.current = sonido;

  useEffect(() => {
    if (!vuelo) {
      setM(1);
      setFase("quieto");
      return;
    }
    const E = vuelo.explosion_x100 / 100;
    if (E < 1) {
      // Explota en la plataforma.
      if (conSonido.current) sonarExplosion();
      setM(E);
      setFase("boom");
      const t = setTimeout(() => terminar.current(), 1400);
      return () => clearTimeout(t);
    }
    // Velocidad: x2 en ~1,2 s; los vuelos larguísimos se comprimen a ~6 s.
    const k = Math.max(0.6, Math.log(E) / 6);
    const inicio = performance.now();
    const salidaVuelo = vuelo.salida_x100 / 100;
    const motor = conSonido.current ? crearMotor() : null;
    let saltoSonado = false;
    let raf = 0;
    let fin: ReturnType<typeof setTimeout> | undefined;
    setFase("subiendo");
    const paso = (ahora: number) => {
      const valor = Math.exp((k * (ahora - inicio)) / 1000);
      if (valor >= E) {
        motor?.parar();
        if (conSonido.current) sonarExplosion();
        setM(E);
        setFase("boom");
        fin = setTimeout(() => terminar.current(), 1400);
        return;
      }
      motor?.tono(valor);
      if (vuelo.gano && !saltoSonado && valor >= salidaVuelo) {
        saltoSonado = true;
        if (conSonido.current) sonarSalto();
      }
      setM(valor);
      raf = requestAnimationFrame(paso);
    };
    raf = requestAnimationFrame(paso);
    return () => {
      motor?.parar();
      cancelAnimationFrame(raf);
      if (fin) clearTimeout(fin);
    };
  }, [vuelo]);

  const salida = salida_x100 / 100;
  const tope = Math.max(vuelo ? vuelo.explosion_x100 / 100 : 0, salida, 2) * 1.15;
  const altura = (x: number) => 6 + 82 * (Math.log(Math.max(x, 1)) / Math.log(tope));
  const salto = vuelo?.gano && m >= salida;
  const perdio = vuelo && !vuelo.gano && fase === "boom";
  // Tensión: el contador late cada vez más rápido y las estrellas pasan más rápido.
  const latido = Math.max(0.16, 0.8 / Math.sqrt(m));
  const viento = Math.max(0.25, 2.4 / Math.sqrt(m));
  const estilo = { "--latido": `${latido}s`, "--viento": `${viento}s` } as React.CSSProperties;

  return (
    <div className={`cielo ${fase} ${perdio ? "perdio" : ""}`} style={estilo} aria-live="polite">
      <div className="estrellas" />
      <div className="linea-salida" style={{ bottom: `${altura(salida)}%` }}>
        <span>tu salida {mult(salida_x100)}</span>
      </div>

      <div className={`contador ${salto ? "gano" : ""} ${perdio ? "perdio" : ""}`}>
        {fase === "quieto" ? (cargado ? "Listo para despegar" : "x1.00") : `x${m.toFixed(2)}`}
      </div>

      {salto && <div className="aviso-salto">🪂 ¡Saltaste en {mult(salida_x100)}!</div>}
      {perdio && <div className="aviso-boom">Explotó en {mult(vuelo!.explosion_x100)}</div>}

      <div className="cohete" style={{ bottom: `${altura(m)}%` }}>
        {fase === "boom" ? <span className="boom">💥</span> : <SvgCohete encendido={fase === "subiendo" || cargado} />}
      </div>

      <div className="plataforma" />
    </div>
  );
}

function SvgCohete({ encendido }: { encendido: boolean }) {
  return (
    <svg viewBox="0 0 64 110" width="54" height="92" aria-label="cohete">
      {encendido && <path className="llama" d="M24 86 Q32 112 40 86 Z" fill="#ffb02e" />}
      <path d="M32 4 C48 20 50 50 46 82 L18 82 C14 50 16 20 32 4 Z" fill="#e8ecff" stroke="#9aa6ff" strokeWidth="2" />
      <circle cx="32" cy="38" r="8" fill="#5b6cff" stroke="#fff" strokeWidth="3" />
      <path d="M18 62 L6 86 L20 80 Z" fill="#ff5b8a" />
      <path d="M46 62 L58 86 L44 80 Z" fill="#ff5b8a" />
      <rect x="26" y="80" width="12" height="7" rx="2" fill="#9aa6ff" />
    </svg>
  );
}
