import { useState, type ReactNode } from "react";
import { Copy, Database, ExternalLink, Flame, Landmark, Radio, Search, Share2, Trophy, UserRound } from "lucide-react";
import {
  EXPLORADOR,
  SEG_POR_LEDGER,
  corta,
  duracion,
  mult,
  xlm,
  type Config,
  type DatoTtl,
  type Perfil,
  type Puesto,
  type Racha,
  type Resultado,
  type Semana,
  type EventoEnVivo,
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

export function ResultadoVuelo({
  r,
  hashCarga,
  hashDespegue,
  children,
}: {
  r: Resultado;
  hashCarga?: string;
  hashDespegue?: string;
  children?: ReactNode;
}) {
  let titulo: string;
  let texto: ReactNode;
  if (r.evaporado) {
    titulo = "Combustible evaporado";
    texto = "Pasaron los 15 minutos sin despegar y la apuesta quedó en la banca.";
  } else if (r.gano) {
    titulo = `Ganaste ${xlm(r.pago)} XLM`;
    texto = (
      <>
        Saltaste en {mult(r.salida_x100)} y el cohete siguió hasta {mult(r.explosion_x100)}.
        {r.racha > 0 && ` Racha actual de ${r.racha}.`}
      </>
    );
  } else {
    titulo = `Explotó en ${mult(r.explosion_x100)}`;
    texto =
      r.escudo && r.racha > 0 ? (
        <>
          No llegó a tu salida de {mult(r.salida_x100)}, pero el escudo mantuvo tu racha de{" "}
          <strong>{r.racha}</strong>.
        </>
      ) : (
        <>No llegó a tu salida de {mult(r.salida_x100)}. Otra vez será.</>
      );
  }
  return (
    <div className={`resultado ${r.gano ? "gano" : "perdio"}`}>
      <div className="titulo">{titulo}</div>
      <div className="detalle">{texto}</div>
      <div className="acciones">
        {children}
        {!r.evaporado && <Compartir r={r} />}
      </div>
      {!r.evaporado && (hashCarga || hashDespegue) && (
        <details className="verifica">
          <summary>
            <Search size={14} /> Verifica tu vuelo
          </summary>
          <p>
            El punto de explosión ({mult(r.explosion_x100)}) se sorteó y quedó guardado en el contrato en la transacción
            de carga, <strong>antes</strong> de que despegaras. El despegue solo lo reveló.
          </p>
          <ul>
            {hashCarga && (
              <li>
                <a href={`${EXPLORADOR}/tx/${hashCarga}`} target="_blank" rel="noreferrer">
                  Carga de combustible <ExternalLink size={12} />
                </a>
              </li>
            )}
            {hashDespegue && (
              <li>
                <a href={`${EXPLORADOR}/tx/${hashDespegue}`} target="_blank" rel="noreferrer">
                  Despegue <ExternalLink size={12} />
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
    return `Salté en ${mult(r.salida_x100)} en Lumen Rocket y gané ${xlm(r.pago)} XLM (Testnet). El cohete llegó hasta ${mult(r.explosion_x100)}. ¿Te animas?`;
  return `Mi cohete explotó en ${mult(r.explosion_x100)} en Lumen Rocket. ¿Llegas más alto?`;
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
      // El usuario canceló o el navegador no deja. No pasa nada.
    }
  }
  return (
    <>
      <a
        className="boton secundario chico"
        href={`https://x.com/intent/post?text=${encodeURIComponent(texto)}&url=${encodeURIComponent(url)}`}
        target="_blank"
        rel="noreferrer"
      >
        <Share2 size={14} /> Compartir en X
      </a>
      <button className="boton secundario chico" onClick={copiar}>
        <Copy size={14} /> {copiado ? "Copiado" : "Copiar"}
      </button>
    </>
  );
}

// ---------- Racha ----------

export function PanelRacha({ conectado, racha, ledgerAhora }: { conectado: boolean; racha?: Racha; ledgerAhora: number }) {
  const vence = racha && racha.actual > 0 ? (racha.ultimo_ledger + VENTANA_RACHA - ledgerAhora) * SEG_POR_LEDGER : 0;
  return (
    <section className="tarjeta">
      <h2>
        <Flame size={15} /> Tu racha
      </h2>
      {conectado ? (
        <>
          <p className="numero">
            {racha?.actual ?? 0}
            <small>{racha?.actual === 1 ? "vuelo" : "vuelos"}</small>
          </p>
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
      <h2>
        <UserRound size={15} /> Tu récord
      </h2>
      {perfil && perfil.vuelos > 0 ? (
        <>
          <dl className="stats">
            <div>
              <dt>Mejor racha</dt>
              <dd>{perfil.mejor_racha}</dd>
            </div>
            <div>
              <dt>Vuelos</dt>
              <dd>{perfil.vuelos}</dd>
            </div>
            <div>
              <dt>Ganados</dt>
              <dd>{perfil.ganados}</dd>
            </div>
            <div>
              <dt>Evaporados</dt>
              <dd>{perfil.evaporados}</dd>
            </div>
            <div>
              <dt>Escudos usados</dt>
              <dd>{perfil.escudos_usados}</dd>
            </div>
            <div>
              <dt>Apostado</dt>
              <dd>{xlm(perfil.apostado)} XLM</dd>
            </div>
            <div>
              <dt>Cobrado</dt>
              <dd>{xlm(perfil.cobrado)} XLM</dd>
            </div>
          </dl>
          <p className="detalle chico">
            Persistente. Vive {VIDA_PERFIL_DIAS} días desde tu última jugada. Si no vuelves se archiva, no se borra, y se
            restaura al jugar otra vez.
          </p>
        </>
      ) : (
        <p className="detalle">{conectado ? "Todavía no has volado." : "Conecta tu wallet."}</p>
      )}
    </section>
  );
}

// ---------- Ranking por semana, semana pasada e histórico ----------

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
      <h2>
        <Trophy size={15} /> Ranking de rachas
      </h2>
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
              <span className="puesto">{i + 1}</span>
              <span className="quien">
                {corta(p.jugador)}
                {p.jugador === yo && <span className="suave"> (tú)</span>}
              </span>
              <strong>{p.racha}</strong>
            </li>
          ))}
        </ol>
      ) : (
        <p className="detalle">Nadie todavía. Puedes ser el primero.</p>
      )}
      <p className="detalle chico">
        {pestana === "semana" && semana && `Temporal. La semana cierra en ${duracion(finSemana)}.`}
        {pestana === "pasada" && pasada && `Temporal. Se borra sola en ${duracion(finPasada)}.`}
        {pestana === "historico" && "Instancia. Vive con el contrato."}
      </p>
    </section>
  );
}

