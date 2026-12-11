//! Reglas puras del juego. Salidas válidas, sorteo de la explosión, pagos y Top 10.

use soroban_sdk::{Address, Env, Vec};

use crate::tipos::Puesto;

/// Salida libre en centésimas, de x1.10 a x50.00.
pub const SALIDA_MIN: u32 = 110;
pub const SALIDA_MAX: u32 = 5_000;
/// Salidas de referencia (botones rápidos del frontend y tests de probabilidad).
pub const SALIDAS: [u32; 5] = [150, 200, 300, 500, 1000];

/// Rango permitido para la ventaja de la casa, en %.
pub const VENTAJA_MIN: u32 = 1;
pub const VENTAJA_MAX: u32 = 20;
/// El sorteo usa un entero uniforme entre 1 y RANGO.
const RANGO: u64 = 1_000_000;
/// Tope del punto de explosión en x1000.
pub const EXPLOSION_MAX: u32 = 100_000;

/// Solo cuentan para la racha los vuelos ganados con salida x2 o más.
pub const SALIDA_MIN_RACHA: u32 = 200;
/// Un premio posible no puede superar este % del saldo de la banca.
pub const TOPE_BANCA_PCT: i128 = 5;

pub const TAM_TOP: u32 = 10;
pub const TAM_ULTIMOS: u32 = 10;

pub fn salida_valida(salida_x100: u32) -> bool {
    (SALIDA_MIN..=SALIDA_MAX).contains(&salida_x100)
}

pub fn ventaja_valida(ventaja_pct: u32) -> bool {
    (VENTAJA_MIN..=VENTAJA_MAX).contains(&ventaja_pct)
}

/// Punto de explosión en centésimas (100 = x1.00).
///
/// Con r uniforme en [1, RANGO] y retorno R = 100 − ventaja,
/// explosion = R·RANGO / r (en centésimas). P(explosion ≥ m) = (R/100)/m.
/// Con ventaja 5 llega a x2 el 47,5 % de las veces y un 5 % explota en la plataforma.
pub fn sortear_explosion(env: &Env, ventaja_pct: u32) -> u32 {
    let r: u64 = env.prng().gen_range(1..=RANGO);
    explosion_desde(r, ventaja_pct)
}

/// Separado del PRNG para poder testear la fórmula.
pub fn explosion_desde(r: u64, ventaja_pct: u32) -> u32 {
    let retorno = (100 - ventaja_pct) as u64; // ya está en "centésimas de x1"
    let e = retorno * RANGO / r;
    if e > EXPLOSION_MAX as u64 {
        EXPLOSION_MAX
    } else {
        e as u32
    }
}

/// Premio si gana, apuesta × salida. `None` si la cuenta no entra en un i128.
pub fn pago(apuesta: i128, salida_x100: u32) -> Option<i128> {
    Some(apuesta.checked_mul(salida_x100 as i128)? / 100)
}

/// Cuánto de una pérdida pasa a la tesorería. Es lo que deja la banca por encima
/// de la reserva, sin superar lo perdido. Si la banca está por debajo, nada.
pub fn ganancia_de(perdido: i128, banca: i128, reserva: i128) -> i128 {
    let excedente = banca - reserva;
    if perdido <= 0 || excedente <= 0 {
        0
    } else if perdido < excedente {
        perdido
    } else {
        excedente
    }
}

/// Apuesta máxima que la banca puede cubrir para una salida dada. `None` si la
/// cuenta no entra en un i128.
pub fn apuesta_max_por_banca(banca: i128, salida_x100: u32) -> Option<i128> {
    // tope de pago = banca × 5 %, y apuesta = tope × 100 / salida. Los dos 100 se
    // cancelan, así no se divide antes de multiplicar ni se pierde precisión.
    Some(banca.checked_mul(TOPE_BANCA_PCT)? / salida_x100 as i128)
}

/// Inserta o mejora al jugador en el Top 10 (ordenado de mayor a menor racha).
/// En empate queda primero quien llegó antes.
pub fn actualizar_top(env: &Env, top: Vec<Puesto>, jugador: &Address, racha: u32) -> Vec<Puesto> {
    if racha == 0 {
        return top;
    }
    // Si ya está con una racha igual o mejor, no cambia nada.
    let mut sin_jugador = Vec::new(env);
    for p in top.iter() {
        if p.jugador == *jugador {
            if p.racha >= racha {
                return top;
            }
        } else {
            sin_jugador.push_back(p);
        }
    }
    let mut nuevo = Vec::new(env);
    let mut insertado = false;
    for p in sin_jugador.iter() {
        if !insertado && racha > p.racha {
            nuevo.push_back(Puesto {
                jugador: jugador.clone(),
                racha,
            });
            insertado = true;
        }
        nuevo.push_back(p);
    }
    if !insertado {
        nuevo.push_back(Puesto {
            jugador: jugador.clone(),
            racha,
        });
    }
    while nuevo.len() > TAM_TOP {
        nuevo.pop_back();
    }
    nuevo
}

/// Agrega un punto de explosión al historial (el más reciente primero).
pub fn agregar_ultimo(mut ultimos: Vec<u32>, explosion_x100: u32) -> Vec<u32> {
    ultimos.push_front(explosion_x100);
    while ultimos.len() > TAM_ULTIMOS {
        ultimos.pop_back();
    }
    ultimos
}
