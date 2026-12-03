#!/usr/bin/env bash
# Despliega Lumen Rocket en Testnet, carga la banca y escribe el ID en el frontend.
# Uso: ./scripts/deploy.sh
# Variables opcionales: CUENTA, TESORERIA, BANCA_XLM, VENTAJA_PCT
# Las claves quedan en la config del CLI de Stellar, nunca en el repo.
set -euo pipefail

RED=testnet
CUENTA="${CUENTA:-lumen-admin}"
TESORERIA="${TESORERIA:-lumen-tesoreria}"
BANCA_XLM="${BANCA_XLM:-9000}"
VENTAJA_PCT="${VENTAJA_PCT:-5}"
STROOPS=10000000
APUESTA_MIN=$((1 * STROOPS))
APUESTA_MAX=$((50 * STROOPS))
RESERVA=$((BANCA_XLM * STROOPS))

cd "$(dirname "$0")/.."

cuenta() {
  if ! stellar keys address "$1" >/dev/null 2>&1; then
    echo "→ Creando y fondeando la cuenta $1 con Friendbot" >&2
    stellar keys generate "$1" --network "$RED" --fund >&2
  fi
  stellar keys address "$1"
}

ADMIN="$(cuenta "$CUENTA")"
DESTINO="$(cuenta "$TESORERIA")"
echo "→ Admin      $ADMIN"
echo "→ Tesorería  $DESTINO"

echo "→ Compilando el contrato"
stellar contract build
WASM="${CARGO_TARGET_DIR:-target}/wasm32v1-none/release/lumen_rocket.wasm"
XLM="$(stellar contract id asset --asset native --network "$RED")"

echo "→ Desplegando con ventaja del $VENTAJA_PCT % y reserva de $BANCA_XLM XLM"
REGLAS="{\"apuesta_min\":\"$APUESTA_MIN\",\"apuesta_max\":\"$APUESTA_MAX\",\"reserva\":\"$RESERVA\",\"ventaja_pct\":$VENTAJA_PCT}"
ID="$(stellar contract deploy --wasm "$WASM" --source "$CUENTA" --network "$RED" -- \
  --admin "$ADMIN" --token "$XLM" --tesoreria "$DESTINO" --reglas "$REGLAS")"
echo "→ Contrato   $ID"

echo "→ Cargando la banca con $BANCA_XLM XLM"
stellar contract invoke --id "$ID" --source "$CUENTA" --network "$RED" -- \
  depositar_banca --de "$ADMIN" --monto "$RESERVA"

cat > frontend/src/contrato.json <<JSON
{
  "contractId": "$ID",
  "admin": "$ADMIN"
}
JSON
echo "✓ Listo. ID guardado en frontend/src/contrato.json"
echo "  https://stellar.expert/explorer/testnet/contract/$ID"
