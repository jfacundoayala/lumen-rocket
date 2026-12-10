#![cfg(test)]
extern crate std;

use soroban_sdk::{
    testutils::{
        storage::{Instance as _, Persistent as _, Temporary as _},
        Address as _, Ledger, MockAuth, MockAuthInvoke,
    },
    token::{StellarAssetClient, TokenClient},
    Address, Env, IntoVal, Val,
};

use crate::almacen::{
    self, LEDGERS_DIA, LEDGERS_SEMANA, PERFIL_EXTENDER_A, TTL_ESCUDO, TTL_LANZAMIENTO, TTL_RACHA,
    VENTANA_ESCUDO, VENTANA_LANZAMIENTO, VENTANA_RACHA,
};
use crate::juego;
use crate::tipos::{ClaveJugador, ClaveSemana, Error, Lanzamiento, Reglas};
use crate::{LumenRocket, LumenRocketClient};

const XLM: i128 = 10_000_000; // 1 XLM = 10^7 stroops
const VENTAJA: u32 = 5;
const BANCA_INICIAL: i128 = 10_000 * XLM;

fn err(e: Error) -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(e as u32)
}

struct Juego<'a> {
    env: Env,
    rocket: LumenRocketClient<'a>,
    token: TokenClient<'a>,
    admin: Address,
    tesoreria: Address,
}

fn reglas_base() -> Reglas {
    Reglas {
        apuesta_min: XLM,
        apuesta_max: 50 * XLM,
        reserva: BANCA_INICIAL,
        ventaja_pct: VENTAJA,
    }
}

fn preparar() -> Juego<'static> {
    preparar_con(BANCA_INICIAL)
}

/// Despliega el juego con una banca igual a la reserva.
fn preparar_con(banca: i128) -> Juego<'static> {
    preparar_con_reserva(banca, banca)
}

fn preparar_con_reserva(banca: i128, reserva: i128) -> Juego<'static> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|li| {
        li.sequence_number = 1_000;
        li.min_temp_entry_ttl = 16;
        li.min_persistent_entry_ttl = 4_096;
        li.max_entry_ttl = 3_110_400;
    });
    let admin = Address::generate(&env);
    let tesoreria = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let token_id = sac.address();
    let id = env.register(
        LumenRocket,
        (
            admin.clone(),
            token_id.clone(),
            tesoreria.clone(),
            Reglas {
                reserva,
                ..reglas_base()
            },
        ),
    );
    let rocket = LumenRocketClient::new(&env, &id);
    StellarAssetClient::new(&env, &token_id).mint(&admin, &banca);
    rocket.depositar_banca(&admin, &banca);
    let token = TokenClient::new(&env, &token_id);
    Juego {
        env,
        rocket,
        token,
        admin,
        tesoreria,
    }
}

fn jugador(j: &Juego, xlm: i128) -> Address {
    let a = Address::generate(&j.env);
    StellarAssetClient::new(&j.env, &j.token.address).mint(&a, &(xlm * XLM));
    a
}

/// Fuerza el punto de explosión del lanzamiento pendiente (solo para tests).
fn forzar_explosion(j: &Juego, quien: &Address, explosion_x100: u32) {
    j.env.as_contract(&j.rocket.address, || {
        let mut l: Lanzamiento = almacen::lanzamiento(&j.env, quien).unwrap();
        l.explosion_x100 = explosion_x100;
        j.env
            .storage()
            .persistent()
            .set(&ClaveJugador::Lanzamiento(quien.clone()), &l);
    });
}

/// Desde acá solo vale la firma de `quien` para esa llamada (ya no `mock_all_auths`).
fn firma_de(j: &Juego, quien: &Address, fn_name: &str, args: soroban_sdk::Vec<Val>) {
    j.env.mock_auths(&[MockAuth {
        address: quien,
        invoke: &MockAuthInvoke {
            contract: &j.rocket.address,
            fn_name,
            args,
            sub_invokes: &[],
        },
    }]);
}

fn avanzar(j: &Juego, ledgers: u32) {
    j.env.ledger().with_mut(|li| li.sequence_number += ledgers);
}

/// Despega en el ledger siguiente, como pasa en la red. Carga y despegue nunca
/// comparten ledger.
fn despegar(j: &Juego, quien: &Address) -> crate::tipos::Resultado {
    avanzar(j, 1);
    j.rocket.despegar(quien)
}

// ---------- Sorteo ----------

#[test]
fn formula_de_explosion() {
    assert_eq!(juego::explosion_desde(1, 5), juego::EXPLOSION_MAX); // tope x1000
    assert_eq!(juego::explosion_desde(1_000_000, 5), 95); // explota en la plataforma
    assert_eq!(juego::explosion_desde(475_000, 5), 200); // justo x2
    assert_eq!(juego::explosion_desde(475_001, 5), 199); // un poquito menos
    assert_eq!(juego::explosion_desde(95_000, 5), 1_000); // justo x10
    assert_eq!(juego::explosion_desde(450_000, 10), 200); // con ventaja 10, x2 es más difícil
}

