// Todo lo que habla con Stellar. Wallet (Stellar Wallets Kit), lecturas y transacciones.
import {
  Account,
  Address,
  Asset,
  BASE_FEE,
  Contract,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import contrato from "./contrato.json";

export const RPC_URL = "https://soroban-testnet.stellar.org";
export const PASSPHRASE = Networks.TESTNET;
export const CONTRACT_ID: string = contrato.contractId;
export const XLM_ID = Asset.native().contractId(PASSPHRASE);
export const STROOPS = 10_000_000n;
/** Segundos aproximados por ledger (para convertir TTL en tiempo). */
export const SEG_POR_LEDGER = 5;
export const EXPLORADOR = "https://stellar.expert/explorer/testnet";

const server = new rpc.Server(RPC_URL);

// ---------- Tipos que devuelve el contrato ----------

export type Lanzamiento = { apuesta: bigint; salida_x100: number; vence_en: number; escudo: boolean };
export type Racha = { actual: number; ultimo_ledger: number };
export type Perfil = {
  mejor_racha: number;
  vuelos: number;
  ganados: number;
  evaporados: number;
  escudos_usados: number;
  apostado: bigint;
  cobrado: bigint;
};
export type Resultado = {
  gano: boolean;
  evaporado: boolean;
  salida_x100: number;
  explosion_x100: number;
  pago: bigint;
  escudo: boolean;
  racha: number;
};
export type Puesto = { jugador: string; racha: number };
export type Semana = { numero: number; termina_en: number; top: Puesto[] };
export type VueloEnVivo = {
  id: string;
  jugador: string;
  gano: boolean;
  evaporado: boolean;
  salida_x100: number;
  explosion_x100: number;
  pago: bigint;
  escudo: boolean;
  ledger: number;
  hash: string;
};
export type GananciaEnVivo = { id: string; monto: bigint; total: bigint; ledger: number; hash: string };
export type EventoEnVivo = ({ tipo: "vuelo" } & VueloEnVivo) | ({ tipo: "ganancia" } & GananciaEnVivo);
export type Reglas = { apuesta_min: bigint; apuesta_max: bigint; reserva: bigint; ventaja_pct: number };
export type Config = { admin: string; token: string; tesoreria: string; reglas: Reglas };

/** Chance de que el cohete llegue a la salida, en %. */
export const chance = (salida_x100: number, ventaja_pct: number) => (100 - ventaja_pct) * 100 / salida_x100;

// ---------- Wallet ----------

/**
 * La librería de wallets es lo más pesado de la página. Se descarga aparte,
 * después del primer pintado, así el juego aparece al instante.
 */
let kitPromesa: Promise<{
  Kit: typeof import("@creit.tech/stellar-wallets-kit/sdk").StellarWalletsKit;
  Eventos: typeof import("@creit.tech/stellar-wallets-kit/types").KitEventType;
}> | null = null;

function kit() {
  kitPromesa ??= Promise.all([
    import("@creit.tech/stellar-wallets-kit/sdk"),
    import("@creit.tech/stellar-wallets-kit/modules/utils"),
    import("@creit.tech/stellar-wallets-kit/types"),
  ]).then(([sdk, modulos, tipos]) => {
    sdk.StellarWalletsKit.init({ modules: modulos.defaultModules(), network: tipos.Networks.TESTNET });
    return { Kit: sdk.StellarWalletsKit, Eventos: tipos.KitEventType };
  });
  return kitPromesa;
}

export function iniciarWallet(alCambiar: (direccion: string | undefined) => void) {
  let quitar: (() => void)[] = [];
  let activo = true;
  kit().then(({ Kit, Eventos }) => {
    if (!activo) return;
    quitar = [
      Kit.on(Eventos.STATE_UPDATED, (e) => alCambiar(e.payload.address)),
      Kit.on(Eventos.DISCONNECT, () => alCambiar(undefined)),
    ];
  });
  return () => {
    activo = false;
    quitar.forEach((q) => q());
  };
}

export async function conectar(): Promise<string> {
  const { Kit } = await kit();
  const { address } = await Kit.authModal();
  return address;
}

export async function desconectar() {
  const { Kit } = await kit();
  await Kit.disconnect();
}

/** true si la wallet está en Testnet (o si no lo informa). */
export async function walletEnTestnet(): Promise<boolean> {
  try {
    const { Kit } = await kit();
    const { networkPassphrase } = await Kit.getNetwork();
    return !networkPassphrase || networkPassphrase === PASSPHRASE;
  } catch {
    return true;
  }
}

// ---------- Conversión de argumentos ----------

export const arg = {
  direccion: (a: string) => new Address(a).toScVal(),
  i128: (n: bigint) => nativeToScVal(n, { type: "i128" }),
  u32: (n: number) => nativeToScVal(n, { type: "u32" }),
  bool: (b: boolean) => nativeToScVal(b),
};

// ---------- Errores legibles ----------

const ERRORES: Record<number, string> = {
  1: "La salida tiene que estar entre x1.10 y x50.",
  2: "La apuesta está fuera del mínimo o del máximo.",
  3: "Ya tienes combustible cargado. Despega primero.",
  4: "No tienes ningún lanzamiento cargado.",
  5: "La banca no puede cubrir ese premio. Baja la apuesta o la salida.",
  6: "Monto inválido.",
  7: "Reglas inválidas.",
  8: "Tu escudo diario ya se usó. Vuelve a estar disponible 24 h después de activarlo.",
  9: "Ventaja de la casa fuera de rango.",
  10: "El combustible todavía se está cargando. Prueba de nuevo en unos segundos.",
  11: "Ese retiro tocaría la reserva para premios.",
  12: "La reserva solo puede subir.",
  13: "Tu combustible todavía está vigente. Despega antes de que se evapore.",
  14: "La cuenta de montos no entra en el contrato.",
  15: "No se puede retirar hacia el propio contrato.",
};

export function mensajeDeError(e: unknown): string {
  // Las wallets del kit rechazan con objetos { code, message }, no con Error.
  const texto =
    e instanceof Error
      ? e.message
      : typeof e === "object" && e !== null && "message" in e
        ? String((e as { message: unknown }).message)
        : String(e);
  if (!texto || texto === "[object Object]") return "La wallet no respondió. Revisa que esté desbloqueada.";
  const m = texto.match(/Error\(Contract, #(\d+)\)/);
  if (m && ERRORES[Number(m[1])]) return ERRORES[Number(m[1])];
  if (/reject|declin|cancel|denied/i.test(texto)) return "Cancelaste la firma en la wallet.";
  if (/balance|underfunded|insufficient/i.test(texto)) return "No te alcanza el saldo de XLM.";
  if (/not found|404/i.test(texto) && /account/i.test(texto))
    return "Tu cuenta no existe en Testnet. Fóndeala con Friendbot primero.";
  return "Algo salió mal. " + texto.slice(0, 160);
}

// ---------- Lecturas (simulación, sin firmar) ----------

/**
 * Las lecturas se simulan con una cuenta que existe (el admin del contrato).
 * No se firman ni se envían.
 */
const LECTOR: string = contrato.admin;

async function leer<T>(contractId: string, metodo: string, ...args: xdr.ScVal[]): Promise<T> {
  const tx = new TransactionBuilder(new Account(LECTOR, "0"), { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(new Contract(contractId).call(metodo, ...args))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return scValToNative(sim.result!.retval) as T;
}

export const lectura = {
  ledger: async () => (await server.getLatestLedger()).sequence,
  saldoXlm: (quien: string) => leer<bigint>(XLM_ID, "balance", arg.direccion(quien)),
  config: () => leer<Config>(CONTRACT_ID, "config"),
  banca: () => leer<bigint>(CONTRACT_ID, "banca"),
  // Un contrato desplegado antes de la reserva de premios no tiene esta función y no reserva nada.
  comprometido: () => leer<bigint>(CONTRACT_ID, "comprometido").catch(() => 0n),
  gananciaTotal: () => leer<bigint>(CONTRACT_ID, "ganancia_total"),
  escudo: (quien: string) => leer<number>(CONTRACT_ID, "escudo", arg.direccion(quien)),
  topSemana: (atras: number) => leer<Semana>(CONTRACT_ID, "top_semana", arg.u32(atras)),
  lanzamiento: async (quien: string) =>
    (await leer<Lanzamiento | null | undefined>(CONTRACT_ID, "lanzamiento", arg.direccion(quien))) ?? null,
  racha: (quien: string) => leer<Racha>(CONTRACT_ID, "racha", arg.direccion(quien)),
  perfil: (quien: string) => leer<Perfil>(CONTRACT_ID, "perfil", arg.direccion(quien)),
  top10: () => leer<Puesto[]>(CONTRACT_ID, "top10"),
  ultimos: () => leer<number[]>(CONTRACT_ID, "ultimos_vuelos"),
};

// ---------- TTL real de cada dato en la red ----------

export type DatoTtl = "instancia" | "perfil" | "racha" | "escudo" | "lanzamiento" | "semana";

const durabilidad = (tipo: "temporary" | "persistent") => xdr.ContractDataDurability.fromName(tipo);
const variante = (nombre: string, valor?: xdr.ScVal) =>
  xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(nombre), ...(valor ? [valor] : [])]);

function claveContrato(clave: xdr.ScVal, tipo: "temporary" | "persistent") {
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(CONTRACT_ID).toScAddress(),
      key: clave,
      durability: durabilidad(tipo),
    }),
  );
}

