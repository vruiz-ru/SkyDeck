#!/usr/bin/env bash
# scripts/review_gate.sh — Auditoría de git diff en contexto limpio (contexto aislado)
# Uso: ./scripts/review_gate.sh [ruta/a/spec.md]

set -u

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR" || exit 1

mkdir -p .tmp
REVIEW_OUT=".tmp/last_review.md"
REVIEW_STATUS=".tmp/review.status"

SPEC_FILE="${1:-}"
if [[ -z "$SPEC_FILE" ]]; then
  SPEC_FILE="$(find specs docs/sdd -maxdepth 2 -name '*.md' ! -name 'TEMPLATE.md' 2>/dev/null | sort | tail -n 1)"
fi

DIFF_CONTENT="$(git diff HEAD 2>/dev/null || git diff)"
UNTRACKED="$(git ls-files --others --exclude-standard)"

if [[ -z "$DIFF_CONTENT" && -z "$UNTRACKED" ]]; then
  echo "SKIP | Sin cambios pendientes respecto a HEAD" | tee "$REVIEW_STATUS"
  exit 0
fi

SPEC_TEXT="(Sin archivo de especificación proporcionado)"
if [[ -n "$SPEC_FILE" && -f "$SPEC_FILE" ]]; then
  SPEC_TEXT="$(cat "$SPEC_FILE")"
fi

# Limitar diff si supera 1200 líneas para proteger ventana del revisor
DIFF_TRUNCATED="$(printf "%s\n" "$DIFF_CONTENT" | head -n 1200)"

PROMPT="Actúa como Senior Code & Security Reviewer independiente. Audita ÚNICAMENTE esta especificación SDD y el git diff resultante.

ESPECIFICACIÓN ACTIVA (${SPEC_FILE:-none}):
${SPEC_TEXT}

ARCHIVOS NUEVOS SIN TRACKING:
${UNTRACKED:-ninguno}

GIT DIFF:
${DIFF_TRUNCATED}

INSTRUCCIONES DE AUDITORÍA:
1. Verifica si se modificó algún archivo fuera de la lista blanca (scope) o se superó el límite de líneas.
2. Verifica cumplimiento exacto de contratos, tipos, edge cases y presencia de tests.
3. Busca bugs de concurrencia, memoria, seguridad (inyecciones, secretos, validación de entrada) o código legado sin limpiar.
4. Responde en máximo 12 líneas. La PRIMERA línea debe ser exactamente:
   VERDICT: APPROVE
   o bien:
   VERDICT: REQUEST_CHANGES"

if ! command -v agy >/dev/null 2>&1; then
  echo "WARN | agy CLI no encontrado en PATH. Guarda diff listo para revisión manual en $REVIEW_OUT" | tee "$REVIEW_STATUS"
  printf "%s\n" "$PROMPT" > "$REVIEW_OUT"
  exit 0
fi

if timeout 180s agy -p "$PROMPT" --output-format text > "$REVIEW_OUT" 2>&1; then
  if grep -q "VERDICT: APPROVE" "$REVIEW_OUT"; then
    echo "APPROVE | Spec: ${SPEC_FILE:-N/A}" > "$REVIEW_STATUS"
    cat "$REVIEW_OUT"
    exit 0
  else
    echo "REQUEST_CHANGES | Spec: ${SPEC_FILE:-N/A}" > "$REVIEW_STATUS"
    cat "$REVIEW_OUT"
    exit 1
  fi
else
  rc=$?
  echo "ERROR | Fallo ejecutando review_gate (exit $rc)" | tee "$REVIEW_STATUS"
  tail -n 15 "$REVIEW_OUT"
  exit "$rc"
fi
