#![no_std]
//! Lumen Rocket: carga combustible con XLM, elige en qué multiplicador saltar
//! y despega. Si el cohete llega a tu multiplicador antes de explotar, cobras.

mod almacen;
mod tipos;

use soroban_sdk::{contract, contractimpl, panic_with_error, token, Address, Env, Vec};

pub use tipos::*;

#[contract]
pub struct LumenRocket;

#[contractimpl]
impl LumenRocket {
    /// Se ejecuta una sola vez, al desplegar.
    pub fn __constructor(env: Env, admin: Address, token: Address, apuesta_min: i128, apuesta_max: i128) {
        validar_limites(&env, apuesta_min, apuesta_max);
        almacen::guardar_config(
            &env,
            &Config {
                admin,
                token,
                apuesta_min,
                apuesta_max,
            },
        );
        almacen::extender_instancia(&env);
    }

    // ---------- Banca ----------

    /// Cualquiera puede sumar XLM a la banca.
    pub fn depositar_banca(env: Env, de: Address, monto: i128) {
        de.require_auth();
        if monto <= 0 {
            panic_with_error!(&env, Error::MontoInvalido);
        }
        let config = almacen::config(&env);
        token::Client::new(&env, &config.token).transfer(&de, &env.current_contract_address(), &monto);
        almacen::extender_instancia(&env);
    }

    /// Solo el admin puede retirar de la banca.
    pub fn retirar_banca(env: Env, a: Address, monto: i128) {
        let config = almacen::config(&env);
        config.admin.require_auth();
        if monto <= 0 {
            panic_with_error!(&env, Error::MontoInvalido);
        }
        token::Client::new(&env, &config.token).transfer(&env.current_contract_address(), &a, &monto);
        almacen::extender_instancia(&env);
    }

    /// Solo el admin ajusta la apuesta mínima y máxima.
    pub fn set_limites(env: Env, apuesta_min: i128, apuesta_max: i128) {
        let mut config = almacen::config(&env);
        config.admin.require_auth();
        validar_limites(&env, apuesta_min, apuesta_max);
        config.apuesta_min = apuesta_min;
        config.apuesta_max = apuesta_max;
        almacen::guardar_config(&env, &config);
        almacen::extender_instancia(&env);
    }

    // ---------- Lectura ----------

    pub fn config(env: Env) -> Config {
        almacen::config(&env)
    }

    /// Saldo actual de la banca (incluye apuestas pendientes).
    pub fn banca(env: Env) -> i128 {
        let config = almacen::config(&env);
        token::Client::new(&env, &config.token).balance(&env.current_contract_address())
    }

    pub fn ultimos_vuelos(env: Env) -> Vec<u32> {
        almacen::ultimos(&env)
    }

    pub fn top10(env: Env) -> Vec<Puesto> {
        almacen::top10(&env)
    }
}

fn validar_limites(env: &Env, apuesta_min: i128, apuesta_max: i128) {
    if apuesta_min <= 0 || apuesta_max < apuesta_min {
        panic_with_error!(env, Error::LimitesInvalidos);
    }
}
