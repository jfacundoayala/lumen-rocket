<div align="center">

<img src="frontend/public/cohete.svg" width="72" alt="" />

# Lumen Rocket — un crash game donde cada regla y cada XLM viven en la cadena

[![Contrato](https://github.com/jfacundoayala/lumen-rocket/actions/workflows/contrato.yml/badge.svg)](https://github.com/jfacundoayala/lumen-rocket/actions/workflows/contrato.yml)
[![Pages](https://github.com/jfacundoayala/lumen-rocket/actions/workflows/pages.yml/badge.svg)](https://github.com/jfacundoayala/lumen-rocket/actions/workflows/pages.yml)

</div>

> [!NOTE]
> **Por qué existe:** tarea de la **semana 3 del Pura Vida Bootcamp** (Stellar), para practicar almacenamiento con TTL por tipo de dato y la conexión de billeteras con Stellar Wallets Kit. Es un ejercicio del curso, en Testnet y con XLM de prueba.

> El cohete sube, el jugador decide cuándo saltar, y el punto de explosión lo sortea un contrato Soroban en el momento en que se firma la apuesta: nadie lo puede mover después, ni el jugador ni la casa.

**El problema.** En un crash game común el resultado lo tira el servidor de la casa. El jugador no
puede comprobar que la explosión no se eligió después de ver su apuesta, ni cuál es la ventaja real
de la casa, ni si la casa tiene con qué pagar un premio grande. Tiene que confiar en una base de
datos que alguien puede editar.

**El caso de ejemplo.** Un jugador carga 10 XLM y marca su salida en x2. Al firmar `cargar`, el
contrato cobra la apuesta y sortea en secreto dónde explota el cohete. En la transacción siguiente
firma `despegar`: el cohete sigue hasta x5.20, ya pasó su marca, y el contrato le paga 20 XLM. Si
hubiera explotado en x1.40, la apuesta quedaba en la banca. La chance de llegar a x2 es 47,5 %.

<p align="center"><img src="docs/img/vuelo.png" width="640" alt="Vuelo en Lumen Rocket con salida en x2 y el cohete siguiendo hasta x5.20" /></p>

**Pura Vida Bootcamp · Stellar Testnet, con XLM de prueba sin valor real**

## Links

| | |
|---|---|
| **Demo en vivo** | **[jfacundoayala.github.io/lumen-rocket](https://jfacundoayala.github.io/lumen-rocket/)** |
| Contrato | [`CC7A6AV6RP3NB7AGAN2T4M65AAOSELV5O7T7VZ6MSYOMYTCAJDNGJPJL`](https://stellar.expert/explorer/testnet/contract/CC7A6AV6RP3NB7AGAN2T4M65AAOSELV5O7T7VZ6MSYOMYTCAJDNGJPJL) en Stellar Testnet |
| Demo en la red | Cada vuelo de la web enlaza la transacción de la carga y la del despegue. Todas las llamadas al contrato se ven en [stellar.expert](https://stellar.expert/explorer/testnet/contract/CC7A6AV6RP3NB7AGAN2T4M65AAOSELV5O7T7VZ6MSYOMYTCAJDNGJPJL) |
| Docs | [Arquitectura y decisiones de diseño](docs/arquitectura.md) |

## Qué hace

1. **Conectar.** El jugador conecta una wallet de Stellar Wallets Kit en Testnet. Si la cuenta está vacía, la web la fondea con Friendbot.
2. **Cargar.** `cargar` cobra una apuesta de 1 a 50 XLM con una salida entre x1.10 y x50 (y, si quiere, el escudo diario). En la misma llamada el contrato toma un entero `r` uniforme entre 1 y 1.000.000 y fija `explosion_x100 = (100 − ventaja) × 1.000.000 / r`, con techo en x1000.
3. **Despegar.** `despegar` exige la firma del jugador, un ledger posterior al de la carga y que no hayan pasado 15 minutos. Si la explosión supera la salida, paga la apuesta multiplicada. Si no, la apuesta queda en la banca. Si el plazo vence, el combustible se pierde: la próxima carga del jugador, o `cerrar_vencido` llamada por cualquiera, lo cierra como evaporado.
4. **Repartir lo perdido.** Cada apuesta perdida rellena la banca hasta su reserva. Lo que pasa de la reserva va a la tesorería en la misma transacción, suma a `ganancia_total` y deja un evento `ganancia`.
5. **Proteger la banca.** Cada carga reserva su premio posible (`comprometido`) hasta que el vuelo se cierra, y ningún premio supera el 5 % de la banca libre (`apuesta_max`). El admin solo puede usar `depositar_banca`, `retirar_banca` por encima de la reserva y de los premios reservados, y `set_reglas`, que no puede bajar la reserva.
6. **Jugar con TTL.** Racha, escudo diario y ranking semanal viven en almacenamiento temporal y vencen solos; el perfil y el lanzamiento pendiente son persistentes (un lanzamiento sin cerrar se archiva, no se borra, así una derrota siempre cuenta). Se leen con `racha`, `escudo`, `perfil`, `top10`, `top_semana`, `ultimos_vuelos`, `banca`, `comprometido` y `config`.

| Salida | x1.5 | x2 | x3 | x5 | x10 | x50 |
|---|---|---|---|---|---|---|
| Chance (0,95 ÷ m) | 63,3 % | 47,5 % | 31,7 % | 19,0 % | 9,5 % | 1,9 % |

**Resultados:** 61 tests del contrato, entre ellos uno que contrasta la curva de explosiones contra 100.000 muestras del PRNG de Soroban y otro con un contrato atacante que intenta cargar y despegar en el mismo ledger y choca contra `DespegueAnticipado`. La ventaja de la casa desplegada es del 5 % y la reserva de la banca, 9.000 XLM. Al 7/12/2026, stellar.expert registra 26 invocaciones al contrato y 0 errores.

## Por qué blockchain

| Pregunta | Respuesta |
|---|---|
| ¿Quién desconfía de quién? | El jugador desconfía de que la casa elija la explosión después de ver su apuesta o de que no pueda pagar. La casa desconfía de que el jugador vea el resultado antes de comprometerse o lo revierta si pierde |
| ¿Qué evento dispara algo on-chain? | `cargar` cobra la apuesta y sortea la explosión; `despegar` la compara con la salida y paga; una derrota manda el excedente a la tesorería |
| ¿Qué pasa si alguien miente o no cumple? | La casa no puede cambiar una explosión ya sorteada ni retirar la reserva. El jugador no puede simular el despegue y enviarlo solo si gana, porque la explosión ya está fija, ni cargar y despegar en el mismo ledger. Si no despega a tiempo, pierde la apuesta |
| ¿Quién paga o cobra, y cuánto? | El jugador apuesta de 1 a 50 XLM y cobra apuesta × salida si gana. La banca paga los premios. La casa cobra solo lo que supera la reserva de 9.000 XLM, con una ventaja escrita del 5 % |

Sin la cadena, el jugador tendría que creerle al servidor de la casa. Con el contrato, el sorteo, la ventaja, la banca y cada pago son públicos y nadie los puede editar.

## Correr

Necesitas Rust con el target `wasm32v1-none`, [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30 o superior y Node 20 o superior.

```bash
cargo test                 # 61 tests del contrato
./scripts/deploy.sh        # despliega en Testnet, carga la banca y escribe el ID en el frontend

cd frontend
npm install
npm run dev
```

## Real vs simulado

| Real | Simulado |
|---|---|
| Contrato desplegado en Stellar Testnet, con XLM nativo vía su Stellar Asset Contract | El XLM es de Testnet y no tiene valor |
| Sorteo, pagos, banca, reserva y tesorería ejecutados por el contrato | El vuelo de práctica corre el mismo sorteo en el navegador, sin tocar la red |
| Rachas, escudo, rankings y perfil guardados on-chain con su TTL | La aleatoriedad es el PRNG de Soroban, suficiente para Testnet pero no para dinero real |

## Estructura

```
contracts/lumen-rocket/src
  lib.rs        interfaz pública: valida, mueve fondos y coordina
  juego.rs      reglas puras: sorteo, pago, tope por banca, ganancia y rankings
  almacen.rs    cada dato con su tipo de almacenamiento y su TTL
  tipos.rs      estructuras, claves y errores
  eventos.rs    eventos cargado, vuelo, ganancia, deposito, retiro y reglas
  test.rs       61 tests
frontend/       React, Vite, TypeScript y Stellar Wallets Kit, publicado en GitHub Pages
scripts/        deploy.sh para Testnet
docs/           arquitectura y captura del vuelo
```

## Límites

- Solo Testnet. Con dinero real haría falta aleatoriedad verificable externa en lugar del PRNG de Soroban.
- El punto de explosión queda en el ledger y se puede leer, aunque no sirve de nada con la apuesta ya fijada.
- El contrato desplegado es la versión anterior; los arreglos de la auditoría del 10/12/2026 (premios reservados, lanzamiento persistente con `cerrar_vencido`, errores 13 a 15) llegan con el próximo despliegue. No tiene función de upgrade: hace falta un contrato nuevo.
- El admin puede cambiar las reglas con `set_reglas` (sin bajar la reserva). Los lanzamientos ya sorteados no se ven afectados.
- Sin auditoría externa.

Juan Facundo Ayala ([@jfacundoayala](https://github.com/jfacundoayala)) · Rust · soroban-sdk 30 · React 19 · Vite · @stellar/stellar-sdk
