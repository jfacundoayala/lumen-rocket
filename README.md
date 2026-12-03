<div align="center">

<img src="frontend/public/cohete.svg" width="72" alt="" />

# Lumen Rocket

Carga combustible con XLM, elige en qué multiplicador saltar y despega.<br/>
Si el cohete llega a tu multiplicador antes de explotar, cobras.

[![Contrato](https://github.com/jfacundoayala/lumen-rocket/actions/workflows/contrato.yml/badge.svg)](https://github.com/jfacundoayala/lumen-rocket/actions/workflows/contrato.yml)
[![Pages](https://github.com/jfacundoayala/lumen-rocket/actions/workflows/pages.yml/badge.svg)](https://github.com/jfacundoayala/lumen-rocket/actions/workflows/pages.yml)

**[Jugar en Testnet](https://jfacundoayala.github.io/lumen-rocket/)**

</div>

Minijuego tipo *crash* para Stellar. Las reglas, el dinero y el resultado de cada vuelo viven en un contrato Soroban; el frontend en React solo conecta la wallet, firma y muestra el vuelo.

| | |
|---|---|
| Contrato (Testnet) | `CDMMR4YDBIRJ2JXZ7SQKEWAELFEIV63P3XUI5ESDAB4MO7MNHCOR7ZQD` |
| Explorador | [stellar.expert](https://stellar.expert/explorer/testnet/contract/CDMMR4YDBIRJ2JXZ7SQKEWAELFEIV63P3XUI5ESDAB4MO7MNHCOR7ZQD) |
| Red | Testnet (el XLM no tiene valor real) |

## Cómo se juega

1. **Conecta tu wallet** en Testnet: Freighter, xBull, Lobstr, Albedo o Hana, a través de Stellar Wallets Kit. Si la cuenta no tiene fondos, la página ofrece Friendbot.
2. **Carga combustible.** Elige la apuesta (1 a 50 XLM) y el multiplicador de salida (x1.10 a x50). Al firmar, el contrato sortea en secreto el punto de explosión.
3. **Despega** dentro de los 15 minutos siguientes.
   - El cohete llega a tu salida: cobras apuesta × multiplicador.
   - Explota antes: pierdes la apuesta.
   - No despegas a tiempo: el combustible se evapora y la apuesta queda en la banca.

Además del vuelo:

- **Escudo diario.** Una vez cada 24 h; si el cohete explota antes de tu salida, recuperas la mitad.
- **Racha.** Vuelos ganados seguidos con salida x2 o mayor. Se apaga tras 24 h sin jugar.
- **Rankings.** Top 10 de rachas de esta semana, de la anterior y de todos los tiempos.
- **En vivo.** Los vuelos de todos los jugadores, leídos de los eventos del contrato.
- **Verificación.** Cada resultado enlaza la transacción donde se fijó la explosión y la del despegue.
- **Vuelo de práctica.** Mismo sorteo que el contrato, local y sin XLM, para probar sin wallet.
- Logros, repetir vuelo, compartir y sonido opcional.

### Probabilidades

La chance de llegar a ×m es 0,97 ÷ m, con una ventaja de la casa del 3 %. Un 3 % de los vuelos explota en la plataforma.

| Salida | Chance | Pago |
|---|---|---|
| x1.5 | 64,7 % | ×1.5 |
| x2 | 48,5 % | ×2 |
| x3 | 32,3 % | ×3 |
| x5 | 19,4 % | ×5 |
| x10 | 9,7 % | ×10 |
| x50 | 1,9 % | ×50 |

El contrato toma un entero `r` uniforme en [1, 1.000.000] y calcula `explosion_x100 = 97.000.000 / r`, con tope en x1000. Un test compara esa distribución con 100.000 muestras del PRNG real.

## Uso del TTL

En Soroban cada entrada vive una cantidad de ledgers. El almacenamiento **temporal** se borra al vencer y es el más barato; el **persistente** se archiva y se puede restaurar; el de **instancia** comparte vida con el contrato. Cada dato del juego usa el que corresponde a cuánto tiene que durar.

| Dato | Tipo | Vida | Motivo |
|---|---|---|---|
| Lanzamiento cargado | Temporal | 15 min + 1 h de margen | Solo sirve un rato. Si se abandona, se borra sin costo para nadie. |
| Uso del escudo | Temporal | 24 h + 1 h | Mientras existe, el escudo se recarga. Al vencer, vuelve solo. |
| Racha | Temporal | 24 h + 1 h, renovada en cada vuelo | Caducar sola es la regla del juego. |
| Ranking semanal | Temporal | Hasta el fin de la semana siguiente | Temporadas automáticas: la semana pasada se consulta y después desaparece. |
| Perfil del jugador | Persistente | 30 días, extendido en cada vuelo | No se puede reconstruir. Si se archiva, se restaura al volver a jugar. |
| Config, Top 10 histórico, últimos vuelos | Instancia | 30 días, extendido en cada llamada | Estado global que nunca debe archivarse. |

**El TTL limpia, el contrato decide.** Cualquier cuenta puede extender el TTL de cualquier entrada, así que el vencimiento no puede depender solo de él. El lanzamiento guarda `vence_en`, la racha y el escudo guardan su último ledger, y el ranking se identifica por número de semana: el contrato compara esos valores con el ledger actual. Hay tests que extienden el TTL a mano y comprueban que el contrato igual da por vencido el lanzamiento, la racha y el escudo.

La interfaz muestra ese tiempo con barras: combustible, racha, recarga del escudo y cierre de la semana. Además, el panel **TTL en la red** consulta `getLedgerEntries` y muestra el `liveUntilLedgerSeq` real de cada entrada (contrato, récord, racha, escudo, combustible y ranking), o indica que ya no existe porque la red la borró.

## Seguridad

| Riesgo | Mitigación |
|---|---|
| Simular el despegue y enviarlo solo si gana | La explosión se sortea al cargar; al despegar ya está fija. |
| Contrato intermediario que revierte si pierde | Al cargar no hay resultado que mirar: no se devuelve ni hay lectura pública. |
| Leer la explosión desde el ledger | Apuesta y salida ya están fijadas; la única opción es no despegar, que también pierde. |
| Extender el TTL para congelar un lanzamiento | El contrato verifica `vence_en`. |
| Banca sin fondos | Ningún premio posible supera el 5 % de la banca. |
| Firmas | `cargar` y `despegar` exigen la firma del jugador; `retirar_banca` y `set_limites`, la del admin. |

Límites conocidos: el PRNG de Soroban alcanza para Testnet pero no para dinero real, y el admin puede retirar fondos de la banca (no puede tocar partidas ni récords).

## Desarrollo

Requiere Rust con el target `wasm32v1-none`, [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30+ y Node 20+.

```bash
cargo test                 # tests del contrato
./scripts/deploy.sh        # despliega en Testnet y escribe el ID en el frontend

cd frontend
npm install
npm run dev
```

La estructura del código y las decisiones de diseño están en [docs/arquitectura.md](docs/arquitectura.md).

Rust · soroban-sdk 30 · React 19 · Vite · TypeScript · @stellar/stellar-sdk · Stellar Wallets Kit · GitHub Pages