#[test]
fn probabilidad_real_cerca_de_retorno_sobre_m() {
    // Sorteamos 100.000 explosiones con el PRNG real del entorno y comparamos
    // la frecuencia de "llegar a xm" con (100 − ventaja) %/m para cada salida.
    let j = preparar();
    j.env.cost_estimate().budget().reset_unlimited();
    let n: u32 = 100_000;
    let mut llegan = [0u32; 5];
    j.env.as_contract(&j.rocket.address, || {
        for _ in 0..n {
            let e = juego::sortear_explosion(&j.env, VENTAJA);
            for (i, s) in juego::SALIDAS.iter().enumerate() {
                if e >= *s {
                    llegan[i] += 1;
                }
            }
        }
    });
    for (i, s) in juego::SALIDAS.iter().enumerate() {
        // esperado en "por diez mil", (100 − ventaja) · 10.000 / s
        let esperado = (100 - VENTAJA as u64) * 10_000 / *s as u64;
        let real = llegan[i] as u64 * 10_000 / n as u64;
        let margen = 60; // ±0,6 puntos (más de 4 desvíos típicos)
        assert!(
            real + margen >= esperado && real <= esperado + margen,
            "salida {}: real {} esperado {} (por diez mil)",
            s,
            real,
            esperado
        );
    }
}

// ---------- Reglas ----------

#[test]
fn gana_y_cobra_apuesta_por_salida() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &(10 * XLM), &300, &false);
    assert_eq!(j.token.balance(&p), 90 * XLM);
    forzar_explosion(&j, &p, 450);
    let r = despegar(&j, &p);
    assert!(r.gano && !r.evaporado);
    assert_eq!(r.pago, 30 * XLM);
    assert_eq!(j.token.balance(&p), 120 * XLM);
    assert_eq!(j.rocket.ultimos_vuelos().get(0), Some(450));
}

#[test]
fn explota_antes_y_pierde() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &(10 * XLM), &200, &false);
    forzar_explosion(&j, &p, 199);
    let r = despegar(&j, &p);
    assert!(!r.gano);
    assert_eq!(r.pago, 0);
    assert_eq!(j.token.balance(&p), 90 * XLM);
}

#[test]
fn explosion_igual_a_la_salida_gana() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &XLM, &500, &false);
    forzar_explosion(&j, &p, 500);
    assert!(despegar(&j, &p).gano);
}

#[test]
fn rechaza_salida_y_apuesta_invalidas() {
    let j = preparar();
    let p = jugador(&j, 100);
    assert_eq!(
        j.rocket.try_cargar(&p, &XLM, &109, &false),
        Err(Ok(err(Error::SalidaInvalida)))
    );
    assert_eq!(
        j.rocket.try_cargar(&p, &XLM, &5_001, &false),
        Err(Ok(err(Error::SalidaInvalida)))
    );
    assert_eq!(
        j.rocket.try_cargar(&p, &(XLM / 2), &200, &false),
        Err(Ok(err(Error::ApuestaFueraDeRango)))
    );
    assert_eq!(
        j.rocket.try_cargar(&p, &(51 * XLM), &200, &false),
        Err(Ok(err(Error::ApuestaFueraDeRango)))
    );
}

#[test]
fn un_solo_lanzamiento_pendiente() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &XLM, &200, &false);
    assert_eq!(
        j.rocket.try_cargar(&p, &XLM, &200, &false),
        Err(Ok(err(Error::LanzamientoPendiente)))
    );
}

#[test]
fn despegar_sin_cargar_falla() {
    let j = preparar();
    let p = jugador(&j, 100);
    assert_eq!(
        j.rocket.try_despegar(&p),
        Err(Ok(err(Error::SinLanzamiento)))
    );
}

/// Contrato que intenta cargar y despegar en una sola transacción para
/// revertir todo cuando pierde. Si funcionara, nunca perdería.
#[soroban_sdk::contract]
struct Atacante;

#[soroban_sdk::contractimpl]
impl Atacante {
    pub fn jugar(env: Env, rocket: Address) {
        let juego = LumenRocketClient::new(&env, &rocket);
        let yo = env.current_contract_address();
        juego.cargar(&yo, &(10 * XLM), &200, &false);
        if !juego.despegar(&yo).gano {
            panic!("perdí, revierto todo");
        }
    }
}

#[test]
fn no_se_puede_despegar_en_la_misma_transaccion() {
    let j = preparar();
    let atacante = j.env.register(Atacante, ());
    StellarAssetClient::new(&j.env, &j.token.address).mint(&atacante, &(100 * XLM));
    let r = AtacanteClient::new(&j.env, &atacante).try_jugar(&j.rocket.address);
    assert!(r.is_err());
    // La apuesta no se movió porque el despegue anticipado revierte la transacción.
    assert_eq!(j.token.balance(&atacante), 100 * XLM);
}

#[test]
fn despegar_en_el_mismo_ledger_falla() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &(10 * XLM), &200, &false);
    assert_eq!(
        j.rocket.try_despegar(&p),
        Err(Ok(err(Error::DespegueAnticipado)))
    );
    avanzar(&j, 1);
    assert!(j.rocket.try_despegar(&p).is_ok());
}

