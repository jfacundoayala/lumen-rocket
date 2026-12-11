//! Almacenamiento y TTL de Lumen Rocket.
//!
//! Regla de oro. El TTL limpia y el contrato decide. Cualquiera puede extender el TTL
//! de cualquier entrada, así que los vencimientos del juego (15 min del lanzamiento,
//! 24 h de la racha) se verifican con números de ledger guardados en el dato.
//! El TTL solo garantiza que lo vencido desaparezca solo y no cueste renta.

use soroban_sdk::{Address, Env, Vec};

use crate::tipos::{
    ClaveGlobal, ClaveJugador, ClaveSemana, Config, Lanzamiento, Perfil, Puesto, Racha,
};

/// ~5 s por ledger → 17.280 ledgers por día.
pub const LEDGERS_DIA: u32 = 17_280;
pub const LEDGERS_HORA: u32 = 720;

/// Ventana para despegar de 15 minutos (regla del juego).
pub const VENTANA_LANZAMIENTO: u32 = 180;
/// TTL mínimo del lanzamiento, la ventana + 1 hora de margen. Es persistente, así
/// que la red le da al menos su mínimo para persistentes. Pasado el TTL se archiva,
/// no se borra, y se restaura solo cuando el contrato lo cierra.
pub const TTL_LANZAMIENTO: u32 = VENTANA_LANZAMIENTO + LEDGERS_HORA;

/// La racha se apaga si no juegas en 24 h (regla del juego).
pub const VENTANA_RACHA: u32 = LEDGERS_DIA;
/// TTL de la racha, la ventana + 1 hora de margen.
pub const TTL_RACHA: u32 = VENTANA_RACHA + LEDGERS_HORA;

/// El escudo diario se recarga 24 h después de usarlo.
pub const VENTANA_ESCUDO: u32 = LEDGERS_DIA;
/// TTL del registro de uso, la ventana + 1 hora. Al vencer se borra solo y el
/// escudo vuelve a estar disponible sin que nadie tenga que "recargarlo".
pub const TTL_ESCUDO: u32 = VENTANA_ESCUDO + LEDGERS_HORA;

/// Temporadas. El ranking de cada semana vive en almacenamiento temporal hasta
/// el final de la semana siguiente (para que se vea "la semana pasada") y después
/// se borra solo. No hay código de limpieza ni nadie que pague por guardarlo.
pub const LEDGERS_SEMANA: u32 = 7 * LEDGERS_DIA;

/// El perfil del jugador se extiende a 30 días cada vez que juega (si le quedan < 29).
/// Si deja de jugar se archiva (no se borra) y se restaura solo cuando vuelve.
pub const PERFIL_UMBRAL: u32 = 29 * LEDGERS_DIA;
pub const PERFIL_EXTENDER_A: u32 = 30 * LEDGERS_DIA;

/// Instancia (config, ganancia acumulada, premios reservados, top 10, últimos vuelos
/// y el código del contrato).
pub const INSTANCIA_UMBRAL: u32 = 29 * LEDGERS_DIA;
pub const INSTANCIA_EXTENDER_A: u32 = 30 * LEDGERS_DIA;

// ---------- Instancia (estado global) ----------

/// Se llama en cada invocación y mantiene vivo el contrato y su estado global.
pub fn extender_instancia(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCIA_UMBRAL, INSTANCIA_EXTENDER_A);
}

pub fn config(env: &Env) -> Config {
    env.storage().instance().get(&ClaveGlobal::Config).unwrap()
}

pub fn ganancia_total(env: &Env) -> i128 {
    env.storage()
        .instance()
        .get(&ClaveGlobal::Ganancia)
        .unwrap_or(0)
}

pub fn guardar_ganancia_total(env: &Env, total: i128) {
    env.storage().instance().set(&ClaveGlobal::Ganancia, &total);
}

/// Premios reservados para los lanzamientos sin cerrar. Esa parte de la banca ya
/// tiene dueño: no cuenta para el tope de apuesta ni se puede retirar.
pub fn comprometido(env: &Env) -> i128 {
    env.storage()
        .instance()
        .get(&ClaveGlobal::Comprometido)
        .unwrap_or(0)
}

pub fn guardar_comprometido(env: &Env, monto: i128) {
    env.storage()
        .instance()
        .set(&ClaveGlobal::Comprometido, &monto);
}

pub fn guardar_config(env: &Env, config: &Config) {
    env.storage().instance().set(&ClaveGlobal::Config, config);
}

pub fn top10(env: &Env) -> Vec<Puesto> {
    env.storage()
        .instance()
        .get(&ClaveGlobal::Top10)
        .unwrap_or(Vec::new(env))
}

pub fn guardar_top10(env: &Env, top: &Vec<Puesto>) {
    env.storage().instance().set(&ClaveGlobal::Top10, top);
}

pub fn ultimos(env: &Env) -> Vec<u32> {
    env.storage()
        .instance()
        .get(&ClaveGlobal::Ultimos)
        .unwrap_or(Vec::new(env))
}

pub fn guardar_ultimos(env: &Env, ultimos: &Vec<u32>) {
    env.storage().instance().set(&ClaveGlobal::Ultimos, ultimos);
}

