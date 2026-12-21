#!/usr/bin/env bash
# scripts/handover.sh — Generador determinista de reporte de relevo (< 200 palabras, 0 tokens LLM)
# Uso: ./scripts/handover.sh [ruta/a/spec.md] [PASS|PARTIAL|BLOCKED]

set -u

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR" || exit 1

mkdir -p blueprint-out .tmp
OUT_FILE="blueprint-out/handover.md"

SPEC_FILE="${1:-}"
if [[ -z "$SPEC_FILE" ]]; then
  SPEC_FILE="$(find specs docs/sdd -maxdepth 2 -name '*.md' ! -name 'TEMPLATE.md' 2>/dev/null | sort | tail -n 1)"
fi

VERIFY_SUMMARY="SIN EJECUTAR"
[[ -f ".tmp/verify.status" ]] && VERIFY_SUMMARY="$(cat .tmp/verify.status)"

REVIEW_SUMMARY="SIN EJECUTAR"
[[ -f ".tmp/review.status" ]] && REVIEW_SUMMARY="$(cat .tmp/review.status)"

STATUS="${2:-}"
if [[ -z "$STATUS" ]]; then
  if [[ "$VERIFY_SUMMARY" == PASS* ]]; then
    STATUS="PASS"
  elif [[ "$VERIFY_SUMMARY" == FAIL* ]]; then
    STATUS="BLOCKED"
  else
    STATUS="PARTIAL"
  fi
fi

BRANCH="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo 'no-git')"
COMMIT_SHA="$(git rev-parse --short HEAD 2>/dev/null || echo 'uncommitted')"
TIMESTAMP="$(date -u '+%Y-%m-%d %H:%M UTC')"

CHANGED_FILES="$(git status --porcelain -uall 2>/dev/null | awk '{print $2}')"
if [[ -z "$CHANGED_FILES" ]]; then
  CHANGED_FILES="$(git diff-tree --no-commit-id --name-only -r HEAD 2>/dev/null || true)"
fi

FILES_WITH_LINES=""
SOURCE_TARGETS=()
while IFS= read -r f; do
  [[ -z "$f" ]] && continue
  if [[ -f "$f" ]]; then
    lines=$(wc -l < "$f" | tr -d ' ')
    FILES_WITH_LINES+="- \`$f\` (${lines} L)"$'
'
    SOURCE_TARGETS+=("$f")
  else
    FILES_WITH_LINES+="- \`$f\` (eliminado)"$'
'
  fi
done <<< "$CHANGED_FILES"

[[ -z "$FILES_WITH_LINES" ]] && FILES_WITH_LINES="- (sin archivos modificados)"

SYMBOLS_SUMMARY="(ningún símbolo modificado)"
if [[ ${#SOURCE_TARGETS[@]} -gt 0 && -f "scripts/outline.py" ]]; then
  RAW_OUTLINE="$(python3 scripts/outline.py "${SOURCE_TARGETS[@]}" 2>/dev/null | head -n 35)"
  [[ -n "$RAW_OUTLINE" ]] && SYMBOLS_SUMMARY="$RAW_OUTLINE"
fi

DIFF_STAT="$(git diff --shortstat HEAD 2>/dev/null || git diff --shortstat 2>/dev/null || echo 'sin diff')"

cat > "$OUT_FILE" <<EOF
## HANDOVER: ${SPEC_FILE:-Hito Actual}
- **Status**: ${STATUS}
- **Git**: \`${BRANCH}\` @ \`${COMMIT_SHA}\` (${TIMESTAMP}) | ${DIFF_STAT}
- **Verification**: \`${VERIFY_SUMMARY}\`
- **Review Gate**: \`${REVIEW_SUMMARY}\`

### Archivos Modificados y Cuota de Líneas
${FILES_WITH_LINES}
### Mapa de Contratos / Símbolos Activos
\`\`\`text
${SYMBOLS_SUMMARY}
\`\`\`
EOF

cat "$OUT_FILE"

# Registrar telemetría determinista en blueprint-out/metrics.jsonl (0 tokens, sin sobrescribir handover.md)
python3 - "${SPEC_FILE:-}" "${BRANCH:-master}" "${VERIFY_SUMMARY:-}" "${REVIEW_SUMMARY:-}" "$OUT_FILE" << 'PYEOF'
import json, sys
from datetime import datetime, timezone
from pathlib import Path

spec, branch, verify, review, out_file = sys.argv[1:6]
words = len(Path(out_file).read_text(encoding="utf-8").split()) if Path(out_file).exists() else 0
findings = 0 if review.startswith("APPROVE") else 1
entry = {
    "timestamp": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "spec": spec,
    "branch": branch,
    "verify_status": verify,
    "review_status": review,
    "handover_words": words,
    "rewinds": 0,
    "review_findings": findings,
}
with Path("blueprint-out/metrics.jsonl").open("a", encoding="utf-8") as f:
    f.write(json.dumps(entry) + "\n")
PYEOF
