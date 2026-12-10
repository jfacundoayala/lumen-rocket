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
    /// Ya tienes un lanzamiento cargado. Despega primero.
    LanzamientoPendiente = 3,
    /// No hay ningún lanzamiento cargado (o ya se borró).
    SinLanzamiento = 4,
    /// La banca no puede cubrir ese premio.
    BancaInsuficiente = 5,
    /// Monto inválido (cero o negativo).
    MontoInvalido = 6,
    /// Reglas inválidas (límites de apuesta o reserva).
    ReglasInvalidas = 7,
    /// El escudo diario ya se usó y vuelve 24 h después de activarlo.
    EscudoNoDisponible = 8,
    /// La ventaja de la casa está fuera del rango permitido.
    VentajaInvalida = 9,
    /// Se intentó despegar en el mismo ledger de la carga.
    DespegueAnticipado = 10,
    /// El retiro dejaría la banca por debajo de la reserva.
    RetiroSobreReserva = 11,
    /// La reserva solo puede subir.
    ReservaEnBaja = 12,
    /// El lanzamiento todavía está dentro de sus 15 minutos y no se puede cerrar.
    LanzamientoVigente = 13,
    /// Una cuenta de montos no entra en un i128 (montos imposibles en la práctica).
    Desborde = 14,
    /// El destino del retiro es el propio contrato.
    DestinoInvalido = 15,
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

/// Lanzamiento cargado y todavía sin despegar (almacenamiento persistente).
/// Ninguna función pública devuelve `explosion_x100` antes de despegar. Queda en el
/// ledger, pero leerlo no sirve porque apuesta y salida ya están fijadas.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Lanzamiento {
    pub apuesta: i128,
    pub salida_x100: u32,
    pub explosion_x100: u32,
    /// Ledger de la carga. Despegar exige un ledger posterior.
    pub cargado_en: u32,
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
    /// Ledger de la última jugada. La racha se apaga 24 h después.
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
    /// true si el escudo absorbió la derrota y la racha sigue en pie.
    pub escudo: bool,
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
    /// Suma de los premios posibles de los lanzamientos sin cerrar.
    Comprometido,
}

/// Ranking de una semana (almacenamiento temporal, se borra solo).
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
    /// Ledger en que se usó el escudo diario (temporal, si no existe está disponible).
    Escudo(Address),
}
