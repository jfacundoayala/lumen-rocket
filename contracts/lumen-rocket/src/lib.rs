#![no_std]
//! Lumen Rocket, un crash game con todas sus reglas en la cadena.
//!
//! El jugador carga combustible con XLM y elige en qué multiplicador saltar.
//! El contrato sortea el punto de explosión en esa misma transacción y lo
//! aplica recién al despegar, así nadie puede elegir cuándo jugar mirando el
//! resultado. Si el cohete llega a la salida, la banca paga apuesta × salida.
//!
//! La economía es pública y la ejecuta el contrato. La ventaja de la casa vive
//! en `Reglas`, la banca mantiene una reserva para cubrir premios y solo lo que
//! la supera pasa a la tesorería, con un evento `ganancia` por cada envío.

mod almacen;
mod eventos;
mod juego;
mod tipos;

mod test;

use soroban_sdk::{contract, contractimpl, panic_with_error, token, Address, Env, Vec};

pub use juego::{SALIDAS, SALIDA_MAX, SALIDA_MIN};
pub use tipos::*;

#[contract]
pub struct LumenRocket;

#[contractimpl]
impl LumenRocket {
    /// Se ejecuta una sola vez, al desplegar.
    pub fn __constructor(
        env: Env,
        admin: Address,
        token: Address,
        tesoreria: Address,
        reglas: Reglas,
    ) {
        validar_reglas(&env, &reglas);
        almacen::guardar_config(
            &env,
            &Config {
                admin,
                token,
                tesoreria,
                reglas,
            },
        );
        almacen::extender_instancia(&env);
    }

    // ---------- Juego ----------

    /// Paso 1. Apuesta XLM y elige la salida en centésimas (110 = x1.10 ... 5000 = x50).
    /// Con `escudo = true` activas tu escudo diario y si el cohete explota antes
    /// de tu salida la racha no se corta. Se gasta al activarlo y vuelve en 24 h.
    /// El punto de explosión se sortea acá y queda fijo. Ninguna función lo
    /// devuelve antes de despegar, aunque cualquiera puede leerlo del ledger.
    /// Eso no da ventaja porque apuesta y salida ya están fijadas.
    /// Devuelve el último ledger en el que se puede despegar.
    pub fn cargar(
        env: Env,
        jugador: Address,
        apuesta: i128,
        salida_x100: u32,
        escudo: bool,
    ) -> u32 {
        jugador.require_auth();
        let config = almacen::config(&env);

        if !juego::salida_valida(salida_x100) {
            panic_with_error!(&env, Error::SalidaInvalida);
        }
        if apuesta < config.reglas.apuesta_min || apuesta > config.reglas.apuesta_max {
            panic_with_error!(&env, Error::ApuestaFueraDeRango);
        }

        // Un lanzamiento viejo vencido se cierra como evaporado y uno vigente bloquea.
        if let Some(viejo) = almacen::lanzamiento(&env, &jugador) {
            if env.ledger().sequence() <= viejo.vence_en {
                panic_with_error!(&env, Error::LanzamientoPendiente);
            }
            almacen::borrar_lanzamiento(&env, &jugador);
            cerrar_vuelo(&env, &jugador, &viejo, true);
        }

        // El tope se mide contra la banca libre, sin los premios ya reservados.
        let tk = token::Client::new(&env, &config.token);
        let comprometido = almacen::comprometido(&env);
        let libre = sin_desborde(
            &env,
            tk.balance(&env.current_contract_address())
                .checked_sub(comprometido),
        );
        if apuesta > sin_desborde(&env, juego::apuesta_max_por_banca(libre, salida_x100)) {
            panic_with_error!(&env, Error::BancaInsuficiente);
        }
        if escudo {
            if almacen::escudo_listo_en(&env, &jugador) != 0 {
                panic_with_error!(&env, Error::EscudoNoDisponible);
            }
            almacen::gastar_escudo(&env, &jugador);
        }
        tk.transfer(&jugador, env.current_contract_address(), &apuesta);
        // El premio posible queda reservado hasta que el lanzamiento se cierre.
        let premio = sin_desborde(&env, juego::pago(apuesta, salida_x100));
        almacen::guardar_comprometido(&env, sin_desborde(&env, comprometido.checked_add(premio)));

        let vence_en = env.ledger().sequence() + almacen::VENTANA_LANZAMIENTO;
        let lanzamiento = Lanzamiento {
            apuesta,
            salida_x100,
            explosion_x100: juego::sortear_explosion(&env, config.reglas.ventaja_pct),
            cargado_en: env.ledger().sequence(),
            vence_en,
            escudo,
        };
        almacen::guardar_lanzamiento(&env, &jugador, &lanzamiento);

        eventos::Cargado {
            jugador,
            apuesta,
            salida_x100,
            vence_en,
        }
        .publish(&env);
        almacen::extender_instancia(&env);
        vence_en
    }

