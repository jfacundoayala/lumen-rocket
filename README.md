<div align="center">

<img src="frontend/public/cohete.svg" width="72" alt="" />

# Lumen Rocket

**El cohete sube. Tú decides cuándo saltar.**<br/>
Un crash game donde cada regla, cada XLM y cada explosión viven en la cadena.

[![Contrato](https://github.com/jfacundoayala/lumen-rocket/actions/workflows/contrato.yml/badge.svg)](https://github.com/jfacundoayala/lumen-rocket/actions/workflows/contrato.yml)
[![Pages](https://github.com/jfacundoayala/lumen-rocket/actions/workflows/pages.yml/badge.svg)](https://github.com/jfacundoayala/lumen-rocket/actions/workflows/pages.yml)

### [Despegar ahora →](https://jfacundoayala.github.io/lumen-rocket/)

<img src="docs/img/vuelo.png" width="640" alt="Vuelo en Lumen Rocket con salida en x2 y el cohete siguiendo hasta x5.20" />

</div>

Cargas combustible con XLM, marcas el multiplicador al que quieres llegar y aprietas despegar. La curva trepa, el pulso se acelera y en algún punto el cohete revienta. Si para entonces ya pasó tu marca, cobras. Si no, la banca se queda con la apuesta.

Lo que separa a Lumen Rocket de cualquier crash de casino es dónde vive la verdad. No hay servidor que tire los dados ni base de datos que alguien pueda editar a medianoche. El punto de explosión lo sortea un contrato Soroban en el mismo momento en que firmas la carga, y desde ahí nadie lo puede mover. Ni tú, ni nosotros.

| | |
|---|---|
| Contrato en Testnet | `CA2WHZNQJGXOPJRNQTJ42QHCDHMC2Z43DGEDSHVNVC6FNPW6X5PADKKL` |
| Explorador | [Ver en stellar.expert](https://stellar.expert/explorer/testnet/contract/CA2WHZNQJGXOPJRNQTJ42QHCDHMC2Z43DGEDSHVNVC6FNPW6X5PADKKL) |
| Red | Stellar Testnet, con XLM de prueba sin valor real |

## Tres pasos hasta las estrellas

1. **Conecta tu wallet.** Varial, xBull, Lobstr, Albedo o Hana, todas a través de Stellar Wallets Kit. Si tu cuenta está vacía, la página te acerca Friendbot en un clic.
2. **Carga combustible.** Apuesta entre 1 y 50 XLM y elige tu salida entre x1.10 y x50. En cuanto firmas, el contrato fija en secreto dónde va a explotar el cohete.
3. **Despega.** Tienes 15 minutos. Si el cohete alcanza tu salida, cobras la apuesta multiplicada. Si explota antes, la pierdes. Si dejas pasar el plazo, el combustible se evapora.

¿Quieres sentir el vuelo antes de firmar nada? El **vuelo de práctica** corre el mismo sorteo que el contrato, en tu navegador y sin gastar un stroop.

## Más que un vuelo

- **Escudo diario.** Una vez cada 24 horas puedes volar protegido. Si el cohete explota antes de tu salida, tu racha sigue en pie.
- **Rachas.** Encadena victorias saltando en x2 o más alto. Veinticuatro horas sin jugar y la racha se apaga.
- **Temporadas semanales.** Top 10 de esta semana, de la anterior y de todos los tiempos, sin que nadie tenga que reiniciar nada.
- **Vuelos en vivo.** Lo que juega el resto aparece al instante, leído directo de los eventos del contrato.
- **Todo verificable.** Cada resultado enlaza la transacción donde se sorteó la explosión y la del despegue.
- **Logros, repetir vuelo, compartir y sonido** para los que se quedan una ronda más.

## Las cuentas claras

Lumen Rocket no esconde su matemática. La ventaja de la casa es del 5 % y está escrita en el contrato, a la vista de cualquiera que lo consulte. La chance de llegar a ×m es exactamente 0,95 ÷ m, y uno de cada veinte vuelos explota apenas sale de la plataforma.

| Salida | Chance | Pago |
|---|---|---|
| x1.5 | 63,3 % | ×1.5 |
| x2 | 47,5 % | ×2 |
| x3 | 31,7 % | ×3 |
| x5 | 19,0 % | ×5 |
| x10 | 9,5 % | ×10 |
| x50 | 1,9 % | ×50 |

Por dentro el contrato toma un entero `r` uniforme entre 1 y 1.000.000 y calcula `explosion_x100 = (100 − ventaja) × 1.000.000 / r`, con techo en x1000. Un test contrasta esa curva contra 100.000 muestras del PRNG real de Soroban.

### Banca, reserva y tesorería

Una casa que no puede pagar no es una casa. Por eso el dinero se mueve con tres reglas simples que el contrato cumple solo.

- **La banca paga los premios.** Ningún vuelo puede prometer más del 5 % de lo que hay en ella, así un golpe de suerte nunca la deja seca.
- **La reserva va primero.** Cada apuesta perdida rellena la banca hasta su piso de 9.000 XLM antes de cualquier otra cosa.
- **El excedente es la ganancia de Lumen.** Lo que supera la reserva viaja a la tesorería del proyecto en la misma transacción, suma al contador `ganancia_total` y deja un evento `ganancia` en la cadena.

- **La reserva no se toca.** El admin solo puede retirar lo que pasa de la reserva, y la reserva solo puede subir. Ni siquiera el dueño del contrato puede llevarse la plata que paga los premios.

Cualquiera puede leer la reserva, la banca y la ganancia acumulada desde el panel **Reglas de la casa** o desde el explorador. Las ganancias de Lumen se ven igual que los premios de los jugadores, con su transacción y su monto, y cada depósito, retiro o cambio de reglas deja su propio evento.

## TTL, la memoria con fecha de vencimiento

En Soroban cada dato vive una cantidad de ledgers y Lumen Rocket convierte eso en mecánica de juego. El almacenamiento **temporal** se borra solo y es el más barato. El **persistente** se archiva y se puede restaurar. El de **instancia** comparte vida con el contrato. Cada dato usa el que corresponde a cuánto tiene que durar.

| Dato | Tipo | Vida | Por qué |
|---|---|---|---|
| Combustible cargado | Temporal | 15 min más 1 h de margen | Solo importa un rato. Si alguien lo abandona, la red lo limpia sin costo para nadie. |
| Uso del escudo | Temporal | 24 h más 1 h | Mientras existe, el escudo se recarga. Cuando vence, vuelve solo. |
| Racha | Temporal | 24 h más 1 h, renovada en cada vuelo | Que caduque sola es la regla del juego. |
| Ranking semanal | Temporal | Hasta el cierre de la semana siguiente | Temporadas automáticas sin una línea de código de limpieza. |
| Perfil del jugador | Persistente | 30 días, extendido en cada vuelo | Tu historia no se reconstruye. Si se archiva, vuelve cuando vuelves a jugar. |
| Reglas, ganancia, Top 10 y últimos vuelos | Instancia | 30 días, extendido en cada llamada | Estado global que nunca debe archivarse. |

**El TTL limpia, el contrato decide.** Cualquier cuenta puede extender el TTL de cualquier entrada, así que el juego nunca confía solo en él. El combustible guarda `vence_en`, la racha y el escudo guardan su último ledger y el ranking se indexa por número de semana. El contrato compara esos valores con el ledger actual, y hay tests que estiran el TTL a mano para comprobar que igual da por vencido lo que tiene que vencer.

En pantalla ese tiempo se ve con barras que se vacían. El panel **TTL en la red** va más lejos y consulta `getLedgerEntries` para mostrar el `liveUntilLedgerSeq` real de cada entrada, o avisa cuando la red ya la borró.

## Blindado por diseño

| Ataque | Por qué no funciona |
|---|---|
| Simular el despegue y enviarlo solo si gana | La explosión se sortea al cargar. Cuando firmas el despegue ya está fija. |
| Un contrato intermediario que carga, despega y revierte si pierde | Carga y despegue nunca comparten ledger. Un test lo prueba con un contrato atacante que choca contra `DespegueAnticipado`. |
| Leer la explosión desde el ledger | Apuesta y salida ya están fijadas y la única salida es no despegar, que también pierde. |
| Estirar el TTL para congelar un lanzamiento | El contrato verifica `vence_en` por su cuenta. |
| Vaciar la banca con un solo vuelo | Ningún premio posible supera el 5 % de la banca. |
| Muchas cuentas exprimiendo el escudo | El escudo cuida la racha y no devuelve dinero, así ningún vuelo tiene valor esperado positivo. |
| El admin vaciando la banca | `retirar_banca` no puede tocar la reserva y `set_reglas` no puede bajarla. |
| Firmas ajenas | `cargar` y `despegar` exigen la firma del jugador. `set_reglas` y `retirar_banca` exigen la del admin. |

Lo que todavía no resuelve, dicho de frente. El PRNG de Soroban alcanza para Testnet pero no para dinero real, que pediría aleatoriedad verificable externa. El punto de explosión queda en el ledger y se puede leer, aunque no sirve de nada con la apuesta ya fijada. Si muchos jugadores cargan apuestas máximas a la vez, la banca podría quedar corta y el último ganador cobraría lo que haya, algo que el tope del 5 % hace muy improbable. Y un combustible que nadie vuelve a tocar se borra con su TTL sin sumar al perfil.

## Bajo el capó

45 tests del contrato corren en cada push junto con `cargo fmt`, `clippy` sin warnings y la compilación a WASM. El frontend se publica solo en GitHub Pages.

```bash
cargo test                 # tests del contrato
./scripts/deploy.sh        # despliega en Testnet, carga la banca y escribe el ID en el frontend

cd frontend
npm install
npm run dev
```

Necesitas Rust con el target `wasm32v1-none`, [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30 o superior y Node 20 o superior. La arquitectura y las decisiones de diseño están contadas en [docs/arquitectura.md](docs/arquitectura.md).

<div align="center">

Rust · soroban-sdk 30 · React 19 · Vite · TypeScript · @stellar/stellar-sdk · Stellar Wallets Kit · GitHub Pages

</div>