#[test]
fn la_banca_limita_la_apuesta() {
    assert_eq!(preparar().rocket.apuesta_max(&1_000), 50 * XLM);
    // Banca 10.000 XLM → premio máximo 500 XLM → a x10 la apuesta máxima es 50 XLM.
    let j = preparar_con(1_000 * XLM);
    // Banca 1.000 XLM → premio máximo 50 XLM → a x10 la apuesta máxima es 5 XLM.
    assert_eq!(j.rocket.apuesta_max(&1_000), 5 * XLM);
    let p = jugador(&j, 100);
    assert_eq!(
        j.rocket.try_cargar(&p, &(6 * XLM), &1_000, &false),
        Err(Ok(err(Error::BancaInsuficiente)))
    );
    j.rocket.cargar(&p, &(5 * XLM), &1_000, &false);
}

#[test]
fn el_lanzamiento_publico_no_revela_la_explosion() {
    let j = preparar();
    let p = jugador(&j, 100);
    let vence = j.rocket.cargar(&p, &(2 * XLM), &500, &false);
    let l = j.rocket.lanzamiento(&p).unwrap();
    assert_eq!(
        (l.apuesta, l.salida_x100, l.vence_en),
        (2 * XLM, 500, vence)
    );
}

// ---------- Premios reservados ----------

#[test]
fn los_premios_pendientes_achican_el_tope_de_apuesta() {
    let j = preparar();
    let a = jugador(&j, 100);
    let b = jugador(&j, 100);
    j.rocket.cargar(&a, &(10 * XLM), &5_000, &false);
    assert_eq!(j.rocket.comprometido(), 500 * XLM);
    // Banca 10.010 con 500 reservados → 9.510 libres → premio máximo 475,5 → a x50, 9,51 XLM.
    assert_eq!(j.rocket.apuesta_max(&5_000), 951 * XLM / 100);
    assert_eq!(
        j.rocket.try_cargar(&b, &(10 * XLM), &5_000, &false),
        Err(Ok(err(Error::BancaInsuficiente)))
    );
}

#[test]
fn muchos_jugadores_a_la_vez_cobran_su_premio_entero() {
    // Sin reserva, cada uno carga lo máximo que acepta el contrato y todos ganan.
    // Antes el tope se medía contra la banca entera y los últimos cobraban menos.
    let j = preparar_con_reserva(1_000 * XLM, 0);
    let mut cargados = std::vec::Vec::new();
    for _ in 0..40 {
        let apuesta = j.rocket.apuesta_max(&200);
        if apuesta < XLM {
            break;
        }
        let p = jugador(&j, 100);
        j.rocket.cargar(&p, &apuesta, &200, &false);
        forzar_explosion(&j, &p, 200);
        cargados.push((p, apuesta));
    }
    assert!(cargados.len() >= 30);
    avanzar(&j, 1);
    for (p, apuesta) in cargados.iter() {
        assert_eq!(j.rocket.despegar(p).pago, 2 * apuesta);
    }
    assert_eq!(j.rocket.comprometido(), 0);
}

#[test]
fn el_admin_no_puede_retirar_premios_reservados() {
    // Con reserva 0, antes el admin podía vaciar la banca con un premio pendiente.
    let j = preparar_con_reserva(1_000 * XLM, 0);
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &XLM, &5_000, &false); // premio posible de 50 XLM
    let destino = Address::generate(&j.env);
    assert_eq!(
        j.rocket.try_retirar_banca(&destino, &(952 * XLM)),
        Err(Ok(err(Error::RetiroSobreReserva)))
    );
    j.rocket.retirar_banca(&destino, &(951 * XLM));
    forzar_explosion(&j, &p, 5_000);
    assert_eq!(despegar(&j, &p).pago, 50 * XLM);
    assert_eq!(j.rocket.banca(), 0);
}

#[test]
fn cerrar_un_vuelo_libera_su_premio() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &(10 * XLM), &300, &false);
    assert_eq!(j.rocket.comprometido(), 30 * XLM);
    forzar_explosion(&j, &p, 150);
    despegar(&j, &p);
    assert_eq!(j.rocket.comprometido(), 0);
    j.rocket.cargar(&p, &(10 * XLM), &300, &false);
    avanzar(&j, VENTANA_LANZAMIENTO + 1);
    j.rocket.cerrar_vencido(&p);
    assert_eq!(j.rocket.comprometido(), 0);
}

// ---------- Racha y Top 10 ----------

#[test]
fn racha_suma_con_x2_mantiene_con_x1_5_y_se_corta_al_perder() {
    let j = preparar();
    let p = jugador(&j, 100);
    for esperado in 1..=3 {
        j.rocket.cargar(&p, &XLM, &200, &false);
        forzar_explosion(&j, &p, 300);
        assert_eq!(despegar(&j, &p).racha, esperado);
    }
    j.rocket.cargar(&p, &XLM, &150, &false);
    forzar_explosion(&j, &p, 300);
    assert_eq!(despegar(&j, &p).racha, 3); // x1.5 no suma pero no corta

    j.rocket.cargar(&p, &XLM, &200, &false);
    forzar_explosion(&j, &p, 120);
    assert_eq!(despegar(&j, &p).racha, 0);

    let perfil = j.rocket.perfil(&p);
    assert_eq!(
        (perfil.mejor_racha, perfil.vuelos, perfil.ganados),
        (3, 5, 4)
    );
    let top = j.rocket.top10();
    assert_eq!(top.get(0).unwrap().jugador, p);
    assert_eq!(top.get(0).unwrap().racha, 3);
}

