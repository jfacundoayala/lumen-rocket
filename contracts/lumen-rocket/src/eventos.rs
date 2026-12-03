//! Eventos que escucha el frontend.

use soroban_sdk::{contractevent, Address};

/// Se cargó un lanzamiento (no incluye la explosión: es secreta).
#[contractevent(topics = ["cargado"])]
pub struct Cargado {
    #[topic]
    pub jugador: Address,
    pub apuesta: i128,
    pub salida_x100: u32,
    pub vence_en: u32,
}

/// Parte de una apuesta perdida pasó de la banca a la tesorería de Lumen.
#[contractevent(topics = ["ganancia"])]
pub struct Ganancia {
    pub monto: i128,
    /// Acumulado desde el despliegue.
    pub total: i128,
}

/// El cohete despegó (o se evaporó sin despegar).
#[contractevent(topics = ["vuelo"])]
pub struct Vuelo {
    #[topic]
    pub jugador: Address,
    pub gano: bool,
    pub evaporado: bool,
    pub salida_x100: u32,
    pub explosion_x100: u32,
    pub pago: i128,
    pub reembolso: i128,
    pub racha: u32,
}
