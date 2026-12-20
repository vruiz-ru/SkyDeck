# SPEC: Lote 03-A — Web Scaffolding, Puente WASM 0-Alloc, InputManager y Audio (SkyDeck)

Ejecutamos el **Lote 03-A: Runtime Web Core** aplicando `AGENTS.md`, `specs/00-architecture.md`, `specs/02-contracts.md` y `.agents/skills/physics-wasm-abi/SKILL.md`.

## 1. LECTURA OBLIGATORIA ANTES DE CODIFICAR
- `AGENTS.md`
- `specs/02-contracts.md`
- `specs/spikes/00-emscripten.md`
- `physics-core/include/sim_core_api.h`
- `firmware/include/skydeck_proto.h`
- `assets/drones/micro-c0.json` y `assets/drones/fpv-5inch.json`
- `package.json`, `pnpm-workspace.yaml`

## 2. PROPIEDAD EXCLUSIVA Y CUOTA DE LÍNEAS (WHITELIST)
Únicos archivos permitidos para crear o editar en este lote:
- `scripts/verify.sh` (< 195 L — activar verificación de capa `web`: typecheck + tests + build)
- `apps/web/package.json`, `apps/web/tsconfig.json`, `apps/web/vite.config.ts`, `apps/web/index.html` (< 60 L c/u)
- `apps/web/src/main.tsx`, `apps/web/src/App.tsx` (< 80 L c/u — placeholder mínimo para build limpio)
- `apps/web/src/sim/droneCatalog.ts` (< 120 L — carga y validación de los 4 arquetipos `assets/drones/*.json` -> `SimDroneSpec`)
- `apps/web/src/sim/cborSigner.ts` (< 180 L — codificador CBOR determinista + firma HMAC-SHA256 local WebCrypto/pura para Anillo 1 sin backend)
- `apps/web/src/sim/wasmBridge.ts` (< 240 L — wrapper 0-allocations/frame sobre memoria lineal WASM de `sim_core_api.h` + fallback mock tipado para tests Node/Vitest)
- `apps/web/src/input/inputManager.ts` (< 240 L — Gamepad API DJI/RadioMaster + calibración Mode 2/Mode 1 + AETR/TAER + deadzone + teclado/ratón + hot-plug seguro -> `SIM_SW_RTL`)
- `apps/web/src/audio/rotorAudio.ts` (< 160 L — sintetizador Web Audio API de 4 motores desde `motor_rpm[4]` y perfil acústico del dron, desbloqueable en gesto humano)
- `apps/web/tests/cborSigner.test.ts` (< 120 L)
- `apps/web/tests/inputManager.test.ts` (< 140 L)
- `apps/web/tests/wasmBridge.test.ts` (< 120 L)

## 3. REQUISITOS Y CONTRATOS EXACTOS
1. **Scaffolding `apps/web/`:**
   - React 19 (o 18) + Vite + TypeScript estricto (`strict: true`), Three.js instalado como dependencia base para el Lote 03-B, y Vitest para tests.
   - Copiar/servir `skydeck_physics_wasm.{js,wasm}` desde `build/wasm-emscripten/physics-core/` a `apps/web/public/wasm/` mediante script `build:wasm-copy` en `apps/web/package.json`.
2. **Puente WASM 0-Allocations (`wasmBridge.ts`):**
   - Preasignar en inicialización los buffers en el heap lineal WASM para `SimControlInput` (24 B exactos) y `SimRenderState` (88 B exactos) y leer/escribir usando `DataView`/`Float32Array` sin crear objetos nuevos en `step()`.
   - Verificar `sim_get_abi_version() === 1` al cargar el módulo.
3. **Sesión Local Firmada (`cborSigner.ts`):**
   - Generar tramas CBOR deterministas idénticas al esquema `SignedCommand` (`{1..7}`) de `specs/02-contracts.md` firmadas con HMAC-SHA256 usando clave efímera de 32 bytes para que `ARM`, `DISARM`, `SET_MODE`, `RTL` y `EMERGENCY_STOP` pasen por el firmware C11 real en WASM.
   - Validar coincidencia byte-a-byte con `specs/test-vectors/cbor_arm_valid.bin` y tamaño exacto de `sim_control_input_24b.bin` (24 B).
4. **InputManager (`inputManager.ts`):**
   - Producir `SimControlInput` (24 B).
   - Presets de fábrica: `dji-fpv` y `radiomaster-aetr`, selector `Mode 2` (por defecto) / `Mode 1`, inversión por eje, deadzone `[0.02..0.10]`, calibración `min/center/max`.
   - Degradación automática no bloqueante a teclado (`W/S`, `A/D`, flechas, `Space` ARM, `M` modo, `H` RTL, `R` Reset).
   - **Hot-plug seguro:** si un gamepad activo se desconecta mientras está en vuelo (`ARMED`/`ACTIVE`), activar automáticamente el bit `SIM_SW_RTL` y emitir evento de desconexión.
5. **Audio Procedimental (`rotorAudio.ts`):**
   - Sintetizar 4 rotores a partir de `motor_rpm[4]` y `audio_base_hz` / `ducted_resonance` del arquetipo. Exponer `unlock()` (para enlazar al botón «Despegar»), `update(rpm, active)` y `dispose()`.

## 4. PROHIBICIONES ESTRICTAS
- PROHIBIDO modificar `firmware/`, `physics-core/` o `services/shared/`.
- PROHIBIDO construir todavía la escena 3D Three.js, el Hangar o el HUD visual (eso corresponde al Lote 03-B).
- PROHIBIDO modificar archivos fuera de la Sección 2.

## 5. TESTS TDD OBLIGATORIOS (RED -> GREEN)
1. **`cborSigner.test.ts`:** Verifica codificación `SignedCommand` CBOR + HMAC-SHA256 contra el vector canónico `specs/test-vectors/cbor_arm_valid.bin` y que un cambio de 1 bit cambia la firma.
2. **`inputManager.test.ts`:** Verifica mapeo `Mode 2` vs `Mode 1`, deadzone, inversión de eje, fallback teclado sin gamepad y que desconectar un gamepad en vuelo dispara `SIM_SW_RTL`.
3. **`wasmBridge.test.ts`:** Verifica serialización/deserialización de `SimControlInput` (24 B contra `specs/test-vectors/sim_control_input_24b.bin`) y lectura de `SimRenderState` (88 B) con offsets exactos.

## 6. VERIFICACIÓN Y CIERRE
1. Ejecutar `./scripts/verify.sh web` y `./scripts/verify.sh all` -> debe devolver `PASS` con `web:ok`.
2. Ejecutar `./scripts/review_gate.sh specs/sdd/fase-03a-web-runtime.md` -> `VERDICT: APPROVE`.
3. Ejecutar `./scripts/handover.sh specs/sdd/fase-03a-web-runtime.md` -> entregar únicamente el contenido de `blueprint-out/handover.md`.
