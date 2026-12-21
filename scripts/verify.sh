#!/usr/bin/env bash
# scripts/verify.sh — Puerta de verificación universal SkyDeck (Caja Negra)
# Uso: ./scripts/verify.sh [all|c|cpp|services|web|mobile]
set -u

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR" || exit 1

mkdir -p .tmp
LOG_FILE=".tmp/verify.log"
STATUS_FILE=".tmp/verify.status"
: > "$LOG_FILE"

LAYER="${1:-all}"
TAIL_LINES="${VERIFY_TAIL_LINES:-18}"
START_TS=$(date +%s)

S_C="skip"
S_CPP="skip"
S_SERVICES="skip"
S_WEB="skip"
S_MOBILE="skip"

fail_stage() {
  local stage="$1"
  local rc="$2"
  local elapsed=$(( $(date +%s) - START_TS ))
  echo "FAIL | layer:$LAYER | stage:$stage | rc:$rc | duration:${elapsed}s" > "$STATUS_FILE"
  echo "FAIL | layer:$LAYER | stage:$stage (exit $rc) | log: $LOG_FILE"
  sed -E 's/\x1B\[[0-9;]*[mK]//g' "$LOG_FILE" | tail -n "$TAIL_LINES"
  exit "$rc"
}

run_cmd() {
  local stage="$1"
  local cmd="$2"
  echo "=== STAGE: $stage | CMD: $cmd ===" >> "$LOG_FILE"
  if ! bash -c "$cmd" >> "$LOG_FILE" 2>&1; then
    fail_stage "$stage" "$?"
  fi
}

verify_c() {
  if [[ ! -f "firmware/CMakeLists.txt" ]]; then return 0; fi
  run_cmd "c:configure" "cmake --preset linux-native"
  run_cmd "c:build" "cmake --build --preset linux-native --target skydeck_firmware test_firmware_smoke"
  run_cmd "c:test" "ctest --preset linux-native -R firmware_smoke"
  S_C="ok"
}

verify_cpp() {
  if [[ ! -f "physics-core/CMakeLists.txt" ]]; then return 0; fi
  run_cmd "cpp:configure" "cmake --preset linux-native"
  run_cmd "cpp:build" "cmake --build --preset linux-native --target skydeck_physics_core test_abi_smoke"
  run_cmd "cpp:test" "ctest --preset linux-native -R physics_abi_smoke"
  S_CPP="ok"
}

verify_services() {
  if [[ ! -d "services/shared/tests" ]]; then return 0; fi
  run_cmd "services:test" "node --test services/shared/tests/*.test.ts"
  S_SERVICES="ok"
}

verify_web() {
  if [[ ! -f "apps/web/package.json" ]]; then return 0; fi
  run_cmd "web:typecheck" "pnpm --filter @skydeck/web typecheck"
  run_cmd "web:test" "pnpm --filter @skydeck/web test"
  run_cmd "web:build" "pnpm --filter @skydeck/web build"
  S_WEB="ok"
}

verify_mobile() {
  if [[ ! -f "apps/mobile/pubspec.yaml" ]]; then return 0; fi
  if ! command -v flutter >/dev/null 2>&1; then return 0; fi
  run_cmd "mobile:test" "cd apps/mobile && flutter test"
  S_MOBILE="ok"
}

case "$LAYER" in
  all)
    verify_c
    verify_cpp
    verify_services
    verify_web
    verify_mobile
    ;;
  c)        verify_c ;;
  cpp)      verify_cpp ;;
  services) verify_services ;;
  web)      verify_web ;;
  mobile)   verify_mobile ;;
  *)
    echo "FAIL | invalid layer '$LAYER' (use: all|c|cpp|services|web|mobile)"
    exit 2
    ;;
esac

ELAPSED=$(( $(date +%s) - START_TS ))
SUMMARY="PASS | layer:$LAYER | c:$S_C | cpp:$S_CPP | services:$S_SERVICES | web:$S_WEB | mobile:$S_MOBILE | duration:${ELAPSED}s"
echo "$SUMMARY" > "$STATUS_FILE"
echo "$SUMMARY"
exit 0
