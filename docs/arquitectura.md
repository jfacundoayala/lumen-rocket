# Arquitectura

Lumen Rocket son dos piezas y ninguna más. Un contrato Soroban guarda las reglas, el dinero y los resultados. Un frontend estático lee ese estado y arma las transacciones que firma la wallet. No hay backend que mantener ni nada que confiar fuera de la cadena.

## Flujo de un vuelo

```mermaid
sequenceDiagram
    autonumber
    actor J as Jugador
    participant F as Frontend
    participant W as Wallet
    participant C as Contrato
    participant T as Tesorería

    J->>F: apuesta, salida y escudo
    F->>W: firma de cargar(...)
    W->>C: cargar
    C->>C: cobra la apuesta y sortea la explosión (oculta)
    C-->>F: vence_en + evento "cargado"
    J->>F: Despegar
    F->>W: firma de despegar()
    W->>C: despegar
    C->>C: compara explosión y salida, paga, actualiza racha y rankings
    opt el jugador perdió y la banca supera la reserva
        C->>T: excedente + evento "ganancia"
    end
    C-->>F: Resultado + evento "vuelo"
    F->>J: animación hasta el punto de explosión
```

El sorteo ocurre en la primera transacción y el resultado se aplica en la segunda. Nadie puede simular `despegar` y enviarla solo cuando gana, porque al firmarla la explosión ya está fija.

## Contrato

| Módulo | Responsabilidad |
|---|---|
| `lib.rs` | Interfaz pública. Valida, mueve fondos y coordina los demás módulos. |
| `juego.rs` | Reglas puras sin almacenamiento. Sorteo, pago, tope por banca, ganancia y rankings. |
| `almacen.rs` | Lectura y escritura de cada dato con su tipo de almacenamiento y su TTL. |
| `tipos.rs` | Estructuras, claves y códigos de error. |
| `eventos.rs` | Eventos `cargado`, `vuelo`, `ganancia`, `deposito`, `retiro` y `reglas`. |
| `test.rs` | 61 tests unitarios con el entorno de pruebas de Soroban. |

Toda decisión de vida útil vive en `almacen.rs`. Las reglas de `juego.rs` no conocen el almacenamiento, y eso permite probarlas en aislamiento, por ejemplo la distribución del sorteo con 100.000 muestras o el reparto entre reserva y tesorería.

### Economía

Las reglas viajan juntas en un solo struct que se fija al desplegar y que solo el admin puede reemplazar.

```rust
pub struct Reglas {
    pub apuesta_min: i128,
    pub apuesta_max: i128,
    pub reserva: i128,
    pub ventaja_pct: u32, // entre 1 y 20
}
```

Cuando un jugador pierde, el contrato calcula `ganancia_de(perdido, banca, reserva)`. El resultado es lo que la banca tiene por encima de la reserva, sin pasar de lo que se perdió en ese vuelo y nunca negativo. Ese monto se transfiere a la tesorería, se suma a `ganancia_total` y se publica en un evento `ganancia`. El escudo no devuelve dinero, así que con escudo la apuesta perdida cuenta entera, igual que un combustible evaporado.

Cada carga suma su premio posible (apuesta × salida) a `comprometido`, en la instancia, y cerrar el vuelo lo descuenta. Esa parte de la banca ya tiene dueño: el tope del 5 % se mide contra la banca libre (`banca − comprometido`) y el piso de la banca es la reserva o lo comprometido, lo que sea mayor. Así la banca siempre cubre todos los premios pendientes y un ganador cobra siempre el premio entero.

El admin no puede vaciar lo que paga los premios. `retirar_banca` rechaza cualquier monto que deje la banca por debajo de ese piso (o que vaya al propio contrato) y `set_reglas` rechaza una reserva menor a la vigente.

### Errores

| Código | Nombre | Cuándo |
|---|---|---|
| 1 | `SalidaInvalida` | La salida está fuera de x1.10 a x50. |
| 2 | `ApuestaFueraDeRango` | La apuesta no respeta los límites. |
| 3 | `LanzamientoPendiente` | Ya hay un lanzamiento sin despegar. |
| 4 | `SinLanzamiento` | Se pide despegar sin haber cargado. |
| 5 | `BancaInsuficiente` | El premio posible supera el 5 % de la banca. |
| 6 | `MontoInvalido` | Depósito o retiro con monto no positivo. |
| 7 | `ReglasInvalidas` | Apuesta mínima no positiva, máximo menor que mínimo o reserva negativa. |
| 8 | `EscudoNoDisponible` | El escudo todavía se está recargando. |
| 9 | `VentajaInvalida` | La ventaja de la casa está fuera de 1 a 20 %. |
| 10 | `DespegueAnticipado` | Se intenta despegar en el mismo ledger de la carga. |
| 11 | `RetiroSobreReserva` | El retiro dejaría la banca por debajo de la reserva. |
| 12 | `ReservaEnBaja` | Las reglas nuevas bajan la reserva. |
| 13 | `LanzamientoVigente` | `cerrar_vencido` sobre un lanzamiento que todavía está en sus 15 minutos. |
| 14 | `Desborde` | Una cuenta de montos no entra en un i128 (imposible con montos reales). |
| 15 | `DestinoInvalido` | `retirar_banca` hacia el propio contrato. |

