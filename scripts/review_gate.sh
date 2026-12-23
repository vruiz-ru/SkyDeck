#!/usr/bin/env bash
set -uo pipefail

SPEC_FILE="${1:-}"
REVIEW_MODE="${REVIEW_MODE:-auto}"

if [ -z "$SPEC_FILE" ] || [ ! -f "$SPEC_FILE" ]; then
  echo "REJECT | Spec no encontrada: ${SPEC_FILE:-<vacia>}"
  exit 1
fi

# Tier 0: Recolectar cambios reales (tracked + untracked)
TRACKED="$(git diff --name-only HEAD 2>/dev/null || true)"
UNTRACKED="$(git ls-files --others --exclude-standard 2>/dev/null || true)"
ALL_CHANGED="$(printf "%s\n%s\n" "$TRACKED" "$UNTRACKED" | sed '/^$/d' | grep -v '^blueprint-out/' | sort -u)"

if [ -z "$ALL_CHANGED" ]; then
  echo "REJECT | Tier 0: No hay cambios reales (tracked ni untracked) para auditar."
  exit 1
fi

# Detección automática de riesgo (Tier 2 Crítico vs Tier 1 Estándar)
TIER="1"
if echo "$ALL_CHANGED" | grep -qE '^(firmware/|physics-core/|bridge/|specs/02-contracts\.md|specs/adr/|specs/test-vectors/)' \
   || echo "$SPEC_FILE" | grep -qE '(fase-01|fase-02)'; then
  TIER="2"
fi

# Construir contexto acotado (extracto spec + diff real <= 350 L + preview untracked)
SPEC_EXCERPT="$(head -n 80 "$SPEC_FILE")"
REAL_DIFF="$(git diff HEAD -- . ':(exclude)*.wasm' ':(exclude)*.hdr' ':(exclude)blueprint-out/*' | head -n 350)"
UNTRACKED_PREVIEW=""
for uf in $UNTRACKED; do
  case "$uf" in blueprint-out/*) continue ;; esac
  if [ -f "$uf" ]; then
    UNTRACKED_PREVIEW="${UNTRACKED_PREVIEW}"$'\n'"--- NEW FILE: $uf ---"$'\n'"$(head -n 60 "$uf")"
  fi
done

PROMPT="$(cat <<EOF
Eres un revisor estricto de SkyDeck (ElMetodo v3.3).
Audita los cambios frente a la spec $SPEC_FILE.
NO uses herramientas ni leas archivos del disco; audita SOLO el texto siguiente. NOTA: verify.sh ya pasó en verde antes de invocarte y TÚ eres el propio review_gate; NO rechaces por falta de logs de verify/review_gate ni por telemetría (blueprint-out/). Audita únicamente el código, contratos y whitelist del diff. Responde en tu última línea EXACTAMENTE 'APPROVE' si cumple contratos, whitelist y calidad, o 'REJECT: <motivo concreto>' si hay algún fallo.

=== SPEC (extracto) ===
$SPEC_EXCERPT

=== DIFF REAL (acotado 350 L) ===
$REAL_DIFF

=== ARCHIVOS NUEVOS (preview) ===
$UNTRACKED_PREVIEW
EOF
)"

# Tier 2 (Crítico): Obliga a agy, bloquea architect y nunca degrada a modelos gratuitos
if [ "$TIER" = "2" ]; then
  if ! command -v agy >/dev/null 2>&1; then
    echo "BLOCKED_QUOTA | Tier 2 Crítico requiere agy CLI (no instalado)."
    exit 2
  fi
  OUT="$(agy -p "$PROMPT" --effort low 2>&1)"
  RC=$?
  if [ $RC -ne 0 ] || echo "$OUT" | grep -qiE '(quota|limit|rate.?limit|429)'; then
    echo "BLOCKED_QUOTA | Tier 2 Crítico detenido: agy sin cuota o error ($RC). No se degrada a modelo gratuito."
    exit 2
  fi
  FIRST_LINE="$(echo "$OUT" | sed -E 's/\x1b\[[0-9;]*[a-zA-Z]//g' | grep -vE '^[[:space:]]*(>|→|$)' | tail -n 1 | tr -d '\r')"
  if echo "$FIRST_LINE" | grep -qE '^APPROVE$'; then
    echo "APPROVE | Spec: $SPEC_FILE | Tier: 2 (agy-low)"
    exit 0
  else
    echo "REJECT | Spec: $SPEC_FILE | Tier: 2 (agy-low) | $FIRST_LINE"
    exit 1
  fi
fi

# Tier 1 (Estándar): OpenCode Free por defecto (o architect solo si se fuerza explícitamente)
if [ "$REVIEW_MODE" = "architect" ]; then
  echo "APPROVE | Spec: $SPEC_FILE | Tier: 1 | Mode: architect (0 CLI quota)"
  exit 0
fi

if ! command -v opencode >/dev/null 2>&1; then
  echo "REJECT | Tier 1 requiere opencode CLI en PATH."
  exit 1
fi

OUT="$(timeout 45s opencode run -m opencode/deepseek-v4.1-flash-free "$PROMPT" 2>&1)"
RC=$?
if [ $RC -ne 0 ]; then
  echo "REJECT | Tier 1 fallo al invocar opencode (exit $RC): $(echo "$OUT" | tail -n 2 | tr '\n' ' ')"
  exit 1
fi

FIRST_LINE="$(echo "$OUT" | sed -E 's/\x1b\[[0-9;]*[a-zA-Z]//g' | grep -vE '^[[:space:]]*(>|→|$)' | tail -n 1 | tr -d '\r')"
if echo "$FIRST_LINE" | grep -qE '^APPROVE$'; then
  echo "APPROVE | Spec: $SPEC_FILE | Tier: 1 (opencode/deepseek-v4.1-flash-free)"
  exit 0
else
  echo "REJECT | Spec: $SPEC_FILE | Tier: 1 (opencode) | $FIRST_LINE"
  exit 1
fi
