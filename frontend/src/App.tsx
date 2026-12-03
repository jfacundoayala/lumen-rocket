import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Cohete, type Vuelo } from "./Cohete";
import {
  CONTRACT_ID,
  EXPLORADOR,
  SEG_POR_LEDGER,
  STROOPS,
  accion,
  conectar,
  corta,
  desconectar,
  duracion,
  iniciarWallet,
  lectura,
  mensajeDeError,
  mult,
  xlm,
  type Config,
  type Lanzamiento,
  type Perfil,
  type Puesto,
  type Racha,
  type Resultado,
} from "./stellar";

const SALIDAS = [150, 200, 300, 500, 1000];
const VENTANA_LANZAMIENTO = 180; // ledgers (15 min), igual que en el contrato
const VENTANA_RACHA = 17_280; // ledgers (24 h)
const VIDA_PERFIL_DIAS = 30;

type Fase = "libre" | "cargando" | "despegando" | "volando";

export default function App() {
  const [direccion, setDireccion] = useState<string>();
  const [fase, setFase] = useState<Fase>("libre");
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");

  // Estado global del contrato
  const [config, setConfig] = useState<Config>();
  const [top, setTop] = useState<Puesto[]>([]);
  const [ultimos, setUltimos] = useState<number[]>([]);
  const [maximos, setMaximos] = useState<Record<number, bigint>>({});
  // Ledger actual + reloj local para interpolar entre lecturas
  const [ledger, setLedger] = useState<{ seq: number; en: number }>({ seq: 0, en: Date.now() });
  const [ahora, setAhora] = useState(Date.now());

  // Estado del jugador
  const [saldo, setSaldo] = useState<bigint | null>(null);
  const [lanzamiento, setLanzamiento] = useState<Lanzamiento | null>(null);
  const [racha, setRacha] = useState<Racha>();
  const [perfil, setPerfil] = useState<Perfil>();

  // Formulario
  const [apuestaTxt, setApuestaTxt] = useState("1");
  const [salida, setSalida] = useState(200);

  // Vuelo en pantalla
  const [vuelo, setVuelo] = useState<Vuelo | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [ultimoHash, setUltimoHash] = useState("");
  // El resultado se guarda aquí mientras corre la animación.
  const pendiente = useRef<Resultado | null>(null);

  const ledgerAhora = ledger.seq + Math.floor((ahora - ledger.en) / 1000 / SEG_POR_LEDGER);

  // ---------- Carga de datos ----------

  const refrescarGlobal = useCallback(async () => {
    if (!CONTRACT_ID) return;
    try {
      const [c, t, u, seq, ...maxs] = await Promise.all([
        lectura.config(),
        lectura.top10(),
        lectura.ultimos(),
        lectura.ledger(),
        ...SALIDAS.map((s) => lectura.apuestaMax(s)),
      ]);
      setConfig(c);
      setTop(t);
      setUltimos(u);
      setLedger({ seq, en: Date.now() });
      setMaximos(Object.fromEntries(SALIDAS.map((s, i) => [s, maxs[i]])));
    } catch (e) {
      setError(mensajeDeError(e));
    }
  }, []);

  const refrescarJugador = useCallback(async (quien?: string) => {
    if (!quien || !CONTRACT_ID) return;
    const [s, l, r, p] = await Promise.all([
      lectura.saldoXlm(quien).catch(() => null),
      lectura.lanzamiento(quien),
      lectura.racha(quien),
      lectura.perfil(quien),
    ]);
    setSaldo(s);
    setLanzamiento(l);
    setRacha(r);
    setPerfil(p);
    if (l) setSalida(l.salida_x100);
  }, []);

  useEffect(() => iniciarWallet(setDireccion), []);

  useEffect(() => {
    refrescarGlobal();
    const id = setInterval(refrescarGlobal, 20_000);
    return () => clearInterval(id);
  }, [refrescarGlobal]);

  useEffect(() => {
    refrescarJugador(direccion).catch((e) => setError(mensajeDeError(e)));
  }, [direccion, refrescarJugador]);

  useEffect(() => {
    const id = setInterval(() => setAhora(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // ---------- Acciones ----------

  async function onConectar() {
    setError("");
    try {
      setDireccion(await conectar());
    } catch (e) {
      setError(mensajeDeError(e));
    }
  }

  async function onDesconectar() {
    await desconectar();
    setDireccion(undefined);
    setSaldo(null);
    setLanzamiento(null);
    setRacha(undefined);
    setPerfil(undefined);
  }

  const apuesta = useMemo(() => aStroops(apuestaTxt), [apuestaTxt]);
  const maxSalida = maximos[salida];
  const problemaApuesta = (() => {
    if (apuesta === null) return "Escribe una apuesta válida.";
    if (config && apuesta < config.apuesta_min) return `La apuesta mínima es ${xlm(config.apuesta_min, 0)} XLM.`;
    if (maxSalida !== undefined && apuesta > maxSalida)
      return `Con ${mult(salida)} la apuesta máxima ahora es ${xlm(maxSalida)} XLM.`;
    if (saldo !== null && apuesta > saldo) return "No te alcanza el saldo.";
    return "";
  })();

  async function onCargar() {
    if (!direccion || apuesta === null || problemaApuesta) return;
    setError("");
    setAviso("");
    setResultado(null);
    setVuelo(null);
    setFase("cargando");
    try {
      const { hash } = await accion.cargar(direccion, apuesta, salida);
      setUltimoHash(hash);
      setAviso("⛽ Combustible cargado. Tienes 15 minutos para despegar.");
      await Promise.all([refrescarJugador(direccion), refrescarGlobal()]);
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setFase("libre");
    }
  }

  async function onDespegar() {
    if (!direccion) return;
    setError("");
    setAviso("");
    setFase("despegando");
    try {
      const { valor, hash } = await accion.despegar(direccion);
      setUltimoHash(hash);
      if (valor.evaporado) {
        setResultado(valor);
        setFase("libre");
        await Promise.all([refrescarJugador(direccion), refrescarGlobal()]);
        return;
      }
      setResultado(null);
      setVuelo({ explosion_x100: valor.explosion_x100, salida_x100: valor.salida_x100, gano: valor.gano });
      setFase("volando");
      // El resultado se muestra cuando termina la animación (alTerminarVuelo).
      pendiente.current = valor;
    } catch (e) {
      setError(mensajeDeError(e));
      setFase("libre");
    }
  }

  async function alTerminarVuelo() {
    setResultado(pendiente.current);
    setFase("libre");
    await Promise.all([refrescarJugador(direccion), refrescarGlobal()]);
  }

  // ---------- TTL a la vista ----------

  const restanteLanzamiento = lanzamiento ? (lanzamiento.vence_en - ledgerAhora) * SEG_POR_LEDGER : 0;
  const evaporado = lanzamiento !== null && restanteLanzamiento < 0;
  const rachaVence = racha && racha.actual > 0 ? (racha.ultimo_ledger + VENTANA_RACHA - ledgerAhora) * SEG_POR_LEDGER : 0;

  const salidaVisible = lanzamiento?.salida_x100 ?? salida;
  const ocupado = fase !== "libre";

  return (
    <div className="pagina">
      <header className="cabecera">
        <div className="marca">
          <span className="logo">🚀</span>
          <div>
            <h1>Lumen Rocket</h1>
            <p>Carga combustible, elige cuándo saltar y despega antes de que explote.</p>
          </div>
        </div>
        <div className="wallet">
          {direccion ? (
            <>
              <span className="chip">
                {corta(direccion)} · {saldo === null ? "sin fondos" : `${xlm(saldo)} XLM`}
              </span>
              <button className="boton secundario" onClick={onDesconectar} disabled={ocupado}>
                Salir
              </button>
            </>
          ) : (
            <button className="boton" onClick={onConectar}>
              Conectar wallet
            </button>
          )}
        </div>
      </header>

      {!CONTRACT_ID && <div className="alerta">El contrato todavía no está configurado en este sitio.</div>}
      {direccion && saldo === null && (
        <div className="alerta">
          Tu cuenta no tiene fondos en Testnet.{" "}
          <a href={`https://friendbot.stellar.org/?addr=${direccion}`} target="_blank" rel="noreferrer">
            Fondéala gratis con Friendbot
          </a>{" "}
          y recarga la página.
        </div>
      )}

      <main className="grilla">
        <section className="tarjeta juego">
          <Cohete vuelo={vuelo} salida_x100={salidaVisible} cargado={!!lanzamiento && !evaporado} alTerminar={alTerminarVuelo} />

          {resultado && <ResultadoVuelo r={resultado} />}
          {aviso && !resultado && <div className="aviso">{aviso}</div>}
          {error && <div className="error">{error}</div>}

          {!lanzamiento ? (
            <div className="controles">
              <label className="campo">
                <span>Apuesta (XLM)</span>
                <input
                  inputMode="decimal"
                  value={apuestaTxt}
                  onChange={(e) => setApuestaTxt(e.target.value)}
                  disabled={ocupado}
                />
              </label>
              <div className="campo">
                <span>¿En qué multiplicador saltas?</span>
                <div className="salidas">
                  {SALIDAS.map((s) => (
                    <button
                      key={s}
                      className={`salida ${s === salida ? "activa" : ""}`}
                      onClick={() => setSalida(s)}
                      disabled={ocupado}
                    >
                      <strong>{mult(s).replace(".00", "")}</strong>
                      <small>{(9700 / s).toFixed(1)} %</small>
                    </button>
                  ))}
                </div>
              </div>
              <p className="detalle">
                Si el cohete llega a {mult(salida)} cobras{" "}
                <strong>{apuesta !== null ? xlm((apuesta * BigInt(salida)) / 100n) : "—"} XLM</strong>. Chance de
                llegar: {(9700 / salida).toFixed(1)} %.
              </p>
              {problemaApuesta && direccion && <p className="detalle rojo">{problemaApuesta}</p>}
              <button
                className="boton grande"
                onClick={direccion ? onCargar : onConectar}
                disabled={ocupado || (!!direccion && (!!problemaApuesta || !CONTRACT_ID))}
              >
                {fase === "cargando" ? "Firmando…" : direccion ? "⛽ Cargar combustible" : "Conecta tu wallet para jugar"}
              </button>
            </div>
          ) : (
            <div className="controles">
              <p className="detalle">
                Cargaste <strong>{xlm(lanzamiento.apuesta)} XLM</strong> con salida{" "}
                <strong>{mult(lanzamiento.salida_x100)}</strong>. El punto de explosión ya está sorteado y guardado en
                secreto.
              </p>
              <BarraTtl
                titulo={evaporado ? "El combustible se evaporó" : "Combustible (almacenamiento temporal)"}
                restante={restanteLanzamiento}
                total={VENTANA_LANZAMIENTO * SEG_POR_LEDGER}
                urgente
              />
              <button className="boton grande despegar" onClick={onDespegar} disabled={ocupado}>
                {fase === "despegando"
                  ? "Firmando…"
                  : fase === "volando"
                    ? "Volando…"
                    : evaporado
                      ? "Cerrar lanzamiento evaporado"
                      : "🚀 ¡Despegar!"}
              </button>
            </div>
          )}

          {ultimoHash && (
            <a className="enlace-tx" href={`${EXPLORADOR}/tx/${ultimoHash}`} target="_blank" rel="noreferrer">
              Ver última transacción ↗
            </a>
          )}
        </section>

        <aside className="lateral">
          <section className="tarjeta">
            <h2>🔥 Tu racha</h2>
            {direccion ? (
              <>
                <p className="numero">{racha?.actual ?? 0}</p>
                <p className="detalle">Vuelos ganados seguidos con salida x2 o más.</p>
                {racha && racha.actual > 0 && (
                  <BarraTtl titulo="Se apaga si no juegas" restante={rachaVence} total={VENTANA_RACHA * SEG_POR_LEDGER} />
                )}
              </>
            ) : (
              <p className="detalle">Conecta tu wallet para ver tu racha.</p>
            )}
          </section>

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
                  <dt>Apostado</dt>
                  <dd>{xlm(perfil.apostado)} XLM</dd>
                  <dt>Cobrado</dt>
                  <dd>{xlm(perfil.cobrado)} XLM</dd>
                </dl>
                <p className="detalle chico">
                  Almacenamiento persistente: vive {VIDA_PERFIL_DIAS} días desde tu última jugada. Si no vuelves, se
                  archiva (no se borra) y se restaura solo cuando juegas otra vez.
                </p>
              </>
            ) : (
              <p className="detalle">{direccion ? "Todavía no volaste." : "Conecta tu wallet."}</p>
            )}
          </section>

          <section className="tarjeta">
            <h2>🏆 Top 10 rachas</h2>
            {top.length ? (
              <ol className="top">
                {top.map((p, i) => (
                  <li key={p.jugador} className={p.jugador === direccion ? "yo" : ""}>
                    <span>
                      {i + 1}. {corta(p.jugador)}
                      {p.jugador === direccion && " (tú)"}
                    </span>
                    <strong>{p.racha}</strong>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="detalle">Nadie todavía. ¡Puedes ser el primero!</p>
            )}
          </section>

          <section className="tarjeta">
            <h2>📡 Últimos vuelos</h2>
            {ultimos.length ? (
              <div className="ultimos">
                {ultimos.map((u, i) => (
                  <span key={i} className={`vuelo ${u < 200 ? "bajo" : u >= 1000 ? "alto" : "medio"}`}>
                    {mult(u)}
                  </span>
                ))}
              </div>
            ) : (
              <p className="detalle">Todavía no despegó ningún cohete.</p>
            )}
          </section>
        </aside>
      </main>

      <section className="tarjeta ayuda">
        <h2>Cómo se juega</h2>
        <ol>
          <li>
            <strong>Carga combustible:</strong> apuesta XLM de Testnet y elige en qué multiplicador saltar (x1.5, x2,
            x3, x5 o x10). El contrato sortea en secreto dónde explota el cohete.
          </li>
          <li>
            <strong>Despega:</strong> si el cohete llega a tu multiplicador antes de explotar, cobras apuesta ×
            multiplicador. Si explota antes, pierdes la apuesta.
          </li>
          <li>
            <strong>Tienes 15 minutos</strong> para despegar. Si no, el combustible se evapora y la apuesta queda en la
            banca.
          </li>
        </ol>
        <h2>El TTL en este juego</h2>
        <ul>
          <li>
            <strong>Combustible</strong> (temporal): dura 15 minutos y luego se borra solo de la red.
          </li>
          <li>
            <strong>Racha</strong> (temporal): se apaga si pasan 24 h sin jugar. Cada vuelo la renueva.
          </li>
          <li>
            <strong>Récord</strong> (persistente): se extiende 30 días cada vez que juegas. Si dejas de jugar, se
            archiva y vuelve cuando regresas.
          </li>
          <li>
            <strong>Top 10, últimos vuelos y configuración</strong> (instancia): viven con el contrato y se extienden en
            cada jugada.
          </li>
        </ul>
        <p className="detalle chico">
          Juego de demostración en Testnet: los XLM no tienen valor real. Retorno al jugador del 97 %.{" "}
          {CONTRACT_ID && (
            <a href={`${EXPLORADOR}/contract/${CONTRACT_ID}`} target="_blank" rel="noreferrer">
              Ver el contrato ↗
            </a>
          )}
        </p>
      </section>
    </div>
  );
}

function ResultadoVuelo({ r }: { r: Resultado }) {
  if (r.evaporado)
    return (
      <div className="resultado perdio">
        💨 El combustible se evaporó antes de despegar. La apuesta quedó en la banca.
      </div>
    );
  if (r.gano)
    return (
      <div className="resultado gano">
        🎉 ¡Ganaste <strong>{xlm(r.pago)} XLM</strong>! Saltaste en {mult(r.salida_x100)} y el cohete explotó en{" "}
        {mult(r.explosion_x100)}.{r.racha > 0 && ` Racha: ${r.racha} 🔥`}
      </div>
    );
  return (
    <div className="resultado perdio">
      💥 El cohete explotó en {mult(r.explosion_x100)}, antes de tu salida {mult(r.salida_x100)}. ¡Otra vez será!
    </div>
  );
}

function BarraTtl({ titulo, restante, total, urgente }: { titulo: string; restante: number; total: number; urgente?: boolean }) {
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

/// "1,5" o "1.5" → stroops. null si no es un número válido.
function aStroops(txt: string): bigint | null {
  const limpio = txt.trim().replace(",", ".");
  if (!/^\d+(\.\d{0,7})?$/.test(limpio)) return null;
  const [ent, dec = ""] = limpio.split(".");
  return BigInt(ent) * STROOPS + BigInt(dec.padEnd(7, "0"));
}