    /// Paso 2. Despega. Si la explosión llega a tu salida, cobras apuesta × salida.
    /// Si pasaron los 15 minutos, el combustible se evaporó y la apuesta queda en la banca.
    pub fn despegar(env: Env, jugador: Address) -> Resultado {
        jugador.require_auth();
        let lanzamiento = match almacen::lanzamiento(&env, &jugador) {
            Some(l) => l,
            None => panic_with_error!(&env, Error::SinLanzamiento),
        };
        // Carga y despegue nunca comparten transacción. Si pudieran, un contrato
        // intermediario vería el resultado y revertiría todo cada vez que pierde.
        if env.ledger().sequence() <= lanzamiento.cargado_en {
            panic_with_error!(&env, Error::DespegueAnticipado);
        }
        almacen::borrar_lanzamiento(&env, &jugador);
        let evaporado = env.ledger().sequence() > lanzamiento.vence_en;
        let resultado = cerrar_vuelo(&env, &jugador, &lanzamiento, evaporado);
        almacen::extender_instancia(&env);
        resultado
    }

    /// Cierra como evaporado un lanzamiento que ya venció. No pide firma porque el
    /// resultado ya no depende de nadie: pasados los 15 minutos el combustible se
    /// perdió y despegar daría lo mismo. Así un lanzamiento abandonado corta la
    /// racha, suma al perfil y manda su ganancia a la tesorería sin esperar al jugador.
    pub fn cerrar_vencido(env: Env, jugador: Address) -> Resultado {
        let lanzamiento = match almacen::lanzamiento(&env, &jugador) {
            Some(l) => l,
            None => panic_with_error!(&env, Error::SinLanzamiento),
        };
        if env.ledger().sequence() <= lanzamiento.vence_en {
            panic_with_error!(&env, Error::LanzamientoVigente);
        }
        almacen::borrar_lanzamiento(&env, &jugador);
        let resultado = cerrar_vuelo(&env, &jugador, &lanzamiento, true);
        almacen::extender_instancia(&env);
        resultado
    }

    // ---------- Banca ----------

    /// Cualquiera puede sumar XLM a la banca.
    pub fn depositar_banca(env: Env, de: Address, monto: i128) {
        de.require_auth();
        if monto <= 0 {
            panic_with_error!(&env, Error::MontoInvalido);
        }
        let config = almacen::config(&env);
        token::Client::new(&env, &config.token).transfer(
            &de,
            env.current_contract_address(),
            &monto,
        );
        eventos::Deposito { de, monto }.publish(&env);
        almacen::extender_instancia(&env);
    }

    /// Solo el admin puede retirar, y solo lo que supera la reserva y los premios
    /// reservados. Lo que paga premios queda siempre en la banca.
    pub fn retirar_banca(env: Env, a: Address, monto: i128) {
        let config = almacen::config(&env);
        config.admin.require_auth();
        if monto <= 0 {
            panic_with_error!(&env, Error::MontoInvalido);
        }
        // Retirar hacia el propio contrato no mueve nada y dejaría un evento engañoso.
        if a == env.current_contract_address() {
            panic_with_error!(&env, Error::DestinoInvalido);
        }
        let tk = token::Client::new(&env, &config.token);
        let piso = piso_de_banca(&env, &config);
        let disponible = tk
            .balance(&env.current_contract_address())
            .checked_sub(piso);
        if monto > sin_desborde(&env, disponible) {
            panic_with_error!(&env, Error::RetiroSobreReserva);
        }
        tk.transfer(&env.current_contract_address(), &a, &monto);
        eventos::Retiro { a, monto }.publish(&env);
        almacen::extender_instancia(&env);
    }

