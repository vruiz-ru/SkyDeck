# SPEC: Lote 00 — Walking Skeleton Multi-Stack (SkyDeck)

Ejecutamos el **Lote 00: Walking Skeleton Multi-Stack** aplicando `AGENTS.md` y `specs/00-architecture.md`.

## 1. LECTURA OBLIGATORIA ANTES DE CODIFICAR
- `AGENTS.md`
- `specs/00-architecture.md`
- `specs/02-contracts.md`

## 2. PROPIEDAD EXCLUSIVA Y CUOTA DE LÍNEAS (WHITELIST)
Únicos archivos permitidos para crear o editar en este lote:
- `CMakeLists.txt` (< 90 L)
- `CMakePresets.json` (< 100 L)
- `docker-compose.yml` (< 90 L)
- `package.json` y `pnpm-workspace.yaml` (< 60 L c/u)
- `scripts/check_env.sh` (< 80 L)
- `scripts/verify.sh` (< 180 L — ampliar para aceptar `[all|c|cpp|services|web|mobile]`)
- `scripts/build_handover.py` (< 140 L — genera `blueprint-out/handover.md` y añade línea a `blueprint-out/metrics.jsonl`)
- `firmware/CMakeLists.txt`, `firmware/include/skydeck_proto.h`, `firmware/src/stub.c`, `firmware/tests/test_smoke.c` (< 80 L c/u)
- `physics-core/CMakeLists.txt`, `physics-core/include/sim_core_api.h`, `physics-core/src/stub.cpp`, `physics-core/tests/test_abi_smoke.cpp` (< 120 L c/u)
- `services/shared/src/capabilities.ts`, `services/shared/tests/capabilities.test.ts`, `services/shared/package.json`, `services/shared/tsconfig.json` (< 100 L c/u)
- `assets/LICENSES.md` (< 50 L)
- `assets/drones/micro-c0.json`, `assets/drones/cinewhoop-c1.json`, `assets/drones/fpv-5inch.json`, `assets/drones/industrial-c2.json` (< 45 L c/u)
- `specs/test-vectors/README.md`, `specs/test-vectors/sim_control_input_24b.bin`, `specs/test-vectors/osd_frame_40b.bin`
- `specs/adr/ADR-001-core-abi-and-rings.md` (< 60 L)
- `.agents/skills/{sdd-spec-runner,repo-context-map,verify-gate,neon-handover,embedded-c11-misra,physics-wasm-abi,threejs-perf-hud,skydeck-sec-b2b}/SKILL.md` (< 80 L c/u, descripción en 3.ª persona < 1024 chars + negative triggers)

## 3. REQUISITOS Y CONTRATOS EXACTOS
1. **Toolchain y CMake (`CMakePresets.json` + `scripts/check_env.sh`):**
   - Presets: `linux-native` (Ninja, C11/C++20, `-ffp-contract=off`), `wasm-emscripten` (Emscripten + SIMD), `fuzz-asan` (`-fsanitize=fuzzer,address,undefined`).
   - `scripts/check_env.sh` verifica versiones instaladas de `cmake`, `ninja`, `node`, `pnpm`, `docker` y reporta `OK` o avisos claros para opcionales (`emcc`, `flutter`) sin romper el entorno local si aún no están en PATH.
2. **ABI y Contratos (`sim_core_api.h` + `skydeck_proto.h`):**
   - Copiar exactamente los structs, enums, `SIM_CORE_ABI_VERSION`, `_Static_assert` (24 B y 88 B) y firmas de `specs/02-contracts.md`.
   - `stub.cpp` implementa `sim_get_abi_version()` devolviendo `SIM_CORE_ABI_VERSION` y `sim_inject_fault()` devolviendo `-8` si `SKYDECK_TARGET_SIM == 0`.
3. **Datos y Vectores:**
   - Crear los 4 archivos `assets/drones/*.json` con los valores exactos de `specs/02-contracts.md`.
   - Crear `specs/test-vectors/sim_control_input_24b.bin` (24 bytes exactos, little-endian) y `osd_frame_40b.bin` (40 bytes exactos).
4. **TypeScript `OrgCapabilities` (`services/shared/src/capabilities.ts`):**
   - Definir tipo `OrgCapabilities`, `Role` (`PILOT | OBSERVER | INSPECTOR | ADMIN`) y función pura `canPerform(role, capabilities, action): boolean` según la matriz de `specs/02-contracts.md`.
5. **Gate Unificado (`scripts/verify.sh`):**
   - Aceptar argumento de capa: `./scripts/verify.sh [all|c|cpp|services|web|mobile]`.
   - Imprimir 1 sola línea en `PASS` y `<= 20` líneas en `FAIL`.
6. **Skills y Telemetría:**
   - Crear las 8 skills en `.agents/skills/*/SKILL.md` con frontmatter limpio, descripción en 3.ª persona y *negative triggers*.
   - `scripts/build_handover.py` genera `blueprint-out/handover.md` (< 200 palabras) y añade una línea JSON a `blueprint-out/metrics.jsonl`.

## 4. PROHIBICIONES ESTRICTAS
- PROHIBIDO implementar lógica de negocio, físicas 6-DOF, criptografía real o UI React/Flutter en este lote (solo Walking Skeleton + stubs verificables).
- PROHIBIDO usar `-ffast-math` en cualquier target C/C++.
- PROHIBIDO modificar archivos fuera de la Sección 2.

## 5. TESTS TDD OBLIGATORIOS (RED -> GREEN)
Escribe primero los tests (RED) y luego el código mínimo (GREEN):
1. **C11 (`firmware/tests/test_smoke.c`):** Verifica que `specs/test-vectors/sim_control_input_24b.bin` tiene exactamente 24 bytes y que `SKYDECK_OK == 0` y `ERR_FAULT_INJECTION_DISABLED == -8`.
2. **C++20 (`physics-core/tests/test_abi_smoke.cpp`):** Verifica `sim_get_abi_version() == 1`, `sizeof(SimControlInput) == 24`, `sizeof(SimRenderState) == 88` y lectura exacta del vector `sim_control_input_24b.bin`.
3. **TypeScript (`services/shared/tests/capabilities.test.ts`):** Verifica 4 casos de la matriz `RBAC x OrgCapabilities` (Anillo 1 siempre permitido a `PILOT`; `instructorLive` denegado a `PILOT` y permitido a `ADMIN`; `auditHashChain` permitido a `INSPECTOR`; tamaño exacto de `osd_frame_40b.bin === 40`).

## 6. VERIFICACIÓN Y CIERRE
1. Ejecutar `./scripts/check_env.sh`.
2. Ejecutar `./scripts/verify.sh all` -> debe devolver `PASS`.
3. Ejecutar `./scripts/review_gate.sh specs/sdd/fase-00-skeleton.md` -> `VERDICT: APPROVE`.
4. Ejecutar `./scripts/handover.sh specs/sdd/fase-00-skeleton.md` -> entregar únicamente el contenido de `blueprint-out/handover.md`.
