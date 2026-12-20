# 01 — Roadmap Completo de SkyDeck (Bloques A -> B -> C)

| Lote | Bloque | Nombre y Alcance Atómico | Spikes Previos | Niveles TDD |
|---|---|---|---|---|
| **Lote 00** | A | **Walking Skeleton Multi-Stack:** Monorepo, `CMakePresets.json`, `scripts/check_env.sh`, `sim_core_api.h` (`_Static_assert`), `specs/test-vectors/`, `OrgCapabilities`, `assets/drones/*.json`, `scripts/verify.sh [all\|c\|cpp\|services\|web\|mobile]`, Docker Compose base, 8 skills y `metrics.jsonl`. | `specs/spikes/00-emscripten.md` | N1–N6 (smoke) |
| **Lote 01** | A | **Firmware Seguro C11:** CBOR estático (`no-malloc`), Monocypher (HMAC-SHA256 + Ed25519), `hal_nv_storage` + `boot_epoch`, FSM 6x7, failsafe, geofence 3D, `SKYDECK_TARGET_SIM`, Unity + `cppcheck --addon=misra` + `libFuzzer`. | — | N1, N3 |
| **Lote 02** | A | **Motor Físico 6-DOF C++20 -> WASM/Nativo:** Dinámica 240 Hz, `sim_resolve_contact` + choques, 4 arquetipos, viento/clima, battery sag, fallos GPS/ATTI, `.sdbox` + 4 Golden Flights (paridad Nativo vs. WASM `< 1e-3 m`). | — | N2, N4 |
| **Lote 03** | A | **Simulador 3D Web + Hangar «3 Clics»:** Three.js, `SceneLifecycle.dispose()`, `synthetic-test-arena` (0 KB) + Mapa 1 `.glb`/HDRI/BVH 5 puntos, Gamepad API + calibración 20 s (Mode 2/1) + teclado, hot-plug -> RTL, HUD DJI/FPV, audio 4 motores, shader IR, sesión local firmada. | — | N6 (Web) |
| **Lote 04** | A | **4 Ejercicios, Carreras FPV, Debriefing 3D y App Móvil Flutter:** Drills, gates/fantasmas `.sdbox`, QR WebRTC H.264 adaptativo + OSD `DataChannel` 40 B + Android OTG 24 B + perfil Coturn. | `specs/spikes/04-webrtc.md` | N6 (Web+Mobile) |
| **CHECKPOINT A->B** | — | **Calibración Real:** Prueba con mando físico + móvil, ajuste de físicas/UX y promoción de aprendizajes antes del Bloque B. | — | QA Humano |
| **Lote 05** | B | **Bridge Nativo C++20:** CBOR <-> MAVLink 2, MQTT/WS, ring-buffer offline, flota SITL Docker, lector USB DUML (`127.0.0.1` + `Origin` + token), PX4 SITL. | `specs/spikes/05-duml.md` | N2, N3, N5 |
| **Lote 06** | B | **Backend Modular B2B + Seguridad:** `core-api`, `security-audit` (Vault + HashChain Ed25519), `realtime-gateway`, `RBAC x OrgCapabilities`, Nginx + ModSecurity WAF + `gen-dev-certs.sh`, 2FA 15 min. | — | N3, N5 |
| **Lote 07** | B | **SkyDeck GCS Web + Modo Instructor + Observabilidad:** MapLibre 2D, waypoints, RTL flota, inyección remota de fallos, consola Inspector, PDF/CSV firmados, Privacy/ToS, Prometheus + Grafana, auto-seeding Docker. | — | N5, N6 |
| **CHECKPOINT B->C** | — | **Ensayo Demo B2B E2E:** Validación completa de extremo a extremo. | — | QA Humano |
| **Lote 08** | C | **Expansión Sim-to-Real:** CesiumJS 3D Tiles/IGN, enjambre básico, compilación ESP-IDF (`SKYDECK_TARGET_SIM=0`) para ESP32 y preparación GDExtension `apps/desktop/`. | `specs/spikes/08-esp32.md` | N1, N5, N6 |
