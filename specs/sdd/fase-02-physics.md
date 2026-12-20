# SPEC: Lote 02 — Motor Físico 6-DOF C++20 + Blackbox .sdbox (SkyDeck)

Ejecutamos el **Lote 02: Motor Físico 6-DOF C++20 (Nativo + listo para WASM)** aplicando `AGENTS.md`, `specs/00-architecture.md`, `specs/02-contracts.md` y `.agents/skills/physics-wasm-abi/SKILL.md`.

## 1. LECTURA OBLIGATORIA ANTES DE CODIFICAR
- `AGENTS.md`
- `specs/02-contracts.md`
- `physics-core/include/sim_core_api.h`
- `physics-core/CMakeLists.txt`
- `firmware/include/skydeck_fw.h`
- `assets/drones/micro-c0.json` y `assets/drones/fpv-5inch.json`

## 2. PROPIEDAD EXCLUSIVA Y CUOTA DE LÍNEAS (WHITELIST)
Únicos archivos permitidos para crear o editar en este lote:
- `physics-core/CMakeLists.txt` (< 90 L — enlaza `skydeck_firmware` y prepara exports `EMSCRIPTEN`)
- `physics-core/include/sim_sdbox.h` (< 90 L — contrato binario `.sdbox`: header 64 B + 4 tipos de registro)
- `physics-core/src/pcg32.hpp` (< 60 L — PRNG determinista `PCG32`)
- `physics-core/src/math_3d.hpp` (< 140 L — Vec3, Quat Right-Handed Y-Up SI, sin NaN/Inf)
- `physics-core/src/flight_controller.hpp` (< 180 L — PID/Rates Betaflight Acro/Angle + DJI Cine/Normal/Sport + ATTI + RTL)
- `physics-core/src/rigid_body.cpp` (< 260 L — 6-DOF 240 Hz, 4 motores con `motor_tau_s`, drag, ground effect, viento, battery sag, `sim_resolve_contact`)
- `physics-core/src/sim_core.cpp` (< 260 L — implementación completa de `sim_core_api.h` conectada a `skydeck_fw_t`)
- `physics-core/src/sdbox_codec.cpp` (< 180 L — escritor/lector binario `.sdbox` + `STATE_KEYFRAME` cada 1200 ticks)
- `physics-core/tests/test_physics.cpp` (< 280 L — suite N2 completa)
- `physics-core/tests/test_golden_flights.cpp` (< 180 L — suite N4: 4 vuelos deterministas con los 4 arquetipos)
- `specs/test-vectors/sdbox_header_64b.bin` (vector binario canónico de 64 bytes exactos)

## 3. REQUISITOS Y CONTRATOS EXACTOS
1. **Determinismo Numérico Estricto:**
   - Compilar con `-ffp-contract=off` (PROHIBIDO `-ffast-math`).
   - Coordenadas **Right-Handed Y-Up** en SI (`g = -9.80665 m/s^2` en eje Y).
   - Paso fijo `dt = 1/240 s` con sub-stepping seguro en `sim_step()` y protección anti-NaN/Inf.
   - PRNG determinista `PCG32` inicializado con `rng_seed` de `sim_create()`.
2. **Integración Real con Firmware C11 (`sim_core.cpp`):**
   - `SimContext` contiene `skydeck_fw_t` (sin `hal_nv` en disco por defecto o en memoria para determinismo).
   - `sim_apply_signed_cbor`, `sim_heartbeat`, `sim_inject_fault` y `sim_encode_telemetry_cbor` delegan directamente en `skydeck_fw_*`.
   - `sim_inject_fault(SIM_FAULT_GPS_LOSS)` fuerza `gps_fix = 0` y paso a `SIM_MODE_ATTI`.
   - En `DISARMED`, `LANDED` o `CRASHED`, los motores se cortan (`motor_rpm = 0`).