// ---------- Lanzamiento pendiente (persistente) ----------
//
// Dura 15 minutos pero es persistente. Guarda una apuesta cobrada y un resultado
// que todavía no se registró, y eso no puede desaparecer sin cerrarse. Si fuera
// temporal, un jugador que ve en el ledger que va a perder podría no despegar,
// esperar a que la red lo borre y conservar su racha. Persistente, la red lo
// archiva y el contrato lo cierra como evaporado en la próxima carga o con
// `cerrar_vencido`. El contrato es quien lo borra, siempre.

pub fn lanzamiento(env: &Env, jugador: &Address) -> Option<Lanzamiento> {
    env.storage()
        .persistent()
        .get(&ClaveJugador::Lanzamiento(jugador.clone()))
}

pub fn guardar_lanzamiento(env: &Env, jugador: &Address, l: &Lanzamiento) {
    let clave = ClaveJugador::Lanzamiento(jugador.clone());
    env.storage().persistent().set(&clave, l);
    // TTL fijo desde la carga, no se vuelve a extender nunca.
    env.storage()
        .persistent()
        .extend_ttl(&clave, TTL_LANZAMIENTO, TTL_LANZAMIENTO);
}

pub fn borrar_lanzamiento(env: &Env, jugador: &Address) {
    env.storage()
        .persistent()
        .remove(&ClaveJugador::Lanzamiento(jugador.clone()));
}

// ---------- Racha (temporal) ----------

/// Racha vigente. Si pasaron más de 24 h desde la última jugada, vale 0
/// aunque la entrada siga viva (alguien pudo haber extendido su TTL).
pub fn racha_vigente(env: &Env, jugador: &Address) -> u32 {
    let r: Option<Racha> = env
        .storage()
        .temporary()
        .get(&ClaveJugador::Racha(jugador.clone()));
    match r {
        Some(r) if env.ledger().sequence() <= r.ultimo_ledger + VENTANA_RACHA => r.actual,
        _ => 0,
    }
}

/// Ledger de la última jugada (0 si no hay racha guardada).
pub fn ultimo_ledger_racha(env: &Env, jugador: &Address) -> u32 {
    let r: Option<Racha> = env
        .storage()
        .temporary()
        .get(&ClaveJugador::Racha(jugador.clone()));
    r.map(|r| r.ultimo_ledger).unwrap_or(0)
}

pub fn guardar_racha(env: &Env, jugador: &Address, actual: u32) {
    let clave = ClaveJugador::Racha(jugador.clone());
    let r = Racha {
        actual,
        ultimo_ledger: env.ledger().sequence(),
    };
    env.storage().temporary().set(&clave, &r);
    // Cada jugada renueva las 24 h.
    env.storage()
        .temporary()
        .extend_ttl(&clave, TTL_RACHA, TTL_RACHA);
}

// ---------- Ranking semanal (temporal) ----------

pub fn semana_actual(env: &Env) -> u32 {
    env.ledger().sequence() / LEDGERS_SEMANA
}

pub fn fin_de_semana(numero: u32) -> u32 {
    (numero + 1) * LEDGERS_SEMANA - 1
}

pub fn top_semana(env: &Env, numero: u32) -> Vec<Puesto> {
    env.storage()
        .temporary()
        .get(&ClaveSemana::Top(numero))
        .unwrap_or(Vec::new(env))
}

pub fn guardar_top_semana(env: &Env, numero: u32, top: &Vec<Puesto>) {
    let clave = ClaveSemana::Top(numero);
    env.storage().temporary().set(&clave, top);
    // Vive hasta el final de la semana siguiente (+1 h de margen).
    let vida = fin_de_semana(numero + 1) - env.ledger().sequence() + LEDGERS_HORA;
    env.storage().temporary().extend_ttl(&clave, vida, vida);
}

// ---------- Escudo diario (temporal) ----------

/// 0 si el escudo está disponible, o el primer ledger en que vuelve a estarlo.
/// Se decide con el ledger guardado, no con la existencia de la entrada.
pub fn escudo_listo_en(env: &Env, jugador: &Address) -> u32 {
    let usado: Option<u32> = env
        .storage()
        .temporary()
        .get(&ClaveJugador::Escudo(jugador.clone()));
    match usado {
        Some(u) if env.ledger().sequence() <= u + VENTANA_ESCUDO => u + VENTANA_ESCUDO + 1,
        _ => 0,
    }
}

pub fn gastar_escudo(env: &Env, jugador: &Address) {
    let clave = ClaveJugador::Escudo(jugador.clone());
    env.storage()
        .temporary()
        .set(&clave, &env.ledger().sequence());
    env.storage()
        .temporary()
        .extend_ttl(&clave, TTL_ESCUDO, TTL_ESCUDO);
}

// ---------- Perfil (persistente) ----------

pub fn perfil(env: &Env, jugador: &Address) -> Perfil {
    env.storage()
        .persistent()
        .get(&ClaveJugador::Perfil(jugador.clone()))
        .unwrap_or_default()
}

pub fn guardar_perfil(env: &Env, jugador: &Address, p: &Perfil) {
    let clave = ClaveJugador::Perfil(jugador.clone());
    env.storage().persistent().set(&clave, p);
    env.storage()
        .persistent()
        .extend_ttl(&clave, PERFIL_UMBRAL, PERFIL_EXTENDER_A);
}