#[test]
fn top10_ordenado_y_sin_duplicados() {
    let env = Env::default();
    let mut top = soroban_sdk::Vec::new(&env);
    let jugadores: std::vec::Vec<Address> = (0..12).map(|_| Address::generate(&env)).collect();
    for (i, a) in jugadores.iter().enumerate() {
        top = juego::actualizar_top(&env, top, a, (i as u32 % 6) + 1);
    }
    assert_eq!(top.len(), 10);
    for i in 1..top.len() {
        assert!(top.get(i - 1).unwrap().racha >= top.get(i).unwrap().racha);
    }
    // Mejorar a un jugador existente no lo duplica.
    top = juego::actualizar_top(&env, top, &jugadores[0], 9);
    assert_eq!(top.get(0).unwrap().jugador, jugadores[0]);
    let veces = top.iter().filter(|p| p.jugador == jugadores[0]).count();
    assert_eq!(veces, 1);
    // Una racha peor no lo baja.
    top = juego::actualizar_top(&env, top, &jugadores[0], 2);
    assert_eq!(top.get(0).unwrap().racha, 9);
}

// ---------- TTL ----------

#[test]
fn ttl_de_cada_dato() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &XLM, &200, &false);
    j.env.as_contract(&j.rocket.address, || {
        let st = j.env.storage();
        // Persistente: vive al menos la ventana + 1 h (la red puede darle más).
        assert!(
            st.persistent()
                .get_ttl(&ClaveJugador::Lanzamiento(p.clone()))
                >= TTL_LANZAMIENTO
        );
        assert_eq!(st.instance().get_ttl(), 30 * LEDGERS_DIA);
    });
    despegar(&j, &p);
    j.env.as_contract(&j.rocket.address, || {
        let st = j.env.storage();
        assert!(!st.persistent().has(&ClaveJugador::Lanzamiento(p.clone()))); // se borra al despegar
        assert_eq!(
            st.temporary().get_ttl(&ClaveJugador::Racha(p.clone())),
            TTL_RACHA
        );
        assert_eq!(
            st.persistent().get_ttl(&ClaveJugador::Perfil(p.clone())),
            PERFIL_EXTENDER_A
        );
    });
}

#[test]
fn despues_de_15_minutos_el_combustible_se_evapora() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &(10 * XLM), &150, &false);
    forzar_explosion(&j, &p, 100_000); // aunque hubiera ganado...
    avanzar(&j, VENTANA_LANZAMIENTO + 1);
    let r = despegar(&j, &p);
    assert!(r.evaporado && !r.gano);
    assert_eq!(r.pago, 0);
    assert_eq!(j.token.balance(&p), 90 * XLM);
    assert_eq!(j.rocket.perfil(&p).evaporados, 1);
    assert_eq!(j.rocket.ultimos_vuelos().len(), 0); // no voló
}

#[test]
fn en_el_ultimo_ledger_todavia_se_puede_despegar() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &XLM, &200, &false);
    avanzar(&j, VENTANA_LANZAMIENTO);
    assert!(!j.rocket.despegar(&p).evaporado);
}

#[test]
fn extender_el_ttl_no_salva_un_lanzamiento_vencido() {
    // Cualquiera puede extender el TTL de una entrada y el contrato no depende de eso.
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &XLM, &200, &false);
    j.env.as_contract(&j.rocket.address, || {
        j.env.storage().persistent().extend_ttl(
            &ClaveJugador::Lanzamiento(p.clone()),
            100_000,
            100_000,
        );
    });
    avanzar(&j, VENTANA_LANZAMIENTO + 500);
    assert!(despegar(&j, &p).evaporado);
}

#[test]
fn un_lanzamiento_vencido_se_cierra_solo_al_cargar_otro() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &XLM, &200, &false);
    avanzar(&j, VENTANA_LANZAMIENTO + 1);
    j.rocket.cargar(&p, &XLM, &200, &false); // no da LanzamientoPendiente
    assert_eq!(j.rocket.perfil(&p).evaporados, 1);
}

#[test]
fn pasado_el_ttl_el_lanzamiento_se_archiva_pero_no_desaparece() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &XLM, &200, &false);
    avanzar(&j, TTL_LANZAMIENTO + 1);
    assert!(j.rocket.lanzamiento(&p).is_some());
    let r = despegar(&j, &p);
    assert!(r.evaporado && !r.gano);
    assert_eq!(j.rocket.lanzamiento(&p), None);
}

#[test]
fn no_despegar_y_esperar_el_ttl_igual_corta_la_racha() {
    // El jugador lee del ledger que va a perder, no despega y espera a que el
    // TTL pase. Antes el lanzamiento se borraba y la derrota nunca contaba.
    let j = preparar();
    let p = jugador(&j, 100);
    ganar_x2(&j, &p);
    ganar_x2(&j, &p);
    j.rocket.cargar(&p, &XLM, &200, &false);
    forzar_explosion(&j, &p, 120);
    avanzar(&j, TTL_LANZAMIENTO + 1);
    j.rocket.cargar(&p, &XLM, &200, &false); // cierra el viejo como evaporado
    let perfil = j.rocket.perfil(&p);
    assert_eq!((perfil.vuelos, perfil.evaporados), (3, 1));
    forzar_explosion(&j, &p, 400);
    assert_eq!(despegar(&j, &p).racha, 1);
}

