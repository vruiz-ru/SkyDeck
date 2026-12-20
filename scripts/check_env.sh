#!/usr/bin/env bash
# scripts/check_env.sh — Verificación de toolchain SkyDeck
set -u

MISSING_REQ=0

check_req() {
  local name="$1"
  local cmd="$2"
  local ver_cmd="$3"
  if command -v "$cmd" >/dev/null 2>&1; then
    local ver
    ver=$(eval "$ver_cmd" 2>/dev/null | head -n 1)
    printf "[OK]   %-10s %s\n" "$name" "$ver"
  else
    printf "[FAIL] %-10s not found in PATH\n" "$name"
    MISSING_REQ=$((MISSING_REQ + 1))
  fi
}

check_opt() {
  local name="$1"
  local cmd="$2"
  local ver_cmd="$3"
  if command -v "$cmd" >/dev/null 2>&1; then
    local ver
    ver=$(eval "$ver_cmd" 2>/dev/null | head -n 1)
    printf "[OK]   %-10s %s (optional)\n" "$name" "$ver"
  else
    printf "[WARN] %-10s not in PATH (optional for current lot)\n" "$name"
  fi
}

echo "SkyDeck Toolchain Check"
check_req "cmake"  "cmake"  "cmake --version"
check_req "ninja"  "ninja"  "ninja --version"
check_req "node"   "node"   "node --version"
check_req "pnpm"   "pnpm"   "pnpm --version"
check_req "docker" "docker" "docker --version"
check_opt "emcc"   "emcc"   "emcc --version"
check_opt "flutter" "flutter" "flutter --version"

if [[ "$MISSING_REQ" -gt 0 ]]; then
  echo "ENV CHECK FAILED: $MISSING_REQ required tool(s) missing."
  exit 1
fi

echo "ENV CHECK OK"
exit 0