/**
 * Último ledger en que vive cada entrada (`liveUntilLedgerSeq`), leído directo
 * de la red. null si la entrada no existe, porque nunca se creó o su TTL ya la borró.
 */
export async function ttlsEnRed(quien: string | undefined, semana: number | undefined) {
  const claves: [DatoTtl, xdr.LedgerKey][] = [["instancia", claveContrato(xdr.ScVal.scvLedgerKeyContractInstance(), "persistent")]];
  if (semana !== undefined) claves.push(["semana", claveContrato(variante("Top", arg.u32(semana)), "temporary")]);
  if (quien) {
    const yo = arg.direccion(quien);
    claves.push(
      ["perfil", claveContrato(variante("Perfil", yo), "persistent")],
      ["racha", claveContrato(variante("Racha", yo), "temporary")],
      ["escudo", claveContrato(variante("Escudo", yo), "temporary")],
      ["lanzamiento", claveContrato(variante("Lanzamiento", yo), "persistent")],
    );
  }
  const { entries } = await server.getLedgerEntries(...claves.map(([, k]) => k));
  const vivas = new Map(entries.map((e) => [e.key.toXDR("base64"), e.liveUntilLedgerSeq ?? null]));
  const resultado: Partial<Record<DatoTtl, number | null>> = {};
  for (const [dato, k] of claves) resultado[dato] = vivas.get(k.toXDR("base64")) ?? null;
  return resultado;
}

