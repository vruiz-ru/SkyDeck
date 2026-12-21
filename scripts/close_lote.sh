#!/usr/bin/env bash
set -uo pipefail

SPEC_FILE="${1:-}"
COMMIT_MSG="${2:-}"
LAYER="${3:-all}"

if [ -z "$SPEC_FILE" ] || [ -z "$COMMIT_MSG" ]; then
  echo "FAIL | Uso: ./scripts/close_lote.sh <spec.md> \"<commit-msg>\" [layer=all]"
  exit 1
fi

./scripts/verify.sh "$LAYER" || exit 1
./scripts/review_gate.sh "$SPEC_FILE" || exit 1
./scripts/handover.sh "$SPEC_FILE" >/dev/null || exit 1

AVAIL_MB="$(awk '/MemAvailable:/ {print int($2/1024)}' /proc/meminfo 2>/dev/null || echo 4096)"
if [ "$AVAIL_MB" -lt 2048 ]; then
  echo "WARN | RAM libre baja: ${AVAIL_MB} MiB (< 2 GiB)"
fi

git add -A
if ! git diff --cached --quiet; then
  git commit -m "$COMMIT_MSG"
fi
echo "PASS | Lote cerrado: $(git rev-parse --short HEAD) | Handover: blueprint-out/handover.md | RAM libre: ${AVAIL_MB} MiB"