#[test]
fn cualquiera_puede_cerrar_un_lanzamiento_vencido() {
    let j = preparar();
    let p = jugador(&j, 100);
    ganar_x2(&j, &p);
    j.rocket.cargar(&p, &(10 * XLM), &200, &false);
    avanzar(&j, VENTANA_LANZAMIENTO + 1);
    // Sin ninguna firma: el resultado ya está decidido.
    j.env.mock_auths(&[]);
    let r = j.rocket.cerrar_vencido(&p);
    assert!(r.evaporado && !r.gano && r.racha == 0);
    assert_eq!(j.rocket.lanzamiento(&p), None);
    assert_eq!(j.rocket.perfil(&p).evaporados, 1);
    assert_eq!(j.token.balance(&j.tesoreria), 9 * XLM); // 10 perdidos, 1 rellena la reserva
}

#[test]
fn no_se_puede_cerrar_un_lanzamiento_vigente() {
    let j = preparar();
    let p = jugador(&j, 100);
    assert_eq!(
        j.rocket.try_cerrar_vencido(&p),
        Err(Ok(err(Error::SinLanzamiento)))
    );
    j.rocket.cargar(&p, &XLM, &200, &false);
    avanzar(&j, VENTANA_LANZAMIENTO);
    assert_eq!(
        j.rocket.try_cerrar_vencido(&p),
        Err(Ok(err(Error::LanzamientoVigente)))
    );
    avanzar(&j, 1);
    assert!(j.rocket.cerrar_vencido(&p).evaporado);
}

#[test]
fn la_racha_se_apaga_a_las_24_horas() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &XLM, &200, &false);
    forzar_explosion(&j, &p, 500);
    despegar(&j, &p);
    assert_eq!(j.rocket.racha(&p).actual, 1);
    avanzar(&j, VENTANA_RACHA);
    assert_eq!(j.rocket.racha(&p).actual, 1); // justo al límite sigue
    avanzar(&j, 1);
    assert_eq!(j.rocket.racha(&p).actual, 0);
    // Y el siguiente vuelo empieza de cero.
    j.rocket.cargar(&p, &XLM, &200, &false);
    forzar_explosion(&j, &p, 500);
    assert_eq!(despegar(&j, &p).racha, 1);
}

#[test]
fn extender_el_ttl_no_salva_una_racha_vencida() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &XLM, &200, &false);
    forzar_explosion(&j, &p, 500);
    despegar(&j, &p);
    j.env.as_contract(&j.rocket.address, || {
        j.env
            .storage()
            .temporary()
            .extend_ttl(&ClaveJugador::Racha(p.clone()), 100_000, 100_000);
    });
    avanzar(&j, VENTANA_RACHA + 10);
    assert_eq!(j.rocket.racha(&p).actual, 0);
}

#[test]
fn el_perfil_sobrevive_a_la_inactividad() {
    // Persistente. Pasado su TTL se archiva y se restaura solo al volver a usarlo.
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &XLM, &200, &false);
    despegar(&j, &p);
    avanzar(&j, PERFIL_EXTENDER_A + 1);
    assert_eq!(j.rocket.perfil(&p).vuelos, 1);
}

// ---------- Admin ----------

#[test]
fn retirar_banca_pide_firma_del_admin() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.depositar_banca(&p, &(10 * XLM));
    let destino = Address::generate(&j.env);
    j.rocket.retirar_banca(&destino, &XLM);
    let auths = j.env.auths();
    assert_eq!(auths[0].0, j.admin);
}

#[test]
fn el_admin_nunca_toca_la_reserva() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.depositar_banca(&p, &(10 * XLM));
    let destino = Address::generate(&j.env);
    assert_eq!(
        j.rocket.try_retirar_banca(&destino, &(11 * XLM)),
        Err(Ok(err(Error::RetiroSobreReserva)))
    );
    j.rocket.retirar_banca(&destino, &(10 * XLM));
    assert_eq!(j.rocket.banca(), BANCA_INICIAL);
}

#[test]
fn no_se_puede_retirar_hacia_el_propio_contrato() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.depositar_banca(&p, &(10 * XLM));
    assert_eq!(
        j.rocket.try_retirar_banca(&j.rocket.address, &XLM),
        Err(Ok(err(Error::DestinoInvalido)))
    );
}

#[test]
fn cargar_pide_firma_del_jugador() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &XLM, &200, &false);
    assert_eq!(j.env.auths()[0].0, p);
}

// ---------- Firmas: un tercero no puede actuar por otro ----------

#[test]
fn con_la_firma_del_admin_el_retiro_pasa() {
    // Control: `firma_de` arma una firma válida, así los rechazos de abajo
    // vienen del firmante equivocado y no de una firma mal armada.
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.depositar_banca(&p, &(10 * XLM));
    let destino = Address::generate(&j.env);
    let args = (destino.clone(), XLM).into_val(&j.env);
    firma_de(&j, &j.admin, "retirar_banca", args);
    j.rocket.retirar_banca(&destino, &XLM);
    assert_eq!(j.token.balance(&destino), XLM);
}