// ---------- Eventos en vivo ----------

const TOPICO_VUELO = xdr.ScVal.scvSymbol("vuelo").toXDR("base64");
const TOPICO_GANANCIA = xdr.ScVal.scvSymbol("ganancia").toXDR("base64");

const FILTROS: rpc.Api.EventFilter[] = [
  { type: "contract", contractIds: [CONTRACT_ID], topics: [[TOPICO_VUELO, "*"]] },
  { type: "contract", contractIds: [CONTRACT_ID], topics: [[TOPICO_GANANCIA]] },
];
const MAX_EVENTOS = 100;

/** El cursor de getEvents codifica el ledger en los 32 bits altos de su primera parte. */
const ledgerDelCursor = (cursor: string) => Number(BigInt(cursor.split("-")[0]) >> 32n);

/**
 * Lectura incremental. La primera llamada recorre toda la ventana que guarda el
 * RPC (unos días en Testnet) y las siguientes siguen desde el último cursor, así
 * el panel nunca queda vacío por un rato sin jugadas y cada refresco cuesta una
 * sola consulta.
 */
const lector: { cursor?: string; eventos: rpc.Api.EventResponse[]; enCurso?: Promise<void> } = { eventos: [] };

async function avanzarLector() {
  let pagina: rpc.Api.GetEventsResponse;
  if (lector.cursor) {
    pagina = await server.getEvents({ cursor: lector.cursor, filters: FILTROS, limit: 200 });
  } else {
    const { oldestLedger } = await server.getHealth();
    // La ventana se corre mientras consultamos y ~10 minutos de margen evitan pedir un ledger ya podado.
    pagina = await server.getEvents({ startLedger: oldestLedger + 120, filters: FILTROS, limit: 200 });
  }
  // El RPC recorre un tramo de ledgers por consulta y se sigue hasta alcanzar el último.
  for (let i = 0; ; i++) {
    lector.eventos = lector.eventos.concat(pagina.events).slice(-MAX_EVENTOS);
    lector.cursor = pagina.cursor;
    if (i >= 30 || ledgerDelCursor(pagina.cursor) >= pagina.latestLedger) break;
    pagina = await server.getEvents({ cursor: pagina.cursor, filters: FILTROS, limit: 200 });
  }
}

