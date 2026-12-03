# 🚀 Lumen Rocket

**Carga combustible con XLM, elige en qué multiplicador saltar y despega: si el cohete llega a tu multiplicador antes de explotar, cobras.**

Minijuego tipo *crash* con toda la lógica en un contrato inteligente de **Stellar (Soroban)** y un frontend en React para jugarlo desde cualquier wallet de Stellar en **Testnet**.

| | |
|---|---|
| 🎮 **Jugar** | **[jfacundoayala.github.io/lumen-rocket](https://jfacundoayala.github.io/lumen-rocket/)** |
| 📜 **Contrato en Testnet** | `CDMMR4YDBIRJ2JXZ7SQKEWAELFEIV63P3XUI5ESDAB4MO7MNHCOR7ZQD` |
| 🔎 **Explorador** | [Ver el contrato en stellar.expert](https://stellar.expert/explorer/testnet/contract/CDMMR4YDBIRJ2JXZ7SQKEWAELFEIV63P3XUI5ESDAB4MO7MNHCOR7ZQD) |

> Juego de demostración: se usa XLM de **Testnet**, que no tiene valor real.

---

## Cómo se juega (1 minuto)

1. **Conecta tu wallet** (Freighter, xBull, Lobstr, Albedo, Hana… vía Stellar Wallets Kit) en **Testnet**. Si tu cuenta no tiene fondos, la página te da un enlace a Friendbot para recibir XLM de prueba.
2. **Carga combustible:** elige tu apuesta (de 1 a 50 XLM) y en qué multiplicador quieres saltar, **de x1.10 a x50**. Al firmar, el contrato **sortea en secreto el punto de explosión** y lo guarda.
3. **Despega** (tienes 15 minutos): el cohete sube con el multiplicador.
   - Si llega a tu multiplicador → cobras **apuesta × multiplicador**.
   - Si explota antes → pierdes la apuesta.
   - Si no despegas en 15 minutos → **el combustible se evapora** y la apuesta queda en la banca.

### Extras

- 🛡️ **Escudo diario:** una vez cada 24 h puedes activarlo al cargar. Si el cohete explota antes de tu salida, recuperas la mitad.
- 🔥 **Racha:** vuelos ganados seguidos con salida **x2 o más**. Si pasan 24 h sin jugar, se apaga.
- 🏆 **Rankings:** Top 10 de rachas de **esta semana**, de la **semana pasada** y el **histórico**.
- 📡 **En vivo:** los vuelos de todos los jugadores, leídos de los eventos del contrato.
- 🏅 **Logros**, 🔁 **repetir vuelo**, 📣 **compartir resultado** y 🔇 sonido opcional (apagado por defecto).
- 🔍 **Verifica tu vuelo:** enlaces a la transacción donde se fijó la explosión (antes de despegar) y a la del despegue.

### Probabilidades (públicas y justas)

La chance de que el cohete llegue a ×m es **97 % ÷ m**: la casa se queda con un 3 %, el mismo modelo que los crash clásicos como Bustabit. Un 3 % de los vuelos explota en la plataforma (< x1.00).

| Saltas en | Chance de ganar | Cobras |
|---|---|---|
| x1.5 | 64,7 % | ×1.5 |
| x2 | 48,5 % | ×2 |
| x3 | 32,3 % | ×3 |
| x5 | 19,4 % | ×5 |
| x10 | 9,7 % | ×10 |
| x50 | 1,9 % | ×50 |

El sorteo usa un entero `r` uniforme en [1, 1.000.000] y calcula `explosion_x100 = 97.000.000 / r` (tope x1000), así que P(explosión ≥ m) = 0,97/m exacto. Un test hace 100.000 sorteos con el PRNG real y comprueba esa probabilidad para cada salida.

---

## ⏳ Cómo usé el TTL y por qué

En Soroban cada dato tiene un **TTL** (cuántos ledgers vive). Hay tres tipos de almacenamiento: **temporal** (al vencer se borra para siempre y es el más barato), **persistente** (al vencer se archiva y se puede restaurar) e **instancia** (vive con el contrato). En Lumen Rocket el TTL es parte del juego: cada dato tiene la vida que le corresponde.

| Dato | Almacenamiento | Vida | Por qué |
|---|---|---|---|
| ⛽ Lanzamiento cargado (apuesta, salida, explosión secreta, `vence_en`) | **Temporal** | 15 min de juego + 1 h de margen (900 ledgers) | Solo vale un rato. Si el jugador lo abandona, se borra solo: no ocupa la red y nadie paga renta por él. |
| 🛡️ Uso del escudo diario | **Temporal** | 24 h + 1 h | Mecánica "sin entrada = escudo disponible". Al vencer el registro, el escudo vuelve **sin que nadie tenga que recargarlo**. |
| 🔥 Racha (+ ledger de la última jugada) | **Temporal** | 24 h + 1 h, **se renueva en cada vuelo** | Que caduque sola es la regla del juego. |
| 📅 Ranking de la semana | **Temporal** | Hasta el fin de la semana siguiente | Temporadas automáticas: se ve "la semana pasada" y después **se borra sola**, sin código de limpieza. |
| 🏅 Récord personal (vuelos, ganados, mejor racha, XLM…) | **Persistente** | Se extiende a 30 días en cada jugada (si le quedan < 29) | No se puede reconstruir. Si dejas de jugar se **archiva, no se borra**, y se restaura automáticamente cuando vuelves (Protocolo 23+). |
| ⚙️ Configuración, 🏆 Top 10 histórico, 📡 últimos 10 vuelos | **Instancia** | Se extiende a 30 días en cada llamada (si le quedan < 29) | Es estado global: comparte TTL con el contrato y su código, así que nunca necesita restauración. |

### La regla de oro: el TTL limpia, el contrato decide

La documentación de Stellar avisa que **cualquiera puede extender el TTL de cualquier entrada** sin permiso. Si el vencimiento de 15 minutos dependiera solo del TTL, un jugador podría "congelar" su lanzamiento extendiéndolo. Por eso:

- El lanzamiento guarda `vence_en` (número de ledger) y **el contrato verifica el vencimiento él mismo**.
- La racha y el escudo guardan el ledger de la última jugada o del último uso, y el contrato decide con ese número aunque la entrada siga viva.
- El ranking semanal se identifica por número de semana y solo se puede consultar esta semana o la pasada.

El TTL se encarga de **limpiar automáticamente** lo vencido. Hay tests que prueban exactamente esto: extienden a mano el TTL de un lanzamiento, de una racha y de un escudo, y verifican que el contrato igual los da por vencidos.

### El TTL a la vista

El frontend muestra en vivo, con barras de tiempo, cuánto le queda a tu combustible (15 min), a tu racha (24 h), a la recarga de tu escudo y a la semana del ranking.

---

## 🔐 Seguridad y diseño del sorteo

| Riesgo | Cómo se resuelve |
|---|---|
| Simular la transacción y enviarla solo si gana | El sorteo ocurre al **cargar** y no se devuelve ni se puede consultar. Al despegar, el resultado ya está fijo. |
| Un contrato intermediario que revierte si pierde | Al cargar no hay nada que mirar: un contrato no puede leer el almacenamiento de otro y no hay getter de la explosión. Al despegar, revertir no cambia el resultado. |
| Leer la explosión del ledger antes de despegar | Se puede, pero no sirve: la apuesta y la salida ya están fijas. Lo único que puedes hacer es no despegar, y eso es perder igual. |
| Extender el TTL para "congelar" un lanzamiento | El vencimiento lo verifica el contrato con `vence_en`. |
| La banca no alcanza | El premio posible de una apuesta no puede superar el 5 % de la banca. |
| Firmas | `cargar` y `despegar` exigen `require_auth` del jugador. `retirar_banca` y `set_limites` exigen la del admin. |

**Límites conocidos (honestos):**
- El PRNG de Soroban no sirve para dinero real: un validador podría influir en él. Para Testnet alcanza. Como trabajo futuro se podría usar aleatoriedad verificable de drand con verificación BLS12-381 on-chain.
- El admin puede retirar fondos de la banca (centralización explícita). No puede tocar partidas ni récords.
- Si muchos jugadores ganan a la vez podrían vaciar la banca. En ese caso se paga lo que haya, y nunca se bloquea un premio.

---

## 🧱 Contrato

`contracts/lumen-rocket/src/`

| Archivo | Qué tiene |
|---|---|
| `lib.rs` | Funciones públicas: `cargar`, `despegar`, banca, lecturas |
| `juego.rs` | Reglas puras: sorteo, pagos, Top 10 |
| `almacen.rs` | Almacenamiento y **todas las constantes de TTL** |
| `tipos.rs` | Tipos, claves y errores |
| `eventos.rs` | Eventos `cargado` y `vuelo` |
| `test.rs` | 34 tests: reglas, probabilidades, TTL, escudo, ranking semanal, permisos y formato de eventos |

**Funciones principales**

- `cargar(jugador, apuesta, salida_x100, escudo) -> vence_en`
- `despegar(jugador) -> Resultado { gano, evaporado, salida_x100, explosion_x100, pago, reembolso, racha }`
- Lecturas: `lanzamiento` (sin la explosión), `racha`, `perfil`, `escudo`, `top10`, `top_semana(atras)`, `ultimos_vuelos`, `apuesta_max`, `banca`, `config`
- Admin: `depositar_banca` (cualquiera puede), `retirar_banca`, `set_limites`

---

## 🛠️ Correrlo localmente

Requisitos: Rust con el target `wasm32v1-none`, [Stellar CLI](https://developers.stellar.org/docs/tools/cli) v30+ y Node 20+.

```bash
# Tests del contrato
cargo test

# Compilar y desplegar en Testnet (crea la cuenta "lumen-admin", carga la banca
# y escribe el ID en frontend/src/contrato.json)
./scripts/deploy.sh

# Frontend
cd frontend
npm install
npm run dev
```

**Stack:** Rust + soroban-sdk 30 · React 19 + Vite + TypeScript · @stellar/stellar-sdk · Stellar Wallets Kit v2 · GitHub Pages (se publica solo en cada push a `main`).

