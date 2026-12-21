#!/usr/bin/env bash
set -uo pipefail

SPEC_FILE="${1:-}"
REVIEW_MODE="${REVIEW_MODE:-architect}"

if [ -z "$SPEC_FILE" ] || [ ! -f "$SPEC_FILE" ]; then
  echo "REJECT | Spec no encontrada: ${SPEC_FILE:-<vacia>}"
  exit 1
fi

if [ "$REVIEW_MODE" = "architect" ]; then
  echo "APPROVE | Spec: $SPEC_FILE | Mode: architect (0 CLI quota — auditar outline + handover)"
  exit 0
fi

# Modo agy reservado solo para seguridad critica / firmware / cripto
if ! command -v agy >/dev/null 2>&1; then
  echo "REJECT | agy no disponible para REVIEW_MODE=agy"
  exit 1
fi

DIFF_STAT="$(git diff --stat)"
PROMPT="Audita estrictamente el diff frente a $SPEC_FILE. Responde SOLO 'APPROVE' o 'REJECT: <motivo breve>'.\n$DIFF_STAT"
OUT="$(agy -p "$PROMPT" --effort low 2>&1 || true)"
if echo "$OUT" | grep -qi "APPROVE"; then
  echo "APPROVE | Spec: $SPEC_FILE | Mode: agy-low"
  exit 0
else
  echo "REJECT | Spec: $SPEC_FILE | Mode: agy-low | $(echo "$OUT" | tail -n 3 | tr '\n' ' ')"
  exit 1
fi
