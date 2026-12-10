import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CircleAlert,
  CircleHelp,
  FlaskConical,
  Fuel,
  Hourglass,
  LogOut,
  Medal,
  Rocket,
  RotateCcw,
  Shield,
  TriangleAlert,
  Volume2,
  VolumeX,
  Wallet,
} from "lucide-react";
import { Cohete, type Vuelo } from "./Cohete";
import { LOGROS, PanelLogros, logrosDe, registrarVuelo } from "./Logros";
import { guardarSonido, sonidoGuardado } from "./sonido";
import {
  BarraTtl,
  GuiaRapida,
  PanelCasa,
  PanelEnVivo,
  PanelRacha,
  PanelRanking,
  PanelRecord,
  PanelTtlRed,
  ResultadoVuelo,
} from "./Paneles";
import {
  CONTRACT_ID,
  EXPLORADOR,
  SEG_POR_LEDGER,
  STROOPS,
  accion,
  conectar,
  chance,
  corta,
  desconectar,
  duracion,
  iniciarWallet,
  lectura,
  mensajeDeError,
  mult,
  ttlsEnRed,
  eventosRecientes,
  walletEnTestnet,
  xlm,
  type Config,
  type DatoTtl,
  type Lanzamiento,
  type Perfil,
  type Puesto,
  type Racha,
  type Resultado,
  type Semana,
  type EventoEnVivo,
} from "./stellar";

// Mismos valores que el contrato.
const SALIDA_MIN = 110;
const SALIDA_MAX = 5_000;
const RAPIDAS = [150, 200, 300, 500, 1000, 2500];
const VENTANA_LANZAMIENTO = 180; // ledgers (15 min)
const VENTANA_ESCUDO = 17_280; // ledgers (24 h)
const TOPE_BANCA_PCT = 5n;
const EXPLOSION_MAX = 100_000;

type Fase = "libre" | "cargando" | "despegando" | "volando";