/** Vuelos de todos los jugadores y envíos a la tesorería. El más reciente primero. */
export async function eventosRecientes(): Promise<EventoEnVivo[]> {
  if (!CONTRACT_ID) return [];
  lector.enCurso ??= avanzarLector().finally(() => (lector.enCurso = undefined));
  await lector.enCurso;
  return lector.eventos
    .map((e): EventoEnVivo => {
      const base = { id: e.id, ledger: e.ledger, hash: e.txHash };
      if (e.topic[0].toXDR("base64") === TOPICO_GANANCIA) {
        const { monto, total } = scValToNative(e.value) as { monto: bigint; total: bigint };
        return { tipo: "ganancia", ...base, monto, total };
      }
      const datos = scValToNative(e.value) as Omit<VueloEnVivo, "id" | "jugador" | "ledger" | "hash">;
      return { tipo: "vuelo", ...base, ...datos, jugador: scValToNative(e.topic[1]) as string };
    })
    .reverse();
}

// ---------- Escrituras (firma con la wallet) ----------

async function invocar<T>(origen: string, metodo: string, ...args: xdr.ScVal[]): Promise<{ valor: T; hash: string }> {
  const cuenta = await server.getAccount(origen);
  const borrador = new TransactionBuilder(cuenta, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(new Contract(CONTRACT_ID).call(metodo, ...args))
    .setTimeout(60)
    .build();
  // Simula, calcula recursos y agrega la restauración automática si un dato estaba archivado.
  const tx = await server.prepareTransaction(borrador);
  const { Kit } = await kit();
  const { signedTxXdr } = await Kit.signTransaction(tx.toXDR(), {
    networkPassphrase: PASSPHRASE,
    address: origen,
  });
  const envio = await server.sendTransaction(TransactionBuilder.fromXDR(signedTxXdr, PASSPHRASE));
  if (envio.status === "ERROR") throw new Error("La red rechazó la transacción.");
  const final = await server.pollTransaction(envio.hash, { attempts: 30 });
  if (final.status !== "SUCCESS") throw new Error("La transacción falló en la red.");
  const valor = final.returnValue ? (scValToNative(final.returnValue) as T) : (undefined as T);
  return { valor, hash: envio.hash };
}

export const accion = {
  cargar: (quien: string, apuesta: bigint, salida: number, escudo: boolean) =>
    invocar<number>(quien, "cargar", arg.direccion(quien), arg.i128(apuesta), arg.u32(salida), arg.bool(escudo)),
  despegar: async (quien: string) => {
    const intentar = () => invocar<Resultado>(quien, "despegar", arg.direccion(quien));
    try {
      return await intentar();
    } catch (e) {
      // El contrato exige un ledger posterior a la carga. Si el jugador fue más
      // rápido que la red, se espera el próximo ledger y se reintenta una vez.
      if (!/Error\(Contract, #10\)/.test(String((e as { message?: unknown })?.message ?? e))) throw e;
      await new Promise((r) => setTimeout(r, SEG_POR_LEDGER * 1000 + 500));
      return intentar();
    }
  },
};

// ---------- Formato ----------

export function xlm(stroops: bigint, decimales = 2): string {
  const negativo = stroops < 0n;
  const abs = negativo ? -stroops : stroops;
  const entero = abs / STROOPS;
  const frac = (abs % STROOPS).toString().padStart(7, "0").slice(0, decimales);
  return `${negativo ? "-" : ""}${entero.toLocaleString("es")}${decimales ? "," + frac : ""}`;
}

export const mult = (x100: number) => `x${(x100 / 100).toFixed(2)}`;
export const corta = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

export function duracion(segundos: number): string {
  if (segundos <= 0) return "0 s";
  const d = Math.floor(segundos / 86400);
  if (d > 0) return `${d} d ${Math.floor((segundos % 86400) / 3600)} h`;
  const h = Math.floor(segundos / 3600);
  const m = Math.floor((segundos % 3600) / 60);
  const s = Math.floor(segundos % 60);
  if (h > 0) return `${h} h ${m} min`;
  if (m > 0) return `${m} min ${s.toString().padStart(2, "0")} s`;
  return `${s} s`;
}
