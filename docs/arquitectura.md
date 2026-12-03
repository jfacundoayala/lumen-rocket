# Arquitectura

Lumen Rocket tiene dos piezas: un contrato Soroban que guarda las reglas, el dinero y los resultados, y un frontend estático que solo lee el estado y arma las transacciones que firma la wallet. No hay backend.

## Flujo de un vuelo

```mermaid
sequenceDiagram
    autonumber
    actor J as Jugador
    participant F as Frontend
    participant W as Wallet
    participant C as Contrato

    J->>F: apuesta, salida y escudo
    F->>W: firma de cargar(...)
    W->>C: cargar
    C->>C: cobra la apuesta y sortea la explosión (oculta)
    C-->>F: vence_en + evento "cargado"
    J->>F: Despegar
    F->>W: firma de despegar()
    W->>C: despegar
    C->>C: compara explosión y salida, paga, actualiza racha y rankings
    C-->>F: Resultado + evento "vuelo"
    F->>J: animación hasta el punto de explosión
```

El sorteo ocurre en la primera transacción y el resultado se aplica en la segunda. Así nadie puede simular `despegar` y enviarla solo cuando gana: cuando se firma, la explosión ya está fija.

## Contrato

| Módulo | Responsabilidad |
|---|---|
| `lib.rs` | Interfaz pública. Valida, mueve fondos y coordina los demás módulos. |
| `juego.rs` | Reglas puras, sin almacenamiento: sorteo, pago, tope por banca, rankings. |
| `almacen.rs` | Lectura y escritura de cada dato con su tipo de almacenamiento y su TTL. |
| `tipos.rs` | Estructuras, claves y códigos de error. |
| `eventos.rs` | Eventos `cargado` y `vuelo`. |
| `test.rs` | 34 tests unitarios con el entorno de pruebas de Soroban. |

Toda decisión de vida útil vive en `almacen.rs`. Las reglas de `juego.rs` no conocen el almacenamiento, por eso se pueden probar en aislamiento (por ejemplo, la distribución del sorteo con 100.000 muestras).

### Errores

| Código | Nombre | Cuándo |
|---|---|---|
| 1 | `SalidaInvalida` | La salida está fuera de x1.10 a x50. |
| 2 | `ApuestaFueraDeRango` | La apuesta no respeta los límites. |
| 3 | `LanzamientoPendiente` | Ya hay un lanzamiento sin despegar. |
| 4 | `SinLanzamiento` | Se pide despegar sin haber cargado. |
| 5 | `BancaInsuficiente` | El premio posible supera el 5 % de la banca. |
| 6 | `MontoInvalido` | Depósito o retiro con monto no positivo. |
| 7 | `LimitesInvalidos` | Mínimo mayor que máximo, o valores no positivos. |
| 8 | `EscudoNoDisponible` | El escudo todavía se está recargando. |

## Frontend

| Archivo | Responsabilidad |
|---|---|
| `stellar.ts` | Única capa que habla con la red: RPC, wallet, lecturas simuladas y envío de transacciones. |
| `App.tsx` | Estado de la pantalla y flujo cargar → despegar. |
| `Cohete.tsx` | Escena del vuelo en canvas: curva, estela, explosión y paralaje. |
| `Paneles.tsx` | Racha, récord, rankings, vuelos en vivo, TTL en la red, resultado y guía. |
| `Logros.tsx` | Logros derivados del perfil on-chain. |
| `sonido.ts` | Efectos con Web Audio, apagados por defecto. |

Las lecturas se hacen simulando transacciones contra el RPC, sin firma ni costo. Los vuelos en vivo salen de `getEvents` filtrando el evento `vuelo`. El TTL de cada entrada se lee con `getLedgerEntries`, armando las mismas claves que usa el contrato (`ClaveJugador`, `ClaveSemana` y la instancia).

El vuelo de práctica reproduce el sorteo del contrato en el navegador (`97.000.000 / r`) sin tocar la red.

## Decisiones

- **Dos transacciones en vez de una.** Cuesta una firma más, pero elimina el ataque de simular y revertir.
- **Vencimientos lógicos.** Cualquiera puede extender el TTL de una entrada, así que el contrato guarda el ledger de vencimiento y lo verifica él mismo. El TTL solo se encarga de limpiar.
- **Temporadas sin código de limpieza.** El ranking semanal usa almacenamiento temporal con clave por número de semana; al vencer desaparece solo.
- **Tope de premio por banca.** Ninguna apuesta puede ganar más del 5 % de la banca, para que un solo vuelo no la vacíe.
- **PRNG de Soroban.** Suficiente para Testnet. Para dinero real haría falta aleatoriedad verificable externa.