#[test]
#[should_panic(expected = "Error(Auth, InvalidAction)")]
fn un_tercero_no_puede_retirar_la_banca() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.depositar_banca(&p, &(10 * XLM));
    let intruso = Address::generate(&j.env);
    let args = (intruso.clone(), XLM).into_val(&j.env);
    firma_de(&j, &intruso, "retirar_banca", args);
    j.rocket.retirar_banca(&intruso, &XLM);
}

#[test]
#[should_panic(expected = "Error(Auth, InvalidAction)")]
fn un_tercero_no_puede_cambiar_las_reglas() {
    let j = preparar();
    let intruso = Address::generate(&j.env);
    let mut r = reglas_base();
    r.ventaja_pct = 20;
    firma_de(&j, &intruso, "set_reglas", (r.clone(),).into_val(&j.env));
    j.rocket.set_reglas(&r);
}

#[test]
#[should_panic(expected = "Error(Auth, InvalidAction)")]
fn nadie_puede_cargar_con_la_plata_de_otro_jugador() {
    let j = preparar();
    let p = jugador(&j, 100);
    let intruso = Address::generate(&j.env);
    let args = (p.clone(), XLM, 200u32, false).into_val(&j.env);
    firma_de(&j, &intruso, "cargar", args);
    j.rocket.cargar(&p, &XLM, &200, &false);
}

#[test]
#[should_panic(expected = "Error(Auth, InvalidAction)")]
fn nadie_puede_despegar_por_otro_jugador() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &XLM, &200, &false);
    avanzar(&j, 1);
    let intruso = Address::generate(&j.env);
    firma_de(&j, &intruso, "despegar", (p.clone(),).into_val(&j.env));
    j.rocket.despegar(&p);
}

#[test]
#[should_panic(expected = "Error(Auth, InvalidAction)")]
fn nadie_puede_depositar_con_la_plata_de_otro() {
    let j = preparar();
    let p = jugador(&j, 100);
    let intruso = Address::generate(&j.env);
    let args = (p.clone(), XLM).into_val(&j.env);
    firma_de(&j, &intruso, "depositar_banca", args);
    j.rocket.depositar_banca(&p, &XLM);
}

// ---------- Escudo diario ----------

#[test]
fn el_escudo_salva_la_racha_pero_no_devuelve_dinero() {
    let j = preparar();
    let p = jugador(&j, 100);
    ganar_x2(&j, &p);
    ganar_x2(&j, &p);
    j.rocket.cargar(&p, &(10 * XLM), &500, &true);
    forzar_explosion(&j, &p, 150);
    let r = despegar(&j, &p);
    assert!(!r.gano && r.escudo);
    assert_eq!(r.racha, 2);
    assert_eq!(j.token.balance(&p), 92 * XLM);
    assert_eq!(j.rocket.perfil(&p).escudos_usados, 1);
    // Sin escudo, la próxima derrota corta la racha.
    j.rocket.cargar(&p, &XLM, &500, &false);
    forzar_explosion(&j, &p, 150);
    assert_eq!(despegar(&j, &p).racha, 0);
}

#[test]
fn el_escudo_se_gasta_aunque_ganes_y_vuelve_en_24_horas() {
    let j = preparar();
    let p = jugador(&j, 100);
    assert_eq!(j.rocket.escudo(&p), 0);
    j.rocket.cargar(&p, &XLM, &200, &true);
    forzar_explosion(&j, &p, 300);
    let r = despegar(&j, &p);
    assert!(r.gano && !r.escudo);
    let vuelve = j.rocket.escudo(&p);
    assert_eq!(vuelve, 1_000 + VENTANA_ESCUDO + 1);
    assert_eq!(
        j.rocket.try_cargar(&p, &XLM, &200, &true),
        Err(Ok(err(Error::EscudoNoDisponible)))
    );
    avanzar(&j, VENTANA_ESCUDO + 1);
    assert_eq!(j.rocket.escudo(&p), 0);
    j.rocket.cargar(&p, &XLM, &200, &true);
}

#[test]
fn el_escudo_no_salva_un_lanzamiento_evaporado() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &(10 * XLM), &200, &true);
    avanzar(&j, VENTANA_LANZAMIENTO + 1);
    let r = despegar(&j, &p);
    assert!(r.evaporado && !r.escudo && r.racha == 0);
}

#[test]
fn extender_el_ttl_del_escudo_no_lo_bloquea_para_siempre() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &XLM, &200, &true);
    j.env.as_contract(&j.rocket.address, || {
        j.env
            .storage()
            .temporary()
            .extend_ttl(&ClaveJugador::Escudo(p.clone()), 100_000, 100_000);
    });
    despegar(&j, &p);
    avanzar(&j, VENTANA_ESCUDO + 1);
    assert_eq!(j.rocket.escudo(&p), 0);
}

#[test]
fn cuando_vence_el_ttl_del_escudo_el_registro_desaparece() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &XLM, &200, &true);
    avanzar(&j, TTL_ESCUDO + 1);
    j.env.as_contract(&j.rocket.address, || {
        assert!(!j
            .env
            .storage()
            .temporary()
            .has(&ClaveJugador::Escudo(p.clone())));
    });
}

// ---------- Ranking semanal ----------

fn ganar_x2(j: &Juego, p: &Address) {
    j.rocket.cargar(p, &XLM, &200, &false);
    forzar_explosion(j, p, 400);
    despegar(j, p);
}

