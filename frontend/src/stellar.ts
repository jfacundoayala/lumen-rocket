// Todo lo que habla con Stellar: wallet (Stellar Wallets Kit), lecturas y transacciones.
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
import { StellarWalletsKit } from "@creit.tech/stellar-wallets-kit/sdk";
import { defaultModules } from "@creit.tech/stellar-wallets-kit/modules/utils";
import { KitEventType, Networks as RedesKit } from "@creit.tech/stellar-wallets-kit/types";
import contrato from "./contrato.json";

export const RPC_URL = "https://soroban-testnet.stellar.org";
export const PASSPHRASE = Networks.TESTNET;
export const CONTRACT_ID: string = contrato.contractId;
export const XLM_ID = Asset.native().contractId(PASSPHRASE);
export const STROOPS = 10_000_000n;
/// Segundos aproximados por ledger (para convertir TTL en tiempo).
export const SEG_POR_LEDGER = 5;
export const EXPLORADOR = "https://stellar.expert/explorer/testnet";

const server = new rpc.Server(RPC_URL);

// ---------- Tipos que devuelve el contrato ----------

export type Lanzamiento = { apuesta: bigint; salida_x100: number; vence_en: number };
export type Racha = { actual: number; ultimo_ledger: number };
export type Perfil = {
  mejor_racha: number;
  vuelos: number;
  ganados: number;
  evaporados: number;
  apostado: bigint;
  cobrado: bigint;
};
export type Resultado = {
  gano: boolean;
  evaporado: boolean;
  salida_x100: number;
  explosion_x100: number;
  pago: bigint;
  racha: number;
};
export type Puesto = { jugador: string; racha: number };
export type Config = { admin: string; token: string; apuesta_min: bigint; apuesta_max: bigint };

// ---------- Wallet ----------

let kitListo = false;

export function iniciarWallet(alCambiar: (direccion: string | undefined) => void) {
  if (!kitListo) {
    StellarWalletsKit.init({ modules: defaultModules(), network: RedesKit.TESTNET });
    kitListo = true;
  }
  const quitar1 = StellarWalletsKit.on(KitEventType.STATE_UPDATED, (e) => alCambiar(e.payload.address));
  const quitar2 = StellarWalletsKit.on(KitEventType.DISCONNECT, () => alCambiar(undefined));
  return () => {
    quitar1();
    quitar2();
  };
}

export async function conectar(): Promise<string> {
  const { address } = await StellarWalletsKit.authModal();
  return address;
}

export async function desconectar() {
  await StellarWalletsKit.disconnect();
}

// ---------- Conversión de argumentos ----------

export const arg = {
  direccion: (a: string) => new Address(a).toScVal(),
  i128: (n: bigint) => nativeToScVal(n, { type: "i128" }),
  u32: (n: number) => nativeToScVal(n, { type: "u32" }),
};

// ---------- Errores legibles ----------

const ERRORES: Record<number, string> = {
  1: "Esa salida no existe. Elige x1.5, x2, x3, x5 o x10.",
  2: "La apuesta está fuera del mínimo o del máximo.",
  3: "Ya tienes combustible cargado: despega primero.",
  4: "No tienes ningún lanzamiento cargado.",
  5: "La banca no puede cubrir ese premio. Baja la apuesta o la salida.",
  6: "Monto inválido.",
  7: "Límites inválidos.",
};

export function mensajeDeError(e: unknown): string {
  const texto = e instanceof Error ? e.message : String(e);
  const m = texto.match(/Error\(Contract, #(\d+)\)/);
  if (m && ERRORES[Number(m[1])]) return ERRORES[Number(m[1])];
  if (/reject|declin|cancel|denied/i.test(texto)) return "Cancelaste la firma en la wallet.";
  if (/balance|underfunded|insufficient/i.test(texto)) return "No te alcanza el saldo de XLM.";
  if (/not found|404/i.test(texto) && /account/i.test(texto))
    return "Tu cuenta no existe en Testnet. Fóndeala con Friendbot primero.";
  return "Algo salió mal: " + texto.slice(0, 160);
}

// ---------- Lecturas (simulación, sin firmar) ----------

/// Las lecturas se simulan con una cuenta que existe (el admin del contrato);
/// no se firman ni se envían.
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
  apuestaMax: (salida: number) => leer<bigint>(CONTRACT_ID, "apuesta_max", arg.u32(salida)),
  lanzamiento: async (quien: string) =>
    (await leer<Lanzamiento | null | undefined>(CONTRACT_ID, "lanzamiento", arg.direccion(quien))) ?? null,
  racha: (quien: string) => leer<Racha>(CONTRACT_ID, "racha", arg.direccion(quien)),
  perfil: (quien: string) => leer<Perfil>(CONTRACT_ID, "perfil", arg.direccion(quien)),
  top10: () => leer<Puesto[]>(CONTRACT_ID, "top10"),
  ultimos: () => leer<number[]>(CONTRACT_ID, "ultimos_vuelos"),
};

// ---------- Escrituras (firma con la wallet) ----------

async function invocar<T>(origen: string, metodo: string, ...args: xdr.ScVal[]): Promise<{ valor: T; hash: string }> {
  const cuenta = await server.getAccount(origen);
  const borrador = new TransactionBuilder(cuenta, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(new Contract(CONTRACT_ID).call(metodo, ...args))
    .setTimeout(60)
    .build();
  // Simula, calcula recursos y agrega la restauración automática si un dato estaba archivado.
  const tx = await server.prepareTransaction(borrador);
  const { signedTxXdr } = await StellarWalletsKit.signTransaction(tx.toXDR(), {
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
  cargar: (quien: string, apuesta: bigint, salida: number) =>
    invocar<number>(quien, "cargar", arg.direccion(quien), arg.i128(apuesta), arg.u32(salida)),
  despegar: (quien: string) => invocar<Resultado>(quien, "despegar", arg.direccion(quien)),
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
  const h = Math.floor(segundos / 3600);
  const m = Math.floor((segundos % 3600) / 60);
  const s = Math.floor(segundos % 60);
  if (h > 0) return `${h} h ${m} min`;
  if (m > 0) return `${m} min ${s.toString().padStart(2, "0")} s`;
  return `${s} s`;
}
