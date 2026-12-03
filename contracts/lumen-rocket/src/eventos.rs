//! Eventos que escucha el frontend.

use soroban_sdk::{contractevent, Address};

use crate::tipos::Reglas;

/// Se cargó un lanzamiento. El evento no incluye la explosión.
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
    /// true si el escudo absorbió la derrota.
    pub escudo: bool,
    pub racha: u32,
}

/// Alguien sumó XLM a la banca.
#[contractevent(topics = ["deposito"])]
pub struct Deposito {
    #[topic]
    pub de: Address,
    pub monto: i128,
}

/// El admin retiró XLM de la banca.
#[contractevent(topics = ["retiro"])]
pub struct Retiro {
    #[topic]
    pub a: Address,
    pub monto: i128,
}

/// El admin cambió las reglas. Rigen desde la próxima carga.
#[contractevent(topics = ["reglas"])]
pub struct ReglasNuevas {
    pub reglas: Reglas,
}
