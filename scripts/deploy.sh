#!/usr/bin/env bash
# Despliega Lumen Rocket en Testnet, carga la banca y escribe el ID en el frontend.
# Uso: ./scripts/deploy.sh            (variables opcionales: CUENTA, BANCA_XLM)
# La clave de la cuenta queda en la config del CLI de Stellar, nunca en el repo.
set -euo pipefail

RED=testnet
CUENTA="${CUENTA:-lumen-admin}"
BANCA_XLM="${BANCA_XLM:-9000}"
APUESTA_MIN=10000000      # 1 XLM en stroops
APUESTA_MAX=500000000     # 50 XLM en stroops

cd "$(dirname "$0")/.."

if ! stellar keys address "$CUENTA" >/dev/null 2>&1; then
  echo "→ Creando y fondeando la cuenta $CUENTA con Friendbot"
  stellar keys generate "$CUENTA" --network "$RED" --fund
fi
ADMIN="$(stellar keys address "$CUENTA")"
echo "→ Admin: $ADMIN"

echo "→ Compilando el contrato"
stellar contract build
WASM="${CARGO_TARGET_DIR:-target}/wasm32v1-none/release/lumen_rocket.wasm"

XLM="$(stellar contract id asset --asset native --network "$RED")"
echo "→ Contrato del XLM nativo (SAC): $XLM"

echo "→ Desplegando"
ID="$(stellar contract deploy --wasm "$WASM" --source "$CUENTA" --network "$RED" -- \
  --admin "$ADMIN" --token "$XLM" --apuesta_min "$APUESTA_MIN" --apuesta_max "$APUESTA_MAX")"
echo "→ Contrato: $ID"

echo "→ Cargando la banca con $BANCA_XLM XLM"
stellar contract invoke --id "$ID" --source "$CUENTA" --network "$RED" -- \
  depositar_banca --de "$ADMIN" --monto "$((BANCA_XLM * 10000000))"

cat > frontend/src/contrato.json <<JSON
{
  "contractId": "$ID",
  "admin": "$ADMIN"
}
JSON
echo "✓ Listo. ID guardado en frontend/src/contrato.json"
echo "  https://stellar.expert/explorer/testnet/contract/$ID"