## Frontend

| Archivo | Responsabilidad |
|---|---|
| `stellar.ts` | Única capa que habla con la red. RPC, wallet, lecturas simuladas y envío de transacciones. |
| `App.tsx` | Estado de la pantalla y flujo cargar → despegar. |
| `Cohete.tsx` | Escena del vuelo en canvas con curva, estela, explosión y paralaje. |
| `Paneles.tsx` | Racha, récord, rankings, vuelos en vivo, reglas de la casa, TTL en la red, resultado y guía. |
| `Logros.tsx` | Logros derivados del perfil on-chain. |
| `sonido.ts` | Efectos con Web Audio, apagados por defecto. |

Las lecturas se hacen simulando transacciones contra el RPC, sin firma ni costo. El panel en vivo sale de `getEvents` con dos filtros, uno para el evento `vuelo` y otro para `ganancia`, así cada envío a la tesorería aparece junto al vuelo que lo generó. La primera lectura recorre toda la ventana que guarda el RPC, unos siete días en Testnet, y los refrescos siguen desde el último cursor con una sola consulta. El TTL de cada entrada se lee con `getLedgerEntries`, armando las mismas claves que usa el contrato (`ClaveJugador`, `ClaveSemana` y la instancia).

El vuelo de práctica reproduce el sorteo del contrato en el navegador con la ventaja que publica `config()`, sin tocar la red.

## Decisiones

- **Dos transacciones en vez de una.** Cuesta una firma más y a cambio elimina el ataque de simular y revertir.
- **Lanzamiento persistente aunque dure 15 minutos.** Cada dato tiene el almacenamiento que pide su vida: temporal cuando desaparecer es el resultado buscado (la racha se apaga, el escudo vuelve, el ranking viejo se borra) y persistente cuando el dato obliga al contrato. El lanzamiento guarda una apuesta cobrada, un premio reservado y un resultado sin registrar. Si fuera temporal, un jugador que lee en el ledger que va a perder podría no despegar, esperar a que la red lo borre y conservar su racha. Persistente, la red lo archiva y el contrato lo cierra como evaporado en la próxima carga o con `cerrar_vencido`, que cualquiera puede llamar porque el resultado ya está decidido.
- **Vencimientos lógicos.** Cualquiera puede extender el TTL de una entrada, así que el contrato guarda el ledger de vencimiento y lo verifica él mismo. El TTL solo se encarga de limpiar.
- **Temporadas sin código de limpieza.** El ranking semanal usa almacenamiento temporal con clave por número de semana y al vencer desaparece solo.
- **Tope de premio por banca.** Ninguna apuesta puede ganar más del 5 % de la banca, para que un solo vuelo no la vacíe.
- **Reserva antes que ganancia.** La banca se rellena hasta su piso antes de enviar algo a la tesorería, así la capacidad de pago se recupera sola después de una mala racha de la casa.
- **Carga y despegue en ledgers distintos.** Si pudieran ir en la misma transacción, un contrato intermediario vería el resultado y revertiría cada derrota. El lanzamiento guarda `cargado_en` y `despegar` exige un ledger posterior. El frontend reintenta solo si el jugador fue más rápido que la red.
- **Escudo sin dinero.** Un escudo que devolviera parte de la apuesta dejaría valor esperado positivo, y con cuentas gratis alguien podría exprimirlo hasta vaciar la banca. Por eso protege la racha.
- **Reglas en un struct.** `Reglas` agrupa límites, reserva y ventaja, se valida en un solo lugar y se cambia con `set_reglas`. Los lanzamientos ya sorteados no se ven afectados.
- **Ganancia observable.** Cada envío a la tesorería deja un evento y suma a un contador en la instancia, para que cualquiera pueda auditarlo sin indexador.
- **PRNG de Soroban.** Suficiente para Testnet. Con dinero real haría falta aleatoriedad verificable externa.
