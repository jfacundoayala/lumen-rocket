# SPEC inicial — Lumen Rocket

> Documento de diseño del comienzo del proyecto. Después se sumaron la salida libre (x1.10 a x50), el escudo diario y el ranking semanal: la versión final está en el [README](README.md).

**En una frase:** cargás combustible con XLM, elegís en qué multiplicador bajarte y despegás: si el cohete llega a tu multiplicador antes de explotar, cobrás.

Entrega: oppia labs climb (hackatón). Plazo: mañana.

## 1. Reglas del juego

1. **Cargar combustible** (tx 1, una firma):
   - Apostás entre **1 y 50 XLM** (la máxima la puede ajustar el admin).
   - Elegís tu salida: **x1.5, x2, x3, x5 o x10**.
   - El contrato cobra la apuesta y sortea en secreto el **punto de explosión**.
   - Tenés **15 minutos** para despegar. Solo un lanzamiento pendiente por jugador.
2. **Despegar** (tx 2, una firma):
   - Si el punto de explosión ≥ tu salida: **cobrás apuesta × multiplicador**.
   - Si no: perdés la apuesta.
   - El front anima el vuelo. Si ganaste, el cohete sigue subiendo hasta que explota, para que veas cuánto más habría aguantado.
3. **Si no despegás en 15 minutos:** el combustible se evapora y la apuesta queda para la banca.

### Probabilidades (justas y públicas)
Chance de llegar a ×m = 97 % ÷ m. La casa se queda con el 3 %. Un 3 % de las veces explota en la plataforma (< x1.00).

| Salida | Chance de ganar | Pago |
|---|---|---|
| x1.5 | 64,7 % | ×1.5 |
| x2 | 48,5 % | ×2 |
| x3 | 32,3 % | ×3 |
| x5 | 19,4 % | ×5 |
| x10 | 9,7 % | ×10 |

Sorteo: `r` = número al azar entre 1 y 1.000.000, y `explosion_x100 = 97.000.000 / r` (tope x1000). Así P(explosión ≥ m) = 0,97/m exacto.

### Racha y ranking
- **Racha:** vuelos ganados seguidos **con salida x2 o más** (así no se infla con x1.5). Perder corta la racha. **Si no volvés a jugar en 24 h, la racha se apaga.**
- **Récord personal:** mejor racha, vuelos jugados, vuelos ganados, XLM apostados y XLM ganados.
- **Top 10 global:** las 10 mejores rachas de la historia.
- **Últimos 10 vuelos:** el historial de puntos de explosión, visible para todos.

## 2. Uso del TTL (el centro del proyecto)

| Dato | Almacenamiento | Vida | Por qué |
|---|---|---|---|
| Lanzamiento pendiente (apuesta, salida, explosión, vence_en) | **Temporal** | lógica 15 min (180 ledgers), TTL 1 día | Es un dato que solo vale un rato. Si se abandona, se borra solo y nadie paga por guardarlo. |
| Racha actual (+ ledger de la última jugada) | **Temporal** | 24 h (17.280 ledgers), se extiende al jugar | Que caduque sola es justamente la regla. |
| Récord personal | **Persistente** | se extiende a 30 días en cada jugada (umbral 29 días) | No se puede reconstruir. Si dejás de jugar, se archiva (no se borra) y se restaura sola cuando volvés: "tu récord hiberna". |
| Config, Top 10, últimos vuelos | **Instancia** | se extiende en cada llamada (umbral 29 → 30 días) | Es estado global: comparte TTL con el contrato y nunca necesita restauración. |

**Regla de oro (sale de la documentación de Stellar):** *nunca depender de que un TTL venza para la lógica del juego*, porque cualquiera puede extender el TTL de cualquier entrada sin permiso. Por eso:
- El lanzamiento guarda `vence_en` (número de ledger) y **el contrato verifica el vencimiento él mismo**. El TTL temporal es solo la limpieza automática.
- La racha guarda el ledger de la última jugada y el contrato la anula si pasaron más de 24 h, aunque la entrada siga viva.

