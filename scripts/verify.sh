#!/usr/bin/env bash
# scripts/verify.sh — Puerta de verificación universal (Caja Negra)
# Uso: ./scripts/verify.sh [filtro_o_ruta_test_opcional]
# Soporta autodetección para Node/TS, Python, C/C++, Rust, Go, Makefile o overrides en .verify.env

set -u

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR" || exit 1

mkdir -p .tmp
LOG_FILE=".tmp/verify.log"
STATUS_FILE=".tmp/verify.status"
: > "$LOG_FILE"

TARGET="${1:-}"
TAIL_LINES="${VERIFY_TAIL_LINES:-20}"

# Cargar overrides opcionales por proyecto (.verify.env)
# Variables soportadas: VERIFY_BUILD_CMD, VERIFY_LINT_CMD, VERIFY_TYPES_CMD, VERIFY_TEST_CMD
if [[ -f ".verify.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source ".verify.env"
  set +a
fi

BUILD_CMD="${VERIFY_BUILD_CMD:-}"
LINT_CMD="${VERIFY_LINT_CMD:-}"
TYPES_CMD="${VERIFY_TYPES_CMD:-}"
TEST_CMD="${VERIFY_TEST_CMD:-}"

detect_stack_commands() {
  # 1. Node / TypeScript / Web
  if [[ -f "package.json" ]]; then
    local pm="npm"
    [[ -f "pnpm-lock.yaml" ]] && pm="pnpm"
    [[ -f "yarn.lock" ]] && pm="yarn"
    [[ -f "bun.lockb" || -f "bun.lock" ]] && pm="bun"

    if [[ -z "$TYPES_CMD" && -f "tsconfig.json" ]]; then
      TYPES_CMD="npx tsc --noEmit"
    fi
    if [[ -z "$LINT_CMD" ]] && grep -q '"lint"' package.json; then
      LINT_CMD="$pm run lint"
    fi
    if [[ -z "$TEST_CMD" ]] && grep -q '"test"' package.json; then
      if [[ -n "$TARGET" ]]; then
        TEST_CMD="$pm test -- $TARGET"
      else
        TEST_CMD="$pm test -- --run" 2>/dev/null || TEST_CMD="$pm test"
        # Ajuste seguro para vitest vs jest/node
        if grep -q '"vitest"' package.json; then
          TEST_CMD="npx vitest run ${TARGET}"
        else
          TEST_CMD="$pm test ${TARGET}"
        fi
      fi
    fi
    if [[ -z "$BUILD_CMD" ]] && grep -q '"build"' package.json; then
      BUILD_CMD="$pm run build"
    fi
    return
  fi

  # 2. Python (uv / poetry / pytest)
  if [[ -f "pyproject.toml" || -f "pytest.ini" || -d "tests" ]]; then
    local runner=""
    command -v uv >/dev/null 2>&1 && [[ -f "uv.lock" ]] && runner="uv run "

    if [[ -z "$LINT_CMD" ]] && command -v ruff >/dev/null 2>&1; then
      LINT_CMD="${runner}ruff check ."
    fi
    if [[ -z "$TYPES_CMD" ]]; then
      if command -v mypy >/dev/null 2>&1; then
        TYPES_CMD="${runner}mypy ."
      elif command -v pyright >/dev/null 2>&1; then
        TYPES_CMD="${runner}pyright"
      fi
    fi
    if [[ -z "$TEST_CMD" ]]; then
      TEST_CMD="${runner}pytest -q ${TARGET}"
    fi
    return
  fi

  # 3. C / C++ (CMake)
  if [[ -f "CMakeLists.txt" ]]; then
    [[ -z "$BUILD_CMD" ]] && BUILD_CMD="cmake --build build --parallel"
    [[ -z "$TEST_CMD" ]] && TEST_CMD="ctest --test-dir build --output-on-failure ${TARGET}"
    if [[ -z "$LINT_CMD" ]] && command -v cppcheck >/dev/null 2>&1; then
      LINT_CMD="cppcheck --enable=warning,performance,portability --error-exitcode=1 src/"
    fi
    return
  fi

  # 4. Rust (Cargo)
  if [[ -f "Cargo.toml" ]]; then
    [[ -z "$BUILD_CMD" ]] && BUILD_CMD="cargo check --all-targets"
    [[ -z "$LINT_CMD" ]] && BUILD_CMD="cargo clippy --all-targets -- -D warnings"
    [[ -z "$TEST_CMD" ]] && TEST_CMD="cargo test ${TARGET}"
    return
  fi

  # 5. Go
  if [[ -f "go.mod" ]]; then
    [[ -z "$BUILD_CMD" ]] && BUILD_CMD="go build ./..."
    [[ -z "$LINT_CMD" ]] && LINT_CMD="go vet ./..."
    [[ -z "$TEST_CMD" ]] && TEST_CMD="go test ./... ${TARGET}"
    return
  fi

  # 6. Fallback Makefile genérico (Unity/Godot/Mobile/Custom)
  if [[ -f "Makefile" ]]; then
    grep -q '^build:' Makefile && [[ -z "$BUILD_CMD" ]] && BUILD_CMD="make build"
    grep -q '^lint:' Makefile && [[ -z "$LINT_CMD" ]] && LINT_CMD="make lint"
    grep -q '^typecheck:' Makefile && [[ -z "$TYPES_CMD" ]] && TYPES_CMD="make typecheck"
    grep -q '^test:' Makefile && [[ -z "$TEST_CMD" ]] && TEST_CMD="make test"
  fi
}

detect_stack_commands

START_TS=$(date +%s)
S_LINT="skip"
S_TYPES="skip"
S_TEST="skip"
S_BUILD="skip"

run_stage() {
  local stage="$1"
  local cmd="$2"
  if [[ -z "$cmd" ]]; then
    return 0
  fi

  echo "=== STAGE: $stage | CMD: $cmd ===" >> "$LOG_FILE"
  if bash -c "$cmd" >> "$LOG_FILE" 2>&1; then
    case "$stage" in
      lint) S_LINT="ok" ;;
      types) S_TYPES="ok" ;;
      test) S_TEST="ok" ;;
      build) S_BUILD="ok" ;;
    esac
    return 0
  else
    local rc=$?
    local end_ts
    end_ts=$(date +%s)
    local elapsed=$((end_ts - START_TS))
    echo "FAIL | stage:$stage | rc:$rc | duration:${elapsed}s" > "$STATUS_FILE"
    echo "FAIL | stage:$stage (exit $rc) | log: $LOG_FILE"
    echo "--- Últimas $TAIL_LINES líneas del error ---"
    # Limpiar códigos de color ANSI y mostrar solo la cola relevante
    sed -E 's/\x1B\[[0-9;]*[mK]//g' "$LOG_FILE" | tail -n "$TAIL_LINES"
    exit "$rc"
  fi
}

# Orden óptimo: fallos rápidos primero (lint -> types -> test -> build)
run_stage "lint" "$LINT_CMD"
run_stage "types" "$TYPES_CMD"
run_stage "test" "$TEST_CMD"
run_stage "build" "$BUILD_CMD"

END_TS=$(date +%s)
ELAPSED=$((END_TS - START_TS))

SUMMARY="PASS | lint:$S_LINT | types:$S_TYPES | test:$S_TEST | build:$S_BUILD | duration:${ELAPSED}s"
echo "$SUMMARY" > "$STATUS_FILE"
echo "$SUMMARY"
exit 0
