import { Flame, Lock, Medal, Orbit, Rocket, Satellite, Shield, Sparkles, Target, TrendingUp, Zap, type LucideIcon } from "lucide-react";
import type { Perfil, Resultado } from "./stellar";

/**
 * Logros del jugador. La mayoría salen del récord guardado en el contrato;
 * los de "saltar alto" se recuerdan en este navegador.
 */
export type Logro = { id: string; icono: LucideIcon; nombre: string; detalle: string };

export const LOGROS: Logro[] = [
  { id: "primer", icono: Rocket, nombre: "Primer despegue", detalle: "Completa tu primer vuelo." },
  { id: "ganador", icono: Target, nombre: "Buen ojo", detalle: "Gana tu primer vuelo." },
  { id: "racha3", icono: Flame, nombre: "En racha", detalle: "Racha de 3 vuelos (x2 o más)." },
  { id: "racha5", icono: Zap, nombre: "Imparable", detalle: "Racha de 5 vuelos (x2 o más)." },
  { id: "escudo", icono: Shield, nombre: "Escudo arriba", detalle: "Usa tu escudo diario." },
  { id: "x10", icono: Sparkles, nombre: "Hasta las estrellas", detalle: "Gana saltando en x10 o más." },
  { id: "x50", icono: Orbit, nombre: "Órbita lejana", detalle: "Gana saltando en x50." },
  { id: "veterano", icono: Satellite, nombre: "Piloto veterano", detalle: "Completa 10 vuelos." },
  { id: "ganancia", icono: TrendingUp, nombre: "En verde", detalle: "Cobra más de lo que apostaste en total." },
];

const clave = (dir: string) => `lr:logros:${dir}`;

function locales(dir: string): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(clave(dir)) ?? "[]"));
  } catch {
    return new Set();
  }
}

/** Guarda los logros que no salen del contrato (saltar en x10 / x50). */
export function registrarVuelo(dir: string, r: Resultado) {
  if (!r.gano) return;
  const s = locales(dir);
  if (r.salida_x100 >= 1000) s.add("x10");
  if (r.salida_x100 >= 5000) s.add("x50");
  localStorage.setItem(clave(dir), JSON.stringify([...s]));
}

export function logrosDe(dir: string | undefined, p: Perfil | undefined): Set<string> {
  const s = dir ? locales(dir) : new Set<string>();
  if (!p) return s;
  if (p.vuelos >= 1) s.add("primer");
  if (p.ganados >= 1) s.add("ganador");
  if (p.mejor_racha >= 3) s.add("racha3");
  if (p.mejor_racha >= 5) s.add("racha5");
  if (p.escudos_usados >= 1) s.add("escudo");
  if (p.vuelos >= 10) s.add("veterano");
  if (p.vuelos > 0 && p.cobrado > p.apostado) s.add("ganancia");
  return s;
}

export function PanelLogros({ obtenidos }: { obtenidos: Set<string> }) {
  return (
    <section className="tarjeta">
      <h2>
        <Medal size={15} /> Logros <span className="suave">{obtenidos.size}/{LOGROS.length}</span>
      </h2>
      <div className="logros">
        {LOGROS.map((l) => {
          const ok = obtenidos.has(l.id);
          const Icono = ok ? l.icono : Lock;
          return (
            <div key={l.id} className={`logro ${ok ? "ok" : ""}`} title={`${l.nombre}: ${l.detalle}`}>
              <Icono size={20} strokeWidth={ok ? 2.2 : 1.6} />
              <span className="nombre">{l.nombre}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
