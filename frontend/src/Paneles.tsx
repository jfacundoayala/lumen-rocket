import { useState } from "react";
import {
  EXPLORADOR,
  SEG_POR_LEDGER,
  corta,
  duracion,
  mult,
  xlm,
  type Perfil,
  type Puesto,
  type Racha,
  type Resultado,
  type Semana,
  type VueloEnVivo,
} from "./stellar";

export const VENTANA_RACHA = 17_280; // ledgers (24 h), igual que en el contrato
const VIDA_PERFIL_DIAS = 30;

// ---------- Barra de TTL ----------

export function BarraTtl({
  titulo,
  restante,
  total,
  urgente,
}: {
  titulo: string;
  restante: number;
  total: number;
  urgente?: boolean;
}) {
  const pct = Math.max(0, Math.min(100, (restante / total) * 100));
  const nivel = pct < 20 ? "rojo" : pct < 50 ? "amarillo" : "verde";
  return (
    <div className={`ttl ${urgente ? "urgente" : ""}`}>
      <div className="ttl-titulo">
        <span>{titulo}</span>
        <strong>{restante > 0 ? duracion(restante) : "vencido"}</strong>
      </div>
      <div className="ttl-barra">
        <div className={`ttl-relleno ${nivel}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

// ---------- Resultado del vuelo + verificación ----------

export function ResultadoVuelo({ r, hashCarga, hashDespegue }: { r: Resultado; hashCarga?: string; hashDespegue?: string }) {
  let texto;
  if (r.evaporado) {
    texto = <>💨 El combustible se evaporó antes de despegar. La apuesta quedó en la banca.</>;
  } else if (r.gano) {
    texto = (
      <>
        🎉 ¡Ganaste <strong>{xlm(r.pago)} XLM</strong>! Saltaste en {mult(r.salida_x100)} y el cohete explotó en{" "}
        {mult(r.explosion_x100)}.{r.racha > 0 && ` Racha: ${r.racha} 🔥`}
      </>
    );
  } else {
    texto = (
      <>
        💥 El cohete explotó en {mult(r.explosion_x100)}, antes de tu salida {mult(r.salida_x100)}.
        {r.reembolso > 0n ? (
          <>
            {" "}
            🛡️ Tu escudo te devolvió <strong>{xlm(r.reembolso)} XLM</strong>.
          </>
        ) : (
          " ¡Otra vez será!"
        )}
      </>
    );
  }
  return (
    <div className={`resultado ${r.gano ? "gano" : "perdio"}`}>
      <div>{texto}</div>
      {!r.evaporado && <Compartir r={r} />}
      {!r.evaporado && (hashCarga || hashDespegue) && (
        <details className="verifica">
          <summary>🔍 Verifica tu vuelo</summary>
          <p>
            El punto de explosión ({mult(r.explosion_x100)}) se sorteó y quedó guardado en el contrato en la transacción
            de carga, <strong>antes</strong> de que despegaras. Al despegar solo se reveló.
          </p>
          <ul>
            {hashCarga && (
              <li>
                <a href={`${EXPLORADOR}/tx/${hashCarga}`} target="_blank" rel="noreferrer">
                  1. Carga de combustible ↗
                </a>
              </li>
            )}
            {hashDespegue && (
              <li>
                <a href={`${EXPLORADOR}/tx/${hashDespegue}`} target="_blank" rel="noreferrer">
                  2. Despegue ↗
                </a>
              </li>
            )}
          </ul>
        </details>
      )}
    </div>
  );
}

// ---------- Compartir ----------

function textoCompartir(r: Resultado): string {
  if (r.gano)
    return `🚀 Salté en ${mult(r.salida_x100)} en Lumen Rocket y gané ${xlm(r.pago)} XLM (Testnet). El cohete llegó hasta ${mult(r.explosion_x100)}. ¿Te animas?`;
  return `💥 Mi cohete explotó en ${mult(r.explosion_x100)} en Lumen Rocket. ¿Llegas más alto que yo?`;
}

function Compartir({ r }: { r: Resultado }) {
  const [copiado, setCopiado] = useState(false);
  const url = window.location.origin + import.meta.env.BASE_URL;
  const texto = textoCompartir(r);
  async function copiar() {
    try {
      if (navigator.share) {
        await navigator.share({ title: "Lumen Rocket", text: texto, url });
        return;
      }
      await navigator.clipboard.writeText(`${texto} ${url}`);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      // El usuario canceló o el navegador no deja: no pasa nada.
    }
  }
  return (
    <div className="compartir">
      <a
        className="boton secundario chico"
        href={`https://x.com/intent/post?text=${encodeURIComponent(texto)}&url=${encodeURIComponent(url)}`}
        target="_blank"
        rel="noreferrer"
      >
        Compartir en X
      </a>
      <button className="boton secundario chico" onClick={copiar}>
        {copiado ? "¡Copiado!" : "Copiar / compartir"}
      </button>
    </div>
  );
}

// ---------- Racha ----------

export function PanelRacha({ conectado, racha, ledgerAhora }: { conectado: boolean; racha?: Racha; ledgerAhora: number }) {
  const vence = racha && racha.actual > 0 ? (racha.ultimo_ledger + VENTANA_RACHA - ledgerAhora) * SEG_POR_LEDGER : 0;
  return (
    <section className="tarjeta">
      <h2>🔥 Tu racha</h2>
      {conectado ? (
        <>
          <p className="numero">{racha?.actual ?? 0}</p>
          <p className="detalle">Vuelos ganados seguidos con salida x2 o más.</p>
          {racha && racha.actual > 0 && (
            <BarraTtl titulo="Se apaga si no juegas" restante={vence} total={VENTANA_RACHA * SEG_POR_LEDGER} />
          )}
        </>
      ) : (
        <p className="detalle">Conecta tu wallet para ver tu racha.</p>
      )}
    </section>
  );
}

// ---------- Récord ----------

export function PanelRecord({ conectado, perfil }: { conectado: boolean; perfil?: Perfil }) {
  return (
    <section className="tarjeta">
      <h2>🏅 Tu récord</h2>
      {perfil && perfil.vuelos > 0 ? (
        <>
          <dl className="stats">
            <dt>Mejor racha</dt>
            <dd>{perfil.mejor_racha}</dd>
            <dt>Vuelos</dt>
            <dd>{perfil.vuelos}</dd>
            <dt>Ganados</dt>
            <dd>{perfil.ganados}</dd>
            <dt>Evaporados</dt>
            <dd>{perfil.evaporados}</dd>
            <dt>Escudos usados</dt>
            <dd>{perfil.escudos_usados}</dd>
            <dt>Apostado</dt>
            <dd>{xlm(perfil.apostado)} XLM</dd>
            <dt>Cobrado</dt>
            <dd>{xlm(perfil.cobrado)} XLM</dd>
          </dl>
          <p className="detalle chico">
            Almacenamiento persistente: vive {VIDA_PERFIL_DIAS} días desde tu última jugada. Si no vuelves, se archiva
            (no se borra) y se restaura solo cuando juegas otra vez.
          </p>
        </>
      ) : (
        <p className="detalle">{conectado ? "Todavía no has volado." : "Conecta tu wallet."}</p>
      )}
    </section>
  );
}

// ---------- Ranking: semana / semana pasada / histórico ----------

type Pestana = "semana" | "pasada" | "historico";

export function PanelRanking({
  semana,
  pasada,
  historico,
  yo,
  ledgerAhora,
}: {
  semana?: Semana;
  pasada?: Semana;
  historico: Puesto[];
  yo?: string;
  ledgerAhora: number;
}) {
  const [pestana, setPestana] = useState<Pestana>("semana");
  const lista = pestana === "semana" ? semana?.top : pestana === "pasada" ? pasada?.top : historico;
  const finSemana = semana ? (semana.termina_en - ledgerAhora) * SEG_POR_LEDGER : 0;
  const finPasada = pasada ? (pasada.termina_en + 7 * VENTANA_RACHA - ledgerAhora) * SEG_POR_LEDGER : 0;
  return (
    <section className="tarjeta">
      <h2>🏆 Ranking de rachas</h2>
      <div className="pestanas" role="tablist">
        <button className={pestana === "semana" ? "activa" : ""} onClick={() => setPestana("semana")}>
          Esta semana
        </button>
        <button className={pestana === "pasada" ? "activa" : ""} onClick={() => setPestana("pasada")}>
          Semana pasada
        </button>
        <button className={pestana === "historico" ? "activa" : ""} onClick={() => setPestana("historico")}>
          Histórico
        </button>
      </div>
      {lista && lista.length ? (
        <ol className="top">
          {lista.map((p, i) => (
            <li key={p.jugador} className={p.jugador === yo ? "yo" : ""}>
              <span>
                {["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`} {corta(p.jugador)}
                {p.jugador === yo && " (tú)"}
              </span>
              <strong>{p.racha}</strong>
            </li>
          ))}
        </ol>
      ) : (
        <p className="detalle">Nadie todavía. ¡Puedes ser el primero!</p>
      )}
      <p className="detalle chico">
        {pestana === "semana" && semana && `Almacenamiento temporal. La semana termina en ${duracion(finSemana)}.`}
        {pestana === "pasada" && pasada && `Almacenamiento temporal: se borra solo en ${duracion(finPasada)}.`}
        {pestana === "historico" && "Almacenamiento de instancia: vive con el contrato."}
      </p>
    </section>
  );
}

// ---------- En vivo ----------

export function PanelEnVivo({ vuelos, ultimos, yo }: { vuelos: VueloEnVivo[]; ultimos: number[]; yo?: string }) {
  return (
    <section className="tarjeta">
      <h2>📡 En vivo</h2>
      {ultimos.length > 0 && (
        <div className="ultimos">
          {ultimos.map((u, i) => (
            <span key={i} className={`vuelo ${u < 200 ? "bajo" : u >= 1000 ? "alto" : "medio"}`}>
              {mult(u)}
            </span>
          ))}
        </div>
      )}
      {vuelos.length ? (
        <ul className="en-vivo">
          {vuelos.slice(0, 8).map((v) => (
            <li key={v.id}>
              <a href={`${EXPLORADOR}/tx/${v.hash}`} target="_blank" rel="noreferrer">
                {v.jugador === yo ? "Tú" : corta(v.jugador)}
              </a>{" "}
              {v.evaporado ? (
                <span className="suave">dejó evaporar su combustible 💨</span>
              ) : v.gano ? (
                <span className="verde">
                  saltó en {mult(v.salida_x100)} y ganó {xlm(v.pago)} XLM
                </span>
              ) : (
                <span className="rojo">
                  explotó en {mult(v.explosion_x100)} {v.reembolso > 0n && "🛡️"}
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="detalle">Todavía no despegó ningún cohete hoy.</p>
      )}
    </section>
  );
}

// ---------- Guía rápida (onboarding) ----------

export function GuiaRapida() {
  const [cerrada, setCerrada] = useState(() => localStorage.getItem("lr:guia") === "1");
  if (cerrada) return null;
  return (
    <section className="guia">
      <ol>
        <li>
          <strong>1. Conecta</strong> tu wallet en <em>Testnet</em> (Freighter, xBull, Lobstr…). ¿Sin fondos? Friendbot
          te regala XLM de prueba.
        </li>
        <li>
          <strong>2. Carga combustible:</strong> elige tu apuesta y en qué multiplicador saltar.
        </li>
        <li>
          <strong>3. Despega</strong> antes de 15 minutos. Si el cohete pasa tu multiplicador, ganas.
        </li>
      </ol>
      <button
        className="boton secundario"
        onClick={() => {
          localStorage.setItem("lr:guia", "1");
          setCerrada(true);
        }}
      >
        Entendido
      </button>
    </section>
  );
}
