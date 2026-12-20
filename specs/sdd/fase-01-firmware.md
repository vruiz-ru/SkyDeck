# SPEC: Lote 01 — Firmware Seguro C11 (SkyDeck)

Ejecutamos el **Lote 01: Firmware Seguro C11** aplicando `AGENTS.md`, `specs/00-architecture.md`, `specs/02-contracts.md` y la skill `.agents/skills/embedded-c11-misra/SKILL.md`.

## 1. LECTURA OBLIGATORIA ANTES DE CODIFICAR
- `AGENTS.md`
- `specs/02-contracts.md`
- `firmware/include/skydeck_proto.h`
- `firmware/CMakeLists.txt`

## 2. PROPIEDAD EXCLUSIVA Y CUOTA DE LÍNEAS (WHITELIST)
Únicos archivos permitidos para crear o editar en este lote:
- `firmware/CMakeLists.txt` (< 90 L)
- `firmware/MISRA_DEVIATIONS.md` (< 60 L)
- `firmware/include/skydeck_proto.h` (< 120 L)
- `firmware/include/skydeck_crypto.h` (< 80 L)
- `firmware/include/skydeck_hal_nv.h` (< 60 L)
- `firmware/include/skydeck_fw.h` (< 110 L)
- `firmware/src/cbor_codec.c` (< 260 L, `no-malloc`)
- `firmware/src/crypto_hmac.c` (< 220 L, SHA-256 + HMAC-SHA256 tiempo constante, `no-malloc`)
- `firmware/src/hal_nv_posix.c` (< 120 L, persistencia atómica de `last_accepted_counter` + `boot_epoch`)
- `firmware/src/state_machine.c` (< 260 L, FSM 6x7, pre-arm, failsafe, geofence 3D, `SKYDECK_TARGET_SIM`)
- `firmware/tests/test_firmware.c` (< 280 L, suite completa N1)
- `firmware/tests/fuzz_cbor.c` (< 60 L, target `LLVMFuzzerTestOneInput` para `fuzz-asan`)
- `specs/test-vectors/cbor_arm_valid.bin` (vector binario canónico generado y verificado)

## 3. REQUISITOS Y CONTRATOS EXACTOS
1. **Reglas C11 Embebidas (`no-malloc`):**
   - Cero llamadas a `malloc`, `calloc`, `realloc` o `free` en `firmware/src/*`.
   - Compilar con `-Wall -Wextra -Werror` sin warnings.
2. **CBOR Determinista (`firmware/src/cbor_codec.c`):**
   - Decodificar `SignedCommand` (claves enteras `1..7`: `vehicle_id[16]`, `counter`, `issued_at`, `cmd`, `params`, `sig_type`, `signature`) devolviendo `ERR_MALFORMED_CBOR (-1)` ante cualquier trama truncada, tipo incorrecto o overflow de buffer.
   - Codificar `TelemetryPacket` (claves `1..10` con `auth_tag` HMAC-SHA256 de 32 bytes).
3. **Criptografía y Anti-Replay (`crypto_hmac.c` + `hal_nv_posix.c`):**
   - Verificación HMAC-SHA256 en tiempo constante (1-bit flip -> `ERR_INVALID_SIGNATURE (-3)`).
   - Verificación de `vehicle_id` (`ERR_VEHICLE_MISMATCH (-2)`).
   - Contador estricto `counter > last_accepted_counter` (rechazar `<=` y manejar `UINT64_MAX` sin overflow -> `ERR_REPLAY_COUNTER (-4)`), persistido en `hal_nv_storage` para sobrevivir a reinicios.
   - Ventana temporal `|now_ms + clock_offset_ms - issued_at| <= 5000` (`ERR_EXPIRED_COMMAND (-5)`).
4. **FSM 6x7, Seguridad de Vuelo y Puerta `SKYDECK_TARGET_SIM` (`state_machine.c`):**
   - Estados: `DISARMED(0)`, `ARMED(1)`, `ACTIVE(2)`, `RTL(3)`, `LANDED(4)`, `CRASHED(5)`.
   - Comandos: `1=ARM`, `2=DISARM`, `3=SET_MODE`, `4=GOTO`, `5=RTL`, `6=LAND`, `7=EMERGENCY_STOP`.
   - `ARM` exige pre-arm check (throttle seguro y batería > crítica -> si falla, `ERR_PREARM_CHECK_FAILED (-6)`).
   - Transiciones inválidas devuelven `ERR_INVALID_TRANSITION (-7)`.
   - Failsafe automático a `RTL` si `now_ms - last_heartbeat_ms > failsafe_ms` estando en vuelo.
   - Geofence 3D (radio horizontal y altitud máxima): `0=OK`, `1=WARN (>=90%)`, `2=BREACH` (dispara `RTL`).
   - `skydeck_fw_inject_fault()`: si `SKYDECK_TARGET_SIM == 0`, devuelve siempre `ERR_FAULT_INJECTION_DISABLED (-8)` sin alterar estado.

## 4. PROHIBICIONES ESTRICTAS
- PROHIBIDO modificar archivos fuera de la Sección 2 (no tocar `physics-core/`, `services/` ni `scripts/`).
- PROHIBIDO usar asignación dinámica (`malloc`/`free`) en `firmware/src/*`.
- PROHIBIDO dejar `firmware/src/stub.c` sin uso si deja de ser necesario (mantener `test_smoke.c` en verde o sustituirlo limpiamente en `firmware/CMakeLists.txt`).

## 5. TESTS TDD OBLIGATORIOS (RED -> GREEN)
Escribe primero los tests en `firmware/tests/test_firmware.c` (RED) y luego implementa (GREEN):
1. **CBOR y Vectores:** Decodificar `specs/test-vectors/cbor_arm_valid.bin` -> `SKYDECK_OK`; tramas truncadas/corruptas -> `ERR_MALFORMED_CBOR (-1)`.
2. **Seguridad y Anti-Replay:** 1-bit flip en firma -> `ERR_INVALID_SIGNATURE (-3)`; `vehicle_id` distinto -> `-2`; `counter <= last` y `UINT64_MAX` -> `-4`; persistencia tras reinicio con `hal_nv_storage` rechaza el mismo contador; comando expirado (> 5000 ms) -> `-5`.
3. **FSM y Vuelo:** Pre-arm check con throttle alto -> `-6`; transiciones válidas e inválidas (`DISARMED -> GOTO` -> `-7`); failsafe por timeout de heartbeat -> `RTL`; geofence `WARN` y `BREACH -> RTL`.
4. **Compilación `SKYDECK_TARGET_SIM=0`:** Verificar que la inyección de fallos devuelve `ERR_FAULT_INJECTION_DISABLED (-8)`.

## 6. VERIFICACIÓN Y CIERRE
1. Ejecutar `./scripts/verify.sh c` y luego `./scripts/verify.sh all` -> debe devolver `PASS`.
2. Ejecutar `./scripts/review_gate.sh specs/sdd/fase-01-firmware.md` -> `VERDICT: APPROVE`.
3. Ejecutar `./scripts/handover.sh specs/sdd/fase-01-firmware.md` -> entregar únicamente el contenido de `blueprint-out/handover.md`.