**En el front:** una barra en vivo muestra cuánto le queda a tu lanzamiento (15 min) y a tu racha (24 h), y un aviso indica si tu récord está por archivarse.

## 3. Auditoría del diseño (riesgos y cómo se resuelven)

| # | Riesgo | Solución |
|---|---|---|
| 1 | Simular la tx y enviarla solo si gana | El sorteo ocurre en la tx 1 y en ese momento no te da ningún resultado. Simular la tx 2 no sirve: la apuesta ya está fija. |
| 2 | Un contrato intermediario que revierte si pierde | En la tx 1 no hay nada que mirar: no se devuelve el sorteo, no hay getter y un contrato no puede leer el almacenamiento de otro. En la tx 2 el resultado ya está fijo, así que revertir no lo cambia. |
| 3 | Leer el punto de explosión del ledger antes de despegar | Se puede, pero no sirve: apuesta y salida ya están fijas. Lo único que podés hacer es no despegar, y eso es perder igual. |
| 4 | Extender el TTL de tu lanzamiento para "congelarlo" | El vencimiento lo verifica el contrato con `vence_en`, así que extender el TTL no cambia nada. |
| 5 | La banca no alcanza para pagar | Al cargar, el pago posible no puede superar el 5 % del saldo de la banca. Límite conocido: muchos ganadores al mismo tiempo podrían vaciarla; queda en el README. |
| 6 | Admin con poder (puede retirar la banca) | Es centralización explícita, se documenta. El admin solo puede retirar, cargar la banca y ajustar la apuesta máxima: no toca partidas ni récords. |
| 7 | PRNG de Soroban predecible por un validador | Aceptable en testnet. Se aclara en el README que no sirve para dinero real. |
| 8 | Inflar la racha con apuestas mínimas | Apuesta mínima de 1 XLM y la racha solo cuenta salidas x2 o más. |
| 9 | Un récord archivado rompe la transacción | La simulación agrega la restauración automática (Protocolo 23+). El front la maneja y avisa. |
| 10 | Overflow en los montos | `i128` con aritmética verificada; montos en stroops. |

## 4. Contrato (Rust / soroban-sdk)

Funciones públicas:
- `__constructor(admin, token_xlm)`
- `cargar(jugador, apuesta, salida_x100)` → devuelve `vence_en`
- `despegar(jugador)` → `{ gano, explosion_x100, pago, racha }`
- `lanzamiento(jugador)` → `Option<{ apuesta, salida, vence_en }>` (**sin** la explosión)
- `perfil(jugador)`, `racha(jugador)`, `top10()`, `ultimos_vuelos()`, `config()`
- Admin: `depositar_banca(de, monto)` (cualquiera puede), `retirar_banca(monto)`, `set_apuesta_max(monto)`
- Eventos: `cargado`, `vuelo` (resultado), `evaporado`

Tests: reglas, distribución del sorteo, vencimiento lógico y por TTL (`env.ledger().set`), racha que caduca, top 10 ordenado, límites de banca, auth.

## 5. Frontend

- React + Vite + TypeScript, `@stellar/stellar-sdk` y **Stellar Wallets Kit**.
- Una sola pantalla: conectar wallet → elegir apuesta y salida → Cargar → Despegar (cohete en SVG/CSS que sube con el contador ×) → resultado.
- Paneles: mi racha (con barra de TTL), mi récord, Top 10, últimos vuelos.
- Estilo espacial oscuro, animación mínima, responsive.
- Textos en **español neutro con "tú"** (el equipo que evalúa es de Costa Rica): nada de voseo ni modismos rioplatenses, ni en la página ni en el README.
- Publicado en Vercel.

## 6. Entrega

- Repo nuevo en GitHub, rama `main`, más de 20 commits chicos a lo largo del trabajo.
- README: cómo se juega, cómo se usa el TTL y por qué, dirección del contrato en Testnet, link del front y límites conocidos.
- Contrato en Testnet, con la banca cargada desde una cuenta de deploy (nunca se commitean claves).