#[test]
fn ranking_semanal_registra_y_pasa_a_semana_pasada() {
    let j = preparar();
    let a = jugador(&j, 100);
    let b = jugador(&j, 100);
    ganar_x2(&j, &a);
    ganar_x2(&j, &a);
    ganar_x2(&j, &b);
    let s = j.rocket.top_semana(&0);
    assert_eq!(s.top.len(), 2);
    assert_eq!(s.top.get(0).unwrap().jugador, a);
    assert_eq!(s.top.get(0).unwrap().racha, 2);

    // Pasa una semana. La anterior se ve como "semana pasada" y la nueva empieza vacía.
    avanzar(&j, LEDGERS_SEMANA);
    assert_eq!(j.rocket.top_semana(&0).top.len(), 0);
    assert_eq!(j.rocket.top_semana(&1).top.len(), 2);
    assert_eq!(j.rocket.top_semana(&1).numero, s.numero);
}

#[test]
fn el_ranking_de_hace_dos_semanas_se_borra_solo() {
    let j = preparar();
    let a = jugador(&j, 100);
    ganar_x2(&j, &a);
    let numero = j.rocket.top_semana(&0).numero;
    avanzar(&j, 2 * LEDGERS_SEMANA + 1_000);
    j.env.as_contract(&j.rocket.address, || {
        assert!(!j.env.storage().temporary().has(&ClaveSemana::Top(numero)));
    });
    // El Top 10 histórico (instancia) sigue intacto.
    assert_eq!(j.rocket.top10().len(), 1);
}

#[test]
fn solo_se_puede_pedir_esta_semana_o_la_pasada() {
    let j = preparar();
    let a = jugador(&j, 100);
    ganar_x2(&j, &a);
    assert_eq!(j.rocket.top_semana(&2).top.len(), 0);
}

// ---------- Salida libre ----------

#[test]
fn salida_libre_paga_exacto() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &(10 * XLM), &237, &false); // x2.37
    forzar_explosion(&j, &p, 237);
    let r = despegar(&j, &p);
    assert!(r.gano);
    assert_eq!(r.pago, 23 * XLM + 7 * XLM / 10); // 23,7 XLM
}

#[test]
fn salida_maxima_x50_respeta_el_tope_de_la_banca() {
    let j = preparar();
    // Banca 10.000 → premio máx 500 → a x50 la apuesta máxima es 10 XLM.
    assert_eq!(j.rocket.apuesta_max(&5_000), 10 * XLM);
    let p = jugador(&j, 100);
    assert_eq!(
        j.rocket.try_cargar(&p, &(11 * XLM), &5_000, &false),
        Err(Ok(err(Error::BancaInsuficiente)))
    );
    j.rocket.cargar(&p, &(10 * XLM), &5_000, &false);
}

// ---------- Eventos (formato que lee el frontend) ----------

#[test]
fn el_evento_vuelo_lleva_topicos_y_datos_como_mapa() {
    use soroban_sdk::{testutils::Events as _, Map, Symbol, TryFromVal, Val};
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &XLM, &200, &false);
    forzar_explosion(&j, &p, 300);
    despegar(&j, &p);
    let eventos = j.env.events().all();
    let (contrato, topicos, datos) = eventos
        .events()
        .last()
        .map(|e| {
            let v = soroban_sdk::xdr::ContractEvent::clone(e);
            let soroban_sdk::xdr::ContractEventBody::V0(cuerpo) = v.body;
            (v.contract_id, cuerpo.topics, cuerpo.data)
        })
        .unwrap();
    assert!(contrato.is_some());
    // Tópicos ["vuelo", jugador] (el frontend filtra por el primero).
    let t0 = Val::try_from_val(&j.env, &topicos[0]).unwrap();
    assert_eq!(
        Symbol::try_from_val(&j.env, &t0).unwrap(),
        Symbol::new(&j.env, "vuelo")
    );
    // Los datos son un mapa con los nombres de los campos.
    let d = Val::try_from_val(&j.env, &datos).unwrap();
    let mapa: Map<Symbol, Val> = Map::try_from_val(&j.env, &d).unwrap();
    for campo in [
        "gano",
        "evaporado",
        "salida_x100",
        "explosion_x100",
        "pago",
        "escudo",
        "racha",
    ] {
        assert!(
            mapa.contains_key(Symbol::new(&j.env, campo)),
            "falta {}",
            campo
        );
    }
}

// ---------- Tesorería, reserva y ventaja ----------

#[test]
fn lo_perdido_por_encima_de_la_reserva_va_a_la_tesoreria() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &(10 * XLM), &200, &false);
    forzar_explosion(&j, &p, 150);
    despegar(&j, &p);
    assert_eq!(j.token.balance(&j.tesoreria), 10 * XLM);
    assert_eq!(j.rocket.banca(), BANCA_INICIAL);
    assert_eq!(j.rocket.ganancia_total(), 10 * XLM);
}