export default function App() {
  const [direccion, setDireccion] = useState<string>();
  const [redOk, setRedOk] = useState(true);
  const [fase, setFase] = useState<Fase>("libre");
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [sonido, setSonido] = useState(sonidoGuardado);

  // Estado global del contrato
  const [config, setConfig] = useState<Config>();
  const [banca, setBanca] = useState<bigint>();
  // Premios reservados para lanzamientos sin cerrar. No cuentan para el tope de apuesta.
  const [comprometido, setComprometido] = useState<bigint>(0n);
  const [ganancia, setGanancia] = useState<bigint>();
  const [top, setTop] = useState<Puesto[]>([]);
  const [semana, setSemana] = useState<Semana>();
  const [pasada, setPasada] = useState<Semana>();
  const [ultimos, setUltimos] = useState<number[]>([]);
  const [enVivo, setEnVivo] = useState<EventoEnVivo[]>([]);
  const [ttls, setTtls] = useState<Partial<Record<DatoTtl, number | null>>>({});
  // Ledger actual + reloj local para interpolar entre lecturas
  const [ledger, setLedger] = useState<{ seq: number; en: number }>({ seq: 0, en: Date.now() });
  const [ahora, setAhora] = useState(Date.now());

  // Estado del jugador
  const [saldo, setSaldo] = useState<bigint | null>(null);
  const [lanzamiento, setLanzamiento] = useState<Lanzamiento | null>(null);
  // El contrato exige despegar en un ledger posterior a la carga.
  const [despegueListoEn, setDespegueListoEn] = useState(0);
  const [racha, setRacha] = useState<Racha>();
  const [perfil, setPerfil] = useState<Perfil>();
  const [escudoVuelve, setEscudoVuelve] = useState(0);

  // Formulario
  const [apuestaTxt, setApuestaTxt] = useState("1");
  const [salidaTxt, setSalidaTxt] = useState("2");
  const [usarEscudo, setUsarEscudo] = useState(false);

  // Vuelo en pantalla
  const [vuelo, setVuelo] = useState<Vuelo | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [hashCarga, setHashCarga] = useState<string>();
  const [hashDespegue, setHashDespegue] = useState<string>();
  // El resultado se guarda aquí mientras corre la animación.
  const pendiente = useRef<Resultado | null>(null);
  // Vuelo de práctica con el mismo sorteo que el contrato, local y sin XLM.
  const practica = useRef(false);
  const [practicaTexto, setPracticaTexto] = useState("");

  // Los logros se recalculan con el récord y los nuevos se anuncian tras cada vuelo.
  const [versionLogros, setVersionLogros] = useState(0);
  const [nuevosLogros, setNuevosLogros] = useState<string[]>([]);
  const logrosPrevios = useRef<Set<string> | null>(null);
  const obtenidos = useMemo(() => logrosDe(direccion, perfil), [direccion, perfil, versionLogros]);

  // Mientras no llega la config se asume la ventaja con la que se desplegó.
  const ventaja = config?.reglas.ventaja_pct ?? 5;

  const ledgerAhora = ledger.seq + Math.floor((ahora - ledger.en) / 1000 / SEG_POR_LEDGER);

  // ---------- Carga de datos ----------

  const refrescarGlobal = useCallback(async () => {
    if (!CONTRACT_ID) return;
    try {
      const [c, b, r, g, t, s0, s1, u, seq] = await Promise.all([
        lectura.config(),
        lectura.banca(),
        lectura.comprometido(),
        lectura.gananciaTotal(),
        lectura.top10(),
        lectura.topSemana(0),
        lectura.topSemana(1),
        lectura.ultimos(),
        lectura.ledger(),
      ]);
      setConfig(c);
      setBanca(b);
      setComprometido(r);
      setGanancia(g);
      setTop(t);
      setSemana(s0);
      setPasada(s1);
      setUltimos(u);
      setLedger({ seq, en: Date.now() });
    } catch (e) {
      setError(mensajeDeError(e));
    }
  }, []);

  const refrescarEnVivo = useCallback(async () => {
    try {
      setEnVivo(await eventosRecientes());
    } catch {
      // Los eventos son un extra. Si el RPC falla, el juego sigue.
    }
  }, []);

  const refrescarJugador = useCallback(async (quien?: string) => {
    if (!quien || !CONTRACT_ID) return;
    const [s, l, r, p, e] = await Promise.all([
      lectura.saldoXlm(quien).catch(() => null),
      lectura.lanzamiento(quien),
      lectura.racha(quien),
      lectura.perfil(quien),
      lectura.escudo(quien),
    ]);
    setSaldo(s);
    setLanzamiento(l);
    setRacha(r);
    setPerfil(p);
    setEscudoVuelve(e);
    if (e !== 0) setUsarEscudo(false);
    if (l) setSalidaTxt(String(l.salida_x100 / 100));
  }, []);

  useEffect(() => iniciarWallet(setDireccion), []);

  useEffect(() => {
    refrescarGlobal();
    refrescarEnVivo();
    const a = setInterval(refrescarGlobal, 20_000);
    const b = setInterval(refrescarEnVivo, 10_000);
    return () => {
      clearInterval(a);
      clearInterval(b);
    };
  }, [refrescarGlobal, refrescarEnVivo]);

  useEffect(() => {
    if (!direccion) return;
    refrescarJugador(direccion).catch((e) => setError(mensajeDeError(e)));
    walletEnTestnet().then(setRedOk);
    setHashCarga(localStorage.getItem(`lr:carga:${direccion}`) ?? undefined);
  }, [direccion, refrescarJugador]);

  useEffect(() => {
    logrosPrevios.current = null;
    setNuevosLogros([]);
  }, [direccion]);

  useEffect(() => {
    if (!perfil) return;
    const previos = logrosPrevios.current;
    if (previos) {
      const nuevos = [...obtenidos].filter((id) => !previos.has(id));
      if (nuevos.length) setNuevosLogros(nuevos);
    }
    logrosPrevios.current = obtenidos;
  }, [obtenidos, perfil]);

  // El TTL real de cada dato se vuelve a leer al cambiar el estado del jugador.
  useEffect(() => {
    if (!CONTRACT_ID) return;
    const leerTtls = () =>
      ttlsEnRed(direccion, semana?.numero)
        .then(setTtls)
        .catch(() => {});
    leerTtls();
    const id = setInterval(leerTtls, 20_000);
    return () => clearInterval(id);
  }, [direccion, semana?.numero, perfil, lanzamiento, racha, escudoVuelve]);

  useEffect(() => {
    const id = setInterval(() => setAhora(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // ---------- Formulario ----------

  const apuesta = useMemo(() => aStroops(apuestaTxt), [apuestaTxt]);
  const salida = useMemo(() => aSalida(salidaTxt), [salidaTxt]);
  const salidaValida = salida !== null && salida >= SALIDA_MIN && salida <= SALIDA_MAX;
  const maximo = useMemo(() => {
    if (!config || banca === undefined || !salidaValida) return undefined;
    const libre = banca - comprometido;
    const porBanca = (((libre * TOPE_BANCA_PCT) / 100n) * 100n) / BigInt(salida!);
    return porBanca < config.reglas.apuesta_max ? porBanca : config.reglas.apuesta_max;
  }, [config, banca, comprometido, salida, salidaValida]);

  const problema = (() => {
    if (!salidaValida) return "El multiplicador tiene que estar entre x1.10 y x50.";
    if (apuesta === null) return "Escribe una apuesta válida.";
    if (config && apuesta < config.reglas.apuesta_min) return `La apuesta mínima es ${xlm(config.reglas.apuesta_min, 0)} XLM.`;
    if (maximo !== undefined && apuesta > maximo) return `Con ${mult(salida!)} la apuesta máxima ahora es ${xlm(maximo)} XLM.`;
    if (saldo !== null && apuesta > saldo) return "No te alcanza el saldo.";
    return "";
  })();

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

  async function onCargar() {
    if (!direccion || apuesta === null || !salidaValida || problema) return;
    setError("");
    setAviso("");
    setResultado(null);
    setVuelo(null);
    setHashDespegue(undefined);
    setNuevosLogros([]);
    setPracticaTexto("");
    setFase("cargando");
    try {
      const { hash } = await accion.cargar(direccion, apuesta, salida!, usarEscudo);
      setHashCarga(hash);
      setDespegueListoEn(Date.now() + (SEG_POR_LEDGER + 1) * 1000);
      localStorage.setItem(`lr:carga:${direccion}`, hash);
      setAviso(
        `Combustible cargado${usarEscudo ? " con escudo" : ""}. El punto de explosión ya quedó sorteado y tienes 15 minutos para despegar.`,
      );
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
      setHashDespegue(hash);
      if (valor.evaporado) {
        setResultado(valor);
        setFase("libre");
        await Promise.all([refrescarJugador(direccion), refrescarGlobal()]);
        return;
      }
      setResultado(null);
      pendiente.current = valor;
      setVuelo({ explosion_x100: valor.explosion_x100, salida_x100: valor.salida_x100, gano: valor.gano });
      setFase("volando");
    } catch (e) {
      setError(mensajeDeError(e));
      setFase("libre");
    }
  }

  function onPractica() {
    if (!salidaValida) return;
    setError("");
    setAviso("");
    setResultado(null);
    setPracticaTexto("");
    const r = 1 + Math.floor(Math.random() * 1_000_000);
    const explosion = Math.min(EXPLOSION_MAX, Math.floor(((100 - ventaja) * 1_000_000) / r));
    practica.current = true;
    setVuelo({ explosion_x100: explosion, salida_x100: salida!, gano: explosion >= salida! });
    setFase("volando");
  }

  async function alTerminarVuelo() {
    if (practica.current) {
      practica.current = false;
      const v = vuelo!;
      setPracticaTexto(
        v.gano
          ? `En práctica habrías ganado saltando en ${mult(v.salida_x100)}. El cohete llegó hasta ${mult(v.explosion_x100)}.`
          : `En práctica el cohete explotó en ${mult(v.explosion_x100)}, antes de tu salida en ${mult(v.salida_x100)}.`,
      );
      setFase("libre");
      return;
    }
    setResultado(pendiente.current);
    if (direccion && pendiente.current) {
      registrarVuelo(direccion, pendiente.current);
      setVersionLogros((v) => v + 1);
    }
    setFase("libre");
    await Promise.all([refrescarJugador(direccion), refrescarGlobal(), refrescarEnVivo()]);
  }

  // ---------- TTL a la vista ----------

  const restanteLanzamiento = lanzamiento ? (lanzamiento.vence_en - ledgerAhora) * SEG_POR_LEDGER : 0;
  const evaporado = lanzamiento !== null && restanteLanzamiento < 0;
  const escudoRestante = escudoVuelve ? (escudoVuelve - ledgerAhora) * SEG_POR_LEDGER : 0;
  const escudoListo = escudoVuelve === 0 || escudoRestante <= 0;

  const salidaVisible = lanzamiento?.salida_x100 ?? (salidaValida ? salida! : 200);
  const ocupado = fase !== "libre";
  const esperaDespegue = Math.max(0, Math.ceil((despegueListoEn - ahora) / 1000));

  // Espacio despega si hay combustible y si no hace un vuelo de práctica.
  const atajo = useRef(() => {});
  atajo.current = () => {
    if (ocupado) return;
    if (lanzamiento && direccion) {
      if (esperaDespegue === 0) onDespegar();
    } else if (salidaValida) onPractica();
  };
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      const destino = e.target as HTMLElement;
      if (e.code !== "Space" || e.repeat || /INPUT|TEXTAREA|BUTTON|SELECT|A/.test(destino.tagName)) return;
      e.preventDefault();
      atajo.current();
    };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, []);

  return (
    <div className="pagina">
      <header className="cabecera">
        <div className="marca">
          <span className="logo">
            <Rocket size={22} strokeWidth={2.4} />
          </span>
          <div>
            <h1>
              Lumen Rocket <span className="red">Testnet</span>
            </h1>
            <p>Carga combustible, elige cuándo saltar y despega antes de que explote.</p>
          </div>
        </div>
        <div className="wallet">
          <button
            className="boton secundario icono"
            onClick={() => {
              guardarSonido(!sonido);
              setSonido(!sonido);
            }}
            title={sonido ? "Apagar sonido" : "Activar sonido"}
            aria-label={sonido ? "Apagar sonido" : "Activar sonido"}
          >
            {sonido ? <Volume2 size={18} /> : <VolumeX size={18} />}
          </button>
          {direccion ? (
            <>
              <span className="chip">
                <span className="punto" />
                {corta(direccion)}
                <span className="suave">{saldo === null ? "sin fondos" : `${xlm(saldo)} XLM`}</span>
              </span>
              <button
                className="boton secundario icono"
                onClick={onDesconectar}
                disabled={ocupado}
                title="Desconectar"
                aria-label="Desconectar"
              >
                <LogOut size={17} />
              </button>
            </>
          ) : (
            <button className="boton" onClick={onConectar}>
              <Wallet size={17} /> Conectar wallet
            </button>
          )}
        </div>
      </header>

      <GuiaRapida />

      {!CONTRACT_ID && (
        <div className="alerta">
          <TriangleAlert size={16} /> El contrato todavía no está configurado en este sitio.
        </div>
      )}
      {direccion && !redOk && (
        <div className="alerta">
          <TriangleAlert size={16} />
          <span>
            Tu wallet no está en <strong>Testnet</strong>. Cambia la red en la wallet y recarga la página.
          </span>
        </div>
      )}
      {direccion && saldo === null && (
        <div className="alerta">
          <TriangleAlert size={16} />
          <span>
            Tu cuenta no tiene fondos en Testnet.{" "}
            <a href={`https://friendbot.stellar.org/?addr=${direccion}`} target="_blank" rel="noreferrer">
              Fondéala gratis con Friendbot
            </a>{" "}
            y recarga la página.
          </span>
        </div>
      )}

      <main className="grilla">
        <section className="tarjeta juego">
          <Cohete
            vuelo={vuelo}
            salida_x100={salidaVisible}
            cargado={!!lanzamiento && !evaporado}
            sonido={sonido}
            alTerminar={alTerminarVuelo}
          />

          <div className="cuerpo">
            {resultado && (
              <ResultadoVuelo r={resultado} hashCarga={hashCarga} hashDespegue={hashDespegue}>
                {!lanzamiento && direccion && apuesta !== null && salidaValida && (
                  <button
                    className="boton repetir"
                    onClick={onCargar}
                    disabled={ocupado || !!problema}
                    title={problema || "Carga otra vez con la misma apuesta y salida"}
                  >
                    <RotateCcw size={16} />
                    {fase === "cargando"
                      ? "Firmando…"
                      : `Repetir ${xlm(apuesta)} XLM a ${mult(salida!)}${usarEscudo ? " con escudo" : ""}`}
                  </button>
                )}
              </ResultadoVuelo>
            )}
            {nuevosLogros.length > 0 && (
              <div className="aviso logro-nuevo">
                <Medal size={16} />
                <span>
                  <strong>Logro nuevo</strong>{" "}
                  {nuevosLogros
                    .map((id) => LOGROS.find((l) => l.id === id)?.nombre)
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </div>
            )}
            {aviso && !resultado && (
              <div className="aviso" style={{ marginTop: 12 }}>
                <Fuel size={16} /> <span>{aviso}</span>
              </div>
            )}
            {practicaTexto && !resultado && (
              <div className="aviso" style={{ marginTop: 12 }}>
                <FlaskConical size={16} /> <span>{practicaTexto}</span>
              </div>
            )}
            {error && (
              <div className="error" style={{ marginTop: 12 }}>
                <CircleAlert size={16} /> <span>{error}</span>
              </div>
            )}

            {!lanzamiento ? (
              <div className="controles">
                <div className="fila">
                  <label className="campo">
                    Apuesta
                    <div className="entrada">
                      <input
                        inputMode="decimal"
                        value={apuestaTxt}
                        onChange={(e) => setApuestaTxt(e.target.value)}
                        disabled={ocupado}
                        aria-label="Apuesta en XLM"
                      />
                      <span className="unidad">XLM</span>
                    </div>
                  </label>
                  <label className="campo">
                    Saltas en
                    <div className="entrada">
                      <input
                        inputMode="decimal"
                        value={salidaTxt}
                        onChange={(e) => setSalidaTxt(e.target.value)}
                        disabled={ocupado}
                        aria-label="Multiplicador de salida, de 1.10 a 50"
                      />
                      <span className="unidad">x</span>
                    </div>
                  </label>
                </div>
                <div className="salidas">
                  {RAPIDAS.map((s) => (
                    <button
                      key={s}
                      className={`salida ${s === salida ? "activa" : ""}`}
                      onClick={() => setSalidaTxt(String(s / 100))}
                      disabled={ocupado}
                    >
                      <strong>{s / 100}x</strong>
                      <small>{chance(s, ventaja).toFixed(1)}%</small>
                    </button>
                  ))}
                </div>

                <div className="resumen">
                  <div>
                    <span>Si llega</span>
                    <strong className="ok">
                      {salidaValida && apuesta !== null ? `${xlm((apuesta * BigInt(salida!)) / 100n)} XLM` : "—"}
                    </strong>
                  </div>
                  <div>
                    <span>Chance</span>
                    <strong>{salidaValida ? `${chance(salida!, ventaja).toFixed(1)}%` : "—"}</strong>
                  </div>
                  <div>
                    <span>Máximo</span>
                    <strong>{maximo !== undefined ? `${xlm(maximo, 0)} XLM` : "—"}</strong>
                  </div>
                </div>

                <label className={`escudo ${escudoListo ? "" : "gastado"}`}>
                  <Shield size={20} className="icono-escudo" />
                  <span>
                    <strong>Escudo diario.</strong>{" "}
                    {escudoListo
                      ? "Si el cohete explota antes de tu salida, tu racha no se corta."
                      : `Ya lo usaste hoy. Vuelve en ${duracion(escudoRestante)}.`}
                  </span>
                  <input
                    type="checkbox"
                    checked={usarEscudo}
                    onChange={(e) => setUsarEscudo(e.target.checked)}
                    disabled={ocupado || !escudoListo || !direccion}
                  />
                </label>

                {problema && direccion && <p className="detalle rojo">{problema}</p>}
                <button
                  className="boton grande"
                  onClick={direccion ? onCargar : onConectar}
                  disabled={ocupado || (!!direccion && (!!problema || !CONTRACT_ID || !redOk))}
                >
                  {fase === "cargando" ? (
                    "Firmando…"
                  ) : direccion ? (
                    <>
                      <Fuel size={18} /> Cargar combustible
                    </>
                  ) : (
                    <>
                      <Wallet size={18} /> Conecta tu wallet para jugar
                    </>
                  )}
                </button>
                <button className="boton secundario practica" onClick={onPractica} disabled={ocupado || !salidaValida}>
                  <FlaskConical size={16} /> Vuelo de práctica (sin XLM) <kbd>Espacio</kbd>
                </button>
                {!escudoListo && direccion && (
                  <BarraTtl
                    titulo="Recarga del escudo (almacenamiento temporal)"
                    restante={escudoRestante}
                    total={VENTANA_ESCUDO * SEG_POR_LEDGER}
                  />
                )}
              </div>
            ) : (
              <div className="controles">
                <p className="detalle">
                  Cargaste <strong>{xlm(lanzamiento.apuesta)} XLM</strong> con salida en{" "}
                  <strong>{mult(lanzamiento.salida_x100)}</strong>
                  {lanzamiento.escudo && " y escudo"}. El punto de explosión ya está sorteado y no cambia.
                </p>
                <BarraTtl
                  titulo={evaporado ? "El combustible se evaporó" : "Combustible, 15 minutos para despegar"}
                  restante={restanteLanzamiento}
                  total={VENTANA_LANZAMIENTO * SEG_POR_LEDGER}
                  urgente
                />
                <button
                  className={`boton grande ${ocupado || esperaDespegue > 0 ? "" : "despegar"}`}
                  onClick={onDespegar}
                  disabled={ocupado || esperaDespegue > 0}
                >
                  {fase === "despegando" ? (
                    "Firmando…"
                  ) : fase === "volando" ? (
                    "En vuelo…"
                  ) : evaporado ? (
                    "Cerrar lanzamiento evaporado"
                  ) : esperaDespegue > 0 ? (
                    `Cargando combustible… ${esperaDespegue} s`
                  ) : (
                    <>
                      <Rocket size={18} /> Despegar <kbd>Espacio</kbd>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </section>

        <aside className="lateral">
          <PanelRacha conectado={!!direccion} racha={racha} ledgerAhora={ledgerAhora} />
          <PanelEnVivo eventos={enVivo} ultimos={ultimos} yo={direccion} />
          <PanelRanking semana={semana} pasada={pasada} historico={top} yo={direccion} ledgerAhora={ledgerAhora} />
          <PanelRecord conectado={!!direccion} perfil={perfil} />
          <PanelCasa config={config} banca={banca} comprometido={comprometido} ganancia={ganancia} />
          {direccion && <PanelLogros obtenidos={obtenidos} />}
        </aside>
      </main>

      <PanelTtlRed ttls={ttls} ledgerAhora={ledgerAhora} conectado={!!direccion} />

      <section className="tarjeta ayuda">
        <div>
          <h2>
            <CircleHelp size={15} /> Cómo se juega
          </h2>
          <ol>
            <li>
              <strong>Carga combustible.</strong> Apuesta XLM de Testnet y elige en qué multiplicador saltar, de 1.10x a
              50x. El contrato sortea dónde explota el cohete y lo deja fijo.
            </li>
            <li>
              <strong>Despega.</strong> Si el cohete llega a tu multiplicador antes de explotar, cobras apuesta ×
              multiplicador. Si explota antes, pierdes la apuesta, y el escudo cuida tu racha.
            </li>
            <li>
              <strong>Tienes 15 minutos</strong> para despegar. Después el combustible se evapora y la apuesta queda en la
              banca.
            </li>
          </ol>
        </div>
        <div>
          <h2>
            <Hourglass size={15} /> El TTL en este juego
          </h2>
          <ul>
            <li>
              <strong>Combustible</strong>, persistente. Vale 15 minutos. Si no despegas, la red lo archiva y tu próxima
              carga lo cierra como evaporado, así una derrota siempre cuenta.
            </li>
            <li>
              <strong>Escudo</strong>, temporal. Su uso queda registrado 24 h y cuando el registro vence, vuelve.
            </li>
            <li>
              <strong>Racha</strong>, temporal. Se apaga tras 24 h sin jugar y cada vuelo la renueva.
            </li>
            <li>
              <strong>Ranking semanal</strong>, temporal. Sigue visible una semana más y desaparece.
            </li>
            <li>
              <strong>Récord</strong>, persistente. Se extiende 30 días por jugada y si se archiva, vuelve al regresar.
            </li>
            <li>
              <strong>Top histórico y configuración</strong>, instancia. Comparten vida con el contrato.
            </li>
          </ul>
        </div>
        <p className="detalle chico pie">
          Juego de demostración en Testnet, el XLM no tiene valor real. Retorno al jugador del {100 - ventaja} %.{" "}
          {CONTRACT_ID && (
            <a href={`${EXPLORADOR}/contract/${CONTRACT_ID}`} target="_blank" rel="noreferrer">
              Ver el contrato en stellar.expert
            </a>
          )}
        </p>
      </section>
    </div>
  );
}

/** "1,5" o "1.5" → stroops. null si no es un número válido. */
function aStroops(txt: string): bigint | null {
  const limpio = txt.trim().replace(",", ".");
  if (!/^\d+(\.\d{0,7})?$/.test(limpio)) return null;
  const [ent, dec = ""] = limpio.split(".");
  return BigInt(ent) * STROOPS + BigInt(dec.padEnd(7, "0"));
}

/** "2.5" o "2,5" → 250 (centésimas). null si no es válido. */
function aSalida(txt: string): number | null {
  const limpio = txt.trim().replace(",", ".").replace(/^x/i, "");
  if (!/^\d+(\.\d{0,2})?$/.test(limpio)) return null;
  return Math.round(Number(limpio) * 100);
}