    /// Solo el admin cambia las reglas. Rigen desde la próxima carga y los
    /// lanzamientos ya sorteados no cambian.
    pub fn set_reglas(env: Env, reglas: Reglas) {
        let mut config = almacen::config(&env);
        config.admin.require_auth();
        validar_reglas(&env, &reglas);
        if reglas.reserva < config.reglas.reserva {
            panic_with_error!(&env, Error::ReservaEnBaja);
        }
        config.reglas = reglas.clone();
        almacen::guardar_config(&env, &config);
        eventos::ReglasNuevas { reglas }.publish(&env);
        almacen::extender_instancia(&env);
    }

    // ---------- Lectura ----------

    /// Lanzamiento pendiente, sin el punto de explosión.
    pub fn lanzamiento(env: Env, jugador: Address) -> Option<LanzamientoPublico> {
        almacen::lanzamiento(&env, &jugador).map(|l| LanzamientoPublico {
            apuesta: l.apuesta,
            salida_x100: l.salida_x100,
            vence_en: l.vence_en,
            escudo: l.escudo,
        })
    }

    /// 0 si tu escudo diario está disponible, o el ledger en que vuelve.
    pub fn escudo(env: Env, jugador: Address) -> u32 {
        almacen::escudo_listo_en(&env, &jugador)
    }

    /// Racha vigente. `actual` vale 0 si pasaron más de 24 h desde la última jugada.
    pub fn racha(env: Env, jugador: Address) -> Racha {
        Racha {
            actual: almacen::racha_vigente(&env, &jugador),
            ultimo_ledger: almacen::ultimo_ledger_racha(&env, &jugador),
        }
    }

    pub fn perfil(env: Env, jugador: Address) -> Perfil {
        almacen::perfil(&env, &jugador)
    }

    /// Apuesta máxima aceptada hoy para una salida (límite del admin y de la banca).
    pub fn apuesta_max(env: Env, salida_x100: u32) -> i128 {
        let config = almacen::config(&env);
        let banca =
            token::Client::new(&env, &config.token).balance(&env.current_contract_address());
        let libre = sin_desborde(&env, banca.checked_sub(almacen::comprometido(&env)));
        let por_banca = sin_desborde(&env, juego::apuesta_max_por_banca(libre, salida_x100));
        if por_banca < config.reglas.apuesta_max {
            por_banca
        } else {
            config.reglas.apuesta_max
        }
    }

    pub fn config(env: Env) -> Config {
        almacen::config(&env)
    }

    /// Saldo actual de la banca (incluye apuestas pendientes y premios reservados).
    pub fn banca(env: Env) -> i128 {
        let config = almacen::config(&env);
        token::Client::new(&env, &config.token).balance(&env.current_contract_address())
    }

    /// Premios reservados para los lanzamientos sin cerrar. La banca nunca baja de
    /// este monto.
    pub fn comprometido(env: Env) -> i128 {
        almacen::comprometido(&env)
    }

    /// Total enviado a la tesorería de Lumen desde el despliegue.
    pub fn ganancia_total(env: Env) -> i128 {
        almacen::ganancia_total(&env)
    }

    pub fn ultimos_vuelos(env: Env) -> Vec<u32> {
        almacen::ultimos(&env)
    }

    pub fn top10(env: Env) -> Vec<Puesto> {
        almacen::top10(&env)
    }

    /// Ranking semanal. `atras = 0` es esta semana, `1` la pasada.
    /// Las anteriores ya se borraron solas (almacenamiento temporal).
    pub fn top_semana(env: Env, atras: u32) -> Semana {
        let actual = almacen::semana_actual(&env);
        let numero = actual.saturating_sub(atras);
        let top = if atras <= 1 && atras <= actual {
            almacen::top_semana(&env, numero)
        } else {
            Vec::new(&env)
        };
        Semana {
            numero,
            termina_en: almacen::fin_de_semana(numero),
            top,
        }
    }
}