3. **Dinámica 6-DOF, Contacto Continuo y Batería (`rigid_body.cpp`):**
   - Mezcla de 4 motores con inercia rotacional de primer orden (`motor_tau_s`), resistencia cuadrática (`drag_quad`), fuerza de viento (`wind_area_m2` + turbulencia `PCG32`) y efecto suelo cerca de `y = 0`.
   - `sim_resolve_contact(normal, penetration_m, friction)`: corrige penetración, anula velocidad normal entrante y aplica fricción tangencial sin disparar `CRASHED` en aterrizajes suaves.
   - `sim_notify_collision(impact_g)`: si `impact_g` supera umbral crítico (> 8.0 G), pasa a `SIM_FSM_CRASHED`.
   - Modelo de batería con descarga monotónica y caída de voltaje bajo carga (`battery_r_int_ohm` -> *battery sag*).
4. **Blackbox Determinista `.sdbox` (`sdbox_codec.cpp`):**
   - Header de **64 bytes exactos** (`static_assert(sizeof(SdboxHeader) == 64)`): `magic("SDBX")`, `version(u16=1)`, `tick_hz(u16=240)`, `rng_seed(u64)`, `drone_spec_sha256(32B)`, `map_id_hash(8B)`, `flags(u32)`, `reserved(4B)`.
   - Registros: `0x01 INPUT_FRAME`, `0x02 SIGNED_CMD`, `0x03 FAULT_EVENT`, `0x04 STATE_KEYFRAME`.
   - Generar `specs/test-vectors/sdbox_header_64b.bin` (64 B).

## 4. PROHIBICIONES ESTRICTAS
- PROHIBIDO modificar `firmware/`, `services/`, `scripts/` o `physics-core/include/sim_core_api.h` (ABI congelado).
- PROHIBIDO usar `-ffast-math` o `std::rand()` / `std::random_device`.
- PROHIBIDO hardcodear parámetros de drones (`if (micro)`): todo debe salir de `SimDroneSpec`.
- Sustituir limpiamente `physics-core/src/stub.cpp` en `physics-core/CMakeLists.txt` (sin dejar código muerto en el target).

## 5. TESTS TDD OBLIGATORIOS (RED -> GREEN)
Escribe primero los tests (RED) y luego implementa (GREEN):
1. **N2 (`physics-core/tests/test_physics.cpp`):**
   - Caída libre 1.0 s desde `y = 20 m` en `DISARMED` -> error `< 0.1%` respecto a `0.5 * g * t^2`.
   - Contacto continuo (`sim_resolve_contact` contra suelo `y = 0`): el dron reposa estable sin traspasar el suelo ni pasar a `CRASHED`.
   - Hover estable en los 4 arquetipos (`micro-c0`, `cinewhoop-c1`, `fpv-5inch`, `industrial-c2`) tras `ARM` firmado CBOR.
   - `0 NaN/Inf` bajo entradas extremas y `dt` variables; *battery sag* monotónico bajo carga; convergencia `RTL` hacia Home con viento lateral `10 m/s`; `SIM_FAULT_GPS_LOSS` -> `gps_fix == 0` y `SIM_MODE_ATTI`.
2. **N4 (`physics-core/tests/test_golden_flights.cpp`):**
   - 4 Golden Flights deterministas (1 por arquetipo) grabados y reproducidos con `.sdbox`: ejecutar el mismo vuelo dos veces produce posición final idéntica (`< 1e-6 m`).
   - Verificar que `specs/test-vectors/sdbox_header_64b.bin` mide exactamente 64 bytes y decodifica limpio.

## 6. VERIFICACIÓN Y CIERRE
1. Ejecutar `./scripts/verify.sh cpp` y `./scripts/verify.sh all` -> debe devolver `PASS`.
2. Ejecutar `./scripts/review_gate.sh specs/sdd/fase-02-physics.md` -> `VERDICT: APPROVE`.
3. Ejecutar `./scripts/handover.sh specs/sdd/fase-02-physics.md` -> entregar únicamente el contenido de `blueprint-out/handover.md`.
