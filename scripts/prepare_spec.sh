#!/usr/bin/env bash
set -uo pipefail

SPEC_FILE="${1:-}"
if [ -z "$SPEC_FILE" ] || [ ! -f "$SPEC_FILE" ]; then
  echo "FAIL | Uso: ./scripts/prepare_spec.sh specs/sdd/<archivo>.md"
  exit 1
fi

if ! grep -qi "PRE-MORTEM" "$SPEC_FILE"; then
  echo "FAIL | La spec $SPEC_FILE no incluye sección Pre-Mortem obligatoria"
  exit 1
fi

LEARN_LINES="$(wc -l < specs/LEARNINGS.md 2>/dev/null || echo 0)"
if [ "$LEARN_LINES" -gt 60 ]; then
  echo "WARN | specs/LEARNINGS.md supera el techo de 60 líneas ($LEARN_LINES L). Podar antes de continuar."
fi

git add "$SPEC_FILE"
if ! git diff --cached --quiet; then
  git commit -m "docs(sdd): freeze $(basename "$SPEC_FILE" .md)"
fi
echo "PASS | Spec congelada: $SPEC_FILE ($(wc -l < "$SPEC_FILE") L)"
