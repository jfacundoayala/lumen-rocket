use soroban_sdk::{contracterror, contracttype, Address, Vec};

/// Errores del juego. El número es lo que ve el frontend.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// La salida elegida está fuera de x1.10 a x50.00.
    SalidaInvalida = 1,
    /// La apuesta está fuera del mínimo o del máximo.
    ApuestaFueraDeRango = 2,
    /// Ya tienes un lanzamiento cargado: despega primero.
    LanzamientoPendiente = 3,
    /// No hay ningún lanzamiento cargado (o ya se borró).
    SinLanzamiento = 4,
    /// La banca no puede cubrir ese premio.
    BancaInsuficiente = 5,
    /// Monto inválido (cero o negativo).
    MontoInvalido = 6,
    /// Reglas inválidas (límites de apuesta o reserva).
    ReglasInvalidas = 7,
    /// El escudo diario ya se usó: vuelve 24 h después de activarlo.
    EscudoNoDisponible = 8,
    /// La ventaja de la casa está fuera del rango permitido.
    VentajaInvalida = 9,
}

/// Reglas económicas del juego. Las fija el constructor y solo el admin las cambia.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Reglas {
    pub apuesta_min: i128,
    pub apuesta_max: i128,
    /// Saldo que la banca conserva para pagar premios. Lo perdido por los
    /// jugadores rellena primero la banca hasta este monto y el resto es ganancia.
    pub reserva: i128,
    /// Ventaja de la casa en %. La chance de llegar a ×m es (100 − ventaja)/100 ÷ m.
    pub ventaja_pct: u32,
}

/// Configuración global (vive en el almacenamiento de instancia).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub admin: Address,
    /// Contrato del token con el que se apuesta (XLM nativo vía SAC).
    pub token: Address,
    /// Cuenta de Lumen donde se acumula la ganancia de la casa.
    pub tesoreria: Address,
    pub reglas: Reglas,
}

/// Lanzamiento cargado y todavía sin despegar (almacenamiento temporal).
/// `explosion_x100` es secreto: ninguna función pública lo devuelve antes de despegar.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Lanzamiento {
    pub apuesta: i128,
    pub salida_x100: u32,
    pub explosion_x100: u32,
    /// Último ledger en el que todavía se puede despegar.
    pub vence_en: u32,
    /// true si el jugador activó su escudo diario en este lanzamiento.
    pub escudo: bool,
}

/// Lo que se puede mostrar de un lanzamiento pendiente (sin la explosión).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct LanzamientoPublico {
    pub apuesta: i128,
    pub salida_x100: u32,
    pub vence_en: u32,
    pub escudo: bool,
}

/// Racha actual del jugador (almacenamiento temporal).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Racha {
    pub actual: u32,
    /// Ledger de la última jugada: la racha se apaga 24 h después.
    pub ultimo_ledger: u32,
}

/// Estadísticas del jugador (almacenamiento persistente).
#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Perfil {
    pub mejor_racha: u32,
    pub vuelos: u32,
    pub ganados: u32,
    pub evaporados: u32,
    pub escudos_usados: u32,
    pub apostado: i128,
    pub cobrado: i128,
}

/// Resultado de despegar.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Resultado {
    pub gano: bool,
    /// true si el lanzamiento venció antes de despegar.
    pub evaporado: bool,
    pub salida_x100: u32,
    pub explosion_x100: u32,
    pub pago: i128,
    /// Lo que devolvió el escudo si el cohete explotó antes de tu salida.
    pub reembolso: i128,
    pub racha: u32,
}

/// Un puesto del Top 10 de rachas.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Puesto {
    pub jugador: Address,
    pub racha: u32,
}

/// Claves del almacenamiento de instancia (estado global).
#[contracttype]
#[derive(Clone)]
pub enum ClaveGlobal {
    Config,
    Top10,
    Ultimos,
    /// Total enviado a la tesorería desde el despliegue.
    Ganancia,
}

/// Ranking de una semana (almacenamiento temporal: se borra solo).
#[contracttype]
#[derive(Clone)]
pub enum ClaveSemana {
    Top(u32),
}

/// Lo que devuelve `top_semana`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Semana {
    /// Número de semana (ledger / ledgers por semana).
    pub numero: u32,
    /// Último ledger de esa semana.
    pub termina_en: u32,
    pub top: Vec<Puesto>,
}

/// Claves por jugador (temporal o persistente según el dato).
#[contracttype]
#[derive(Clone)]
pub enum ClaveJugador {
    Lanzamiento(Address),
    Racha(Address),
    Perfil(Address),
    /// Ledger en que se usó el escudo diario (temporal: si no existe, está disponible).
    Escudo(Address),
}
