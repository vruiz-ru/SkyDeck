# 00 — Arquitectura Congelada de SkyDeck (v5.0)

## 1. Filosofía y Arquitectura en 3 Anillos
«Simple, elegante e irresistible por fuera; modular, segura y extensible para B2B por dentro».
Todo el producto se despliega unido (`docker compose up --build`), gobernado por `OrgCapabilities`:

1. **Anillo 1 — Núcleo de Vuelo (siempre simple, 0 ruido):**
   - Flujo «15 segundos / 3 clics» sobre Hangar 3D: *Elige Dron -> Elige Ejercicio -> Despegar*.
   - Solo 2 pestañas por defecto: `Volar` y `Mis Vuelos`.
   - HUD contextual automático (DJI Fly para `micro-c0`/`industrial-c2` vs. OSD FPV minimalista para `fpv-5inch`/`cinewhoop-c1`). Opciones avanzadas ocultas tras engranaje (`Esc`).
   - Operable al 100% en Bloque A sin backend mediante clave HMAC efímera local para ejercitar el firmware C11 real en WASM.
2. **Anillo 2 — Suite SkyDeck B2B & Guía 42 (activable por organización y activa en demo B2B/42):**
   - Añade `Flota y Misiones` (MapLibre 2D, waypoints, RTL de flota) y `Evaluación y Auditoría` (Modo Instructor en Vivo, informes PDF/CSV firmados, cadena de hashes Ed25519, RBAC, 2FA sesión elevada 15 min, WAF ModSecurity + Vault, Prometheus + Grafana).
3. **Anillo 3 — 6 Puntos de Extensión B2B congelados desde Lote 00:**
   - `assets/drones/*.json` (catálogo físico/visual data-driven).
   - `assets/maps/<id>/manifest.json` (escenarios, gates, geofence, focos térmicos).
   - `bridge/` + `InputAdapter` (adaptadores MAVLink 2, DUML USB, Gamepad, OTG).
   - `EvaluationRule` + `ReportTemplate` (rúbricas y plantillas PDF por org).
   - `AuthProvider` / `KeySigner` (Email+2FA/Vault hoy; OIDC/HSM mañana).
   - `OrgCapabilities` (feature flags tipados en API y UI).

## 2. Topología de Capas y Monorepo
- `firmware/` [C11]: MISRA/CERT, `no-malloc`, CBOR, Monocypher, FSM, `hal_nv_storage`.
- `physics-core/` [C++20]: 6-DOF 240 Hz, contacto continuo, `PCG32`, `sim_core_api.h` -> WASM SIMD + Nativo.
- `bridge/` [C++20]: CBOR <-> MAVLink 2, MQTT/WS, ring-buffer offline, DUML USB (`127.0.0.1`).
- `services/` [TS/Fastify + Prisma/PG + Redis]: `core-api`, `security-audit`, `realtime-gateway`.
- `apps/web/` [React + Vite + Tailwind + Three.js + MapLibre + CesiumJS].
- `apps/mobile/` [Flutter]: Cockpit DJI Fly (WebRTC H.264 + OSD 40B + Android OTG).
- `apps/desktop/` [Reservado]: Godot 4 + GDExtension (C++20) vía `sim_core_api.h`.
- `assets/`: compartido Web/Desktop (`LICENSES.md`: solo CC0/Apache-2.0, `< 15 MB`/mapa).

## 3. Invariantes Técnicos No Negociables
- **Coordenadas y Unidades:** Right-Handed Y-Up (`+X` derecha, `+Y` arriba, `-Z` adelante) en SI (m, s, rad, N, kg, ms epoch).
- **Determinismo Numérico:** Paso fijo `dt = 1/240 s`, IEEE-754 estricto (`-ffp-contract=off`, prohibido `-ffast-math`), `PCG32`, ABI C con `_Static_assert` idénticos en `wasm32` y `64-bit`.
- **Rendimiento Web (60–120 FPS):** WASM en hilo principal sobre buffer lineal preasignado (`0` allocations/frame). Workers para Draco/KTX2, BVH y red. `SceneLifecycle.dispose()` + `webglcontextlost`. Downscaling WebRTC si `frame_time > 14 ms`.
- **Seguridad Operativa:** `SKYDECK_TARGET_SIM=0` desactiva físicamente `sim_inject_fault`. `hal_nv_storage` + `boot_epoch` persisten `last_accepted_counter`. `bridge/` escucha solo en `127.0.0.1` validando `Origin` + token efímero.
- **Toolchain Fijado (`scripts/check_env.sh`):** CMake `>= 3.28`, Ninja, C11/C++20, Emscripten `3.1.x`, Node `22 LTS`, pnpm `9`, PostgreSQL `16`, Redis `7`, Flutter `stable`, Docker Compose `v2`.

## 4. Motor de Auto-Mejora de ElMetodo
- **8 Skills en `.agents/skills/`:** `sdd-spec-runner`, `repo-context-map`, `verify-gate`, `neon-handover`, `embedded-c11-misra`, `physics-wasm-abi`, `threejs-perf-hud`, `skydeck-sec-b2b`.
- **Spike-Before-Spec (`specs/spikes/`):** Obligatorio antes de Emscripten SIMD, WebRTC/Coturn, DUML USB y ESP32.
- **Telemetría (`blueprint-out/metrics.jsonl`):** Si `rewinds > 2` o `review_findings > 3`, corregir causa raíz antes del siguiente lote.