#[test]
fn si_la_banca_quedo_bajo_la_reserva_primero_se_rellena() {
    let j = preparar();
    let p = jugador(&j, 100);
    // Gana 20 XLM con 10 apostados y la banca queda 10 XLM por debajo de la reserva.
    j.rocket.cargar(&p, &(10 * XLM), &200, &false);
    forzar_explosion(&j, &p, 300);
    despegar(&j, &p);
    assert_eq!(j.rocket.banca(), BANCA_INICIAL - 10 * XLM);
    // Pierde 30. Diez rellenan la banca y 20 son ganancia.
    j.rocket.cargar(&p, &(30 * XLM), &200, &false);
    forzar_explosion(&j, &p, 120);
    despegar(&j, &p);
    assert_eq!(j.rocket.banca(), BANCA_INICIAL);
    assert_eq!(j.token.balance(&j.tesoreria), 20 * XLM);
}

#[test]
fn con_escudo_la_apuesta_perdida_es_ganancia_completa() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &(10 * XLM), &300, &true);
    forzar_explosion(&j, &p, 110);
    despegar(&j, &p);
    assert_eq!(j.token.balance(&p), 90 * XLM);
    assert_eq!(j.token.balance(&j.tesoreria), 10 * XLM);
}

#[test]
fn un_combustible_evaporado_tambien_es_ganancia() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &(10 * XLM), &200, &false);
    avanzar(&j, VENTANA_LANZAMIENTO + 1);
    despegar(&j, &p);
    assert_eq!(j.token.balance(&j.tesoreria), 10 * XLM);
}

#[test]
fn ganar_no_envia_nada_a_la_tesoreria() {
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &(10 * XLM), &200, &false);
    forzar_explosion(&j, &p, 200);
    despegar(&j, &p);
    assert_eq!(j.token.balance(&j.tesoreria), 0);
    assert_eq!(j.rocket.ganancia_total(), 0);
}

#[test]
fn pago_y_tope_avisan_el_desborde() {
    assert_eq!(juego::pago(10 * XLM, 300), Some(30 * XLM));
    assert_eq!(juego::pago(i128::MAX, 200), None);
    assert_eq!(
        juego::apuesta_max_por_banca(1_000 * XLM, 1_000),
        Some(5 * XLM)
    );
    assert_eq!(juego::apuesta_max_por_banca(i128::MAX, 200), None);
}

#[test]
fn una_banca_que_no_entra_en_la_cuenta_da_desborde() {
    // Imposible con XLM real, pero el error tiene que ser propio y no un panic genérico.
    let j = preparar();
    let enorme = i128::MAX / 4;
    StellarAssetClient::new(&j.env, &j.token.address).mint(&j.admin, &enorme);
    j.rocket.depositar_banca(&j.admin, &enorme);
    let p = jugador(&j, 100);
    assert_eq!(
        j.rocket.try_cargar(&p, &XLM, &200, &false),
        Err(Ok(err(Error::Desborde)))
    );
    assert_eq!(
        j.rocket.try_apuesta_max(&200),
        Err(Ok(err(Error::Desborde)))
    );
}

#[test]
fn ganancia_de_respeta_reserva_y_monto_perdido() {
    assert_eq!(juego::ganancia_de(10, 1_000, 995), 5);
    assert_eq!(juego::ganancia_de(10, 1_000, 900), 10);
    assert_eq!(juego::ganancia_de(10, 900, 1_000), 0);
    assert_eq!(juego::ganancia_de(0, 2_000, 1_000), 0);
}

#[test]
fn el_admin_cambia_las_reglas_dentro_de_los_limites() {
    let j = preparar();
    let mut r = reglas_base();
    r.ventaja_pct = 10;
    r.reserva = 12_000 * XLM;
    j.rocket.set_reglas(&r);
    assert_eq!(j.env.auths()[0].0, j.admin);
    assert_eq!(j.rocket.config().reglas, r);
    let mut menor = r.clone();
    menor.reserva = 11_000 * XLM;
    assert_eq!(
        j.rocket.try_set_reglas(&menor),
        Err(Ok(err(Error::ReservaEnBaja)))
    );
    for ventaja in [0, 21] {
        let mut mala = reglas_base();
        mala.ventaja_pct = ventaja;
        assert_eq!(
            j.rocket.try_set_reglas(&mala),
            Err(Ok(err(Error::VentajaInvalida)))
        );
    }
    let mut mala = reglas_base();
    mala.reserva = -1;
    assert_eq!(
        j.rocket.try_set_reglas(&mala),
        Err(Ok(err(Error::ReglasInvalidas)))
    );
    mala = reglas_base();
    mala.apuesta_max = 0;
    assert_eq!(
        j.rocket.try_set_reglas(&mala),
        Err(Ok(err(Error::ReglasInvalidas)))
    );
}

#[test]
fn el_evento_ganancia_informa_monto_y_total() {
    use soroban_sdk::{testutils::Events as _, Symbol, TryFromVal, Val};
    let j = preparar();
    let p = jugador(&j, 100);
    j.rocket.cargar(&p, &(4 * XLM), &200, &false);
    forzar_explosion(&j, &p, 100);
    despegar(&j, &p);
    let eventos = j.env.events().all();
    let hay_ganancia = eventos.events().iter().any(|e| {
        let soroban_sdk::xdr::ContractEventBody::V0(cuerpo) = e.body.clone();
        let t0 = Val::try_from_val(&j.env, &cuerpo.topics[0]).unwrap();
        Symbol::try_from_val(&j.env, &t0).unwrap() == Symbol::new(&j.env, "ganancia")
    });
    assert!(hay_ganancia);
}