/// Resuelve un vuelo. Paga si ganó y actualiza perfil, racha, Top 10 e historial.
fn cerrar_vuelo(env: &Env, jugador: &Address, l: &Lanzamiento, evaporado: bool) -> Resultado {
    let gano = !evaporado && l.explosion_x100 >= l.salida_x100;
    // El escudo no devuelve dinero, así nunca vuelve rentable jugar con muchas
    // cuentas. Lo que protege es la racha.
    let escudo = !gano && !evaporado && l.escudo;
    let config = almacen::config(env);
    let tk = token::Client::new(env, &config.token);
    // El vuelo se cierra y su premio deja de estar reservado.
    let premio = sin_desborde(env, juego::pago(l.apuesta, l.salida_x100));
    let comprometido = almacen::comprometido(env).checked_sub(premio);
    almacen::guardar_comprometido(env, sin_desborde(env, comprometido));
    let mut pago = 0;
    if gano {
        // El premio estuvo reservado desde la carga, así que la banca lo cubre entero.
        pago = premio;
        tk.transfer(&env.current_contract_address(), jugador, &pago);
    } else {
        // Lo perdido rellena la banca hasta su piso y lo que sobra es ganancia de Lumen.
        let banca = tk.balance(&env.current_contract_address());
        let monto = juego::ganancia_de(l.apuesta, banca, piso_de_banca(env, &config));
        if monto > 0 {
            tk.transfer(&env.current_contract_address(), &config.tesoreria, &monto);
            let total = sin_desborde(env, almacen::ganancia_total(env).checked_add(monto));
            almacen::guardar_ganancia_total(env, total);
            eventos::Ganancia { monto, total }.publish(env);
        }
    }

    // La racha suma con x2 o más y x1.5 la mantiene. Perder la corta salvo que
    // el escudo la proteja, y evaporarse la corta siempre.
    let previa = almacen::racha_vigente(env, jugador);
    let racha = if escudo {
        previa
    } else if !gano {
        0
    } else if l.salida_x100 >= juego::SALIDA_MIN_RACHA {
        previa + 1
    } else {
        previa
    };
    almacen::guardar_racha(env, jugador, racha);

    let mut p = almacen::perfil(env, jugador);
    p.vuelos += 1;
    p.apostado += l.apuesta;
    if gano {
        p.ganados += 1;
        p.cobrado += pago;
    }
    if evaporado {
        p.evaporados += 1;
    }
    if l.escudo {
        p.escudos_usados += 1;
    }
    if racha > previa {
        // El ranking de la semana (temporal) se actualiza con cada racha que crece.
        let semana = almacen::semana_actual(env);
        let top = juego::actualizar_top(env, almacen::top_semana(env, semana), jugador, racha);
        almacen::guardar_top_semana(env, semana, &top);
    }
    if racha > p.mejor_racha {
        p.mejor_racha = racha;
        let top = juego::actualizar_top(env, almacen::top10(env), jugador, racha);
        almacen::guardar_top10(env, &top);
    }
    almacen::guardar_perfil(env, jugador, &p);

    if !evaporado {
        let ultimos = juego::agregar_ultimo(almacen::ultimos(env), l.explosion_x100);
        almacen::guardar_ultimos(env, &ultimos);
    }

    eventos::Vuelo {
        jugador: jugador.clone(),
        gano,
        evaporado,
        salida_x100: l.salida_x100,
        explosion_x100: l.explosion_x100,
        pago,
        escudo,
        racha,
    }
    .publish(env);

    Resultado {
        gano,
        evaporado,
        salida_x100: l.salida_x100,
        explosion_x100: l.explosion_x100,
        pago,
        escudo,
        racha,
    }
}

/// Lo que la banca nunca entrega: la reserva o los premios reservados, lo que
/// sea mayor. La reserva ya está para pagar premios, así que no se suman.
fn piso_de_banca(env: &Env, config: &Config) -> i128 {
    config.reglas.reserva.max(almacen::comprometido(env))
}

/// Una cuenta de montos que no entra en un i128 corta con `Desborde`, un error
/// propio, en vez de un panic genérico.
fn sin_desborde(env: &Env, valor: Option<i128>) -> i128 {
    match valor {
        Some(v) => v,
        None => panic_with_error!(env, Error::Desborde),
    }
}

fn validar_reglas(env: &Env, r: &Reglas) {
    if !juego::ventaja_valida(r.ventaja_pct) {
        panic_with_error!(env, Error::VentajaInvalida);
    }
    if r.apuesta_min <= 0 || r.apuesta_max < r.apuesta_min || r.reserva < 0 {
        panic_with_error!(env, Error::ReglasInvalidas);
    }
}