// ---------- En vivo ----------

export function PanelEnVivo({ eventos, ultimos, yo }: { eventos: EventoEnVivo[]; ultimos: number[]; yo?: string }) {
  return (
    <section className="tarjeta">
      <h2>
        <Radio size={15} /> En vivo <span className="vivo" />
      </h2>
      {ultimos.length > 0 && (
        <div className="ultimos">
          {ultimos.map((u, i) => (
            <span key={i} className={`vuelo ${u < 200 ? "bajo" : u >= 1000 ? "alto" : "medio"}`}>
              {mult(u)}
            </span>
          ))}
        </div>
      )}
      {eventos.length ? (
        <ul className="en-vivo">
          {eventos.slice(0, 8).map((v) =>
            v.tipo === "ganancia" ? (
              <li key={v.id} className="tesoreria">
                <a href={`${EXPLORADOR}/tx/${v.hash}`} target="_blank" rel="noreferrer">
                  Tesorería
                </a>
                <span className="resultado-vivo">+{xlm(v.monto)} XLM de ganancia</span>
              </li>
            ) : (
              <li key={v.id}>
                <a href={`${EXPLORADOR}/tx/${v.hash}`} target="_blank" rel="noreferrer">
                  {v.jugador === yo ? "Tú" : corta(v.jugador)}
                </a>
                <span className="resultado-vivo">
                  {v.evaporado ? (
                    <span className="suave">evaporado</span>
                  ) : v.gano ? (
                    <span className="verde">
                      +{xlm(v.pago)} XLM en {mult(v.salida_x100)}
                    </span>
                  ) : (
                    <span className="rojo">
                      explotó en {mult(v.explosion_x100)}
                      {v.escudo && " · escudo"}
                    </span>
                  )}
                </span>
              </li>
            ),
          )}
        </ul>
      ) : (
        <p className="detalle">Todavía no despegó ningún cohete.</p>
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
          <span className="paso">1</span>
          <span>
            <strong>Conecta</strong> tu wallet en Testnet. ¿Sin fondos? Friendbot te da XLM de prueba.
          </span>
        </li>
        <li>
          <span className="paso">2</span>
          <span>
            <strong>Carga combustible</strong>, elige la apuesta y en qué multiplicador saltar.
          </span>
        </li>
        <li>
          <span className="paso">3</span>
          <span>
            <strong>Despega</strong> antes de 15 minutos. Si el cohete pasa tu multiplicador, ganas.
          </span>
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

// ---------- TTL en la red ----------

const DIA = 17_280;
const DATOS: {
  id: DatoTtl;
  nombre: string;
  tipo: "Temporal" | "Persistente" | "Instancia";
  vidaMax: number;
  vacio: string;
  archivado?: string;
}[] = [
  // Persistente: la red le da su mínimo para persistentes. Si nadie despega, se archiva
  // y la próxima carga lo cierra como evaporado.
  {
    id: "lanzamiento",
    nombre: "Combustible",
    tipo: "Persistente",
    vidaMax: 30 * DIA,
    vacio: "Sin carga, no ocupa la red.",
    archivado: "Tu próxima carga lo cierra como evaporado.",
  },
  { id: "escudo", nombre: "Uso del escudo", tipo: "Temporal", vidaMax: DIA + 720, vacio: "Sin registro, escudo disponible." },
  { id: "racha", nombre: "Racha", tipo: "Temporal", vidaMax: DIA + 720, vacio: "Sin racha activa." },
  { id: "semana", nombre: "Ranking semanal", tipo: "Temporal", vidaMax: 14 * DIA + 720, vacio: "Nadie jugó esta semana." },
  { id: "perfil", nombre: "Tu récord", tipo: "Persistente", vidaMax: 30 * DIA, vacio: "Todavía no has volado." },
  { id: "instancia", nombre: "Contrato y Top 10", tipo: "Instancia", vidaMax: 30 * DIA, vacio: "—" },
];

export function PanelTtlRed({
  ttls,
  ledgerAhora,
  conectado,
}: {
  ttls: Partial<Record<DatoTtl, number | null>>;
  ledgerAhora: number;
  conectado: boolean;
}) {
  const visibles = DATOS.filter((d) => d.id in ttls);
  return (
    <section className="tarjeta ttl-red">
      <h2>
        <Database size={15} /> TTL en la red, en vivo
      </h2>
      <p className="detalle">
        Cuánto le queda a cada dato antes de que la red lo borre (temporal) o lo archive (persistente). Se lee con{" "}
        <code>getLedgerEntries</code> y el contrato igual verifica sus propios vencimientos.
      </p>
      <div className="celdas-ttl">
        {visibles.map((d) => {
          const hasta = ttls[d.id];
          // Un persistente vencido queda archivado y la próxima jugada lo restaura sola.
          const archivado = !!hasta && hasta < ledgerAhora && d.tipo === "Persistente";
          const vivo = !!hasta && hasta >= ledgerAhora;
          const restante = vivo ? (hasta - ledgerAhora) * SEG_POR_LEDGER : 0;
          const pct = vivo ? Math.max(2, Math.min(100, ((hasta - ledgerAhora) / d.vidaMax) * 100)) : 0;
          return (
            <div key={d.id} className={`celda-ttl ${vivo ? "" : "vacia"}`}>
              <div className="celda-cabeza">
                <span>{d.nombre}</span>
                <span className={`tipo ${d.tipo.toLowerCase()}`}>{d.tipo}</span>
              </div>
              <strong>{vivo ? duracion(restante) : archivado ? "Archivado" : "No existe"}</strong>
              <div className="ttl-barra">
                <div className="ttl-relleno verde" style={{ width: `${pct}%` }} />
              </div>
              <small>
                {vivo
                  ? `Vive hasta el ledger ${hasta.toLocaleString("es")}`
                  : archivado
                    ? (d.archivado ?? "Tu próximo vuelo lo restaura en la misma firma.")
                    : d.vacio}
              </small>
            </div>
          );
        })}
      </div>
      {!conectado && <p className="detalle chico">Conecta tu wallet para ver también tus datos.</p>}
    </section>
  );
}

// ---------- Reglas de la casa ----------

export function PanelCasa({
  config,
  banca,
  comprometido,
  ganancia,
}: {
  config?: Config;
  banca?: bigint;
  comprometido: bigint;
  ganancia?: bigint;
}) {
  if (!config) return null;
  const { reserva, ventaja_pct } = config.reglas;
  const cobertura = banca !== undefined && reserva > 0n ? Number((banca * 1000n) / reserva) / 10 : 100;
  return (
    <section className="tarjeta">
      <h2>
        <Landmark size={15} /> Reglas de la casa
      </h2>
      <dl className="stats">
        <div>
          <dt>Ventaja</dt>
          <dd>{ventaja_pct} %</dd>
        </div>
        <div>
          <dt>Retorno</dt>
          <dd>{100 - ventaja_pct} %</dd>
        </div>
        <div>
          <dt>Banca</dt>
          <dd>{banca !== undefined ? `${xlm(banca, 0)} XLM` : "—"}</dd>
        </div>
        <div>
          <dt>Ganancia</dt>
          <dd>{ganancia !== undefined ? `${xlm(ganancia, ganancia % 10_000_000n === 0n ? 0 : 2)} XLM` : "—"}</dd>
        </div>
      </dl>
      <div className="ttl">
        <div className="ttl-titulo">
          <span>Reserva para premios</span>
          <strong>{Math.min(cobertura, 999).toFixed(0)} %</strong>
        </div>
        <div className="ttl-barra">
          <div className={`ttl-relleno ${cobertura >= 100 ? "verde" : "amarillo"}`} style={{ width: `${Math.min(100, cobertura)}%` }} />
        </div>
      </div>
      <p className="detalle chico">
        Lo que se pierde rellena primero la banca hasta {xlm(reserva, 0)} XLM y el resto va a la{" "}
        <a href={`${EXPLORADOR}/account/${config.tesoreria}`} target="_blank" rel="noreferrer">
          tesorería de Lumen
        </a>
        . Todo queda escrito en el contrato.
        {comprometido > 0n &&
          ` Hay ${xlm(comprometido)} XLM reservados para premios de vuelos sin cerrar: no se pueden retirar ni cuentan para el tope de apuesta.`}
      </p>
    </section>
  );
}
