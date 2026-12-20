# AGENTS.md — Constitución Operativa de SkyDeck

## 1. Identidad y Arquitectura
- **Propósito:** SkyDeck — Simulador realista de drones (6-DOF a 240 Hz) y plataforma modular B2B de entrenamiento operacional, carreras FPV y control seguro de flotas.
- **Stack:** C11 (`firmware/`), C++20 (`physics-core/` -> WASM SIMD + Nativo, `bridge/`), TypeScript/Fastify + Prisma/PostgreSQL + Redis (`services/`), React + Vite + Three.js + MapLibre + CesiumJS (`apps/web/`), Flutter (`apps/mobile/`). Build: CMake >= 3.28 + Ninja + Emscripten 3.1.x + pnpm 9 + Docker Compose v2.
- **Documentación Viva (Fuente Única de Verdad):**
  - `specs/00-architecture.md` — Topología de 3 Anillos, capas, coordenadas SI Y-Up y guardrails.
  - `specs/01-roadmap.md` — Bloques A -> B -> C (Lotes 00–08) y Checkpoints.
  - `specs/02-contracts.md` — ABI `sim_core_api.h`, CBOR, 4 arquetipos, `manifest.json`, `RBAC x OrgCapabilities`, `.sdbox` y `specs/test-vectors/`.
  - `specs/sdd/` — Contratos SDD activos por lote.
  - `specs/adr/` y `specs/spikes/` — Decisiones irreversibles y spikes previos a spec.

## 2. Regla de Caja Negra (Economía de Tokens)
- **Verificación única:** Ejecuta siempre `./scripts/verify.sh [all|c|cpp|services|web|mobile]`. Devuelve 1 línea en `PASS` y `<= 20` líneas en `FAIL`.
- **Mapa de código:** Usa `python3 scripts/outline.py <ruta>` antes de abrir archivos de `> 250` líneas; lee solo el rango necesario.
- **Prohibición de lectura interna:** NO leas el código fuente de `scripts/*` salvo que la spec activa pida modificarlos.
- **Presupuesto:** `< 20.000` tokens de personalización, `< 10` MCPs y `< 80` tools activas.

## 3. Protocolo Obligatorio (SDD -> TDD -> Review -> Handover)
1. **Lectura previa:** Lee todos los archivos de `LECTURA OBLIGATORIA` de la spec activa antes de editar.
2. **Scope estricto:** Crea o edita ÚNICAMENTE los archivos de `PROPIEDAD EXCLUSIVA` respetando su tope de líneas (`wc -l`).
3. **TDD (`RED -> GREEN -> REFACTOR`):** Escribe primero el test que falla (`RED`), implementa el mínimo para pasar (`GREEN`) y valida los vectores de `specs/test-vectors/` si aplica.
4. **Gate y Rewind:** Ejecuta `./scripts/verify.sh`. Si un enfoque falla 2 veces seguidas, detente para hacer `/rewind` en lugar de parchear encima.
5. **Revisión aislada:** Ejecuta `./scripts/review_gate.sh <ruta-spec.md>` en contexto limpio.
6. **Relevo y Telemetría:** Ejecuta `./scripts/handover.sh <ruta-spec.md>` (genera `blueprint-out/handover.md < 200` palabras y registra `blueprint-out/metrics.jsonl`).

## 4. Guardrails Inviolables
- **Determinismo:** C11 `no-malloc` en `firmware/`; C++20 IEEE-754 estricto (`-ffp-contract=off`, prohibido `-ffast-math`), PRNG `PCG32`, coordenadas Right-Handed Y-Up en SI.
- **Seguridad:** Inyección de fallos bloqueada físicamente si `SKYDECK_TARGET_SIM=0`. `bridge/` escucha solo en `127.0.0.1` con validación `Origin` + token efímero.
- **Higiene:** Nunca rompas firmas de `specs/02-contracts.md` sin actualizar la spec y los vectores binarios en el mismo lote. Nunca dejes código muerto tras sustituir un módulo (poda en `N+1`). Nunca pegues logs crudos en el reporte final.
