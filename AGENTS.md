# AGENTS.md — Constitución Operativa de SkyDeck (ElMetodo v3.1 Antifrágil)

## 1. Identidad y Arquitectura
- **Propósito:** SkyDeck — Simulador realista de drones (6-DOF a 240 Hz) y plataforma modular B2B de entrenamiento operacional, carreras FPV y control seguro de flotas.
- **Stack:** C11 (`firmware/`), C++20 (`physics-core/` -> WASM SIMD + Nativo, `bridge/`), TypeScript/Fastify + Prisma/PostgreSQL + Redis (`services/`), React + Vite + Three.js + MapLibre + CesiumJS (`apps/web/`), Flutter (`apps/mobile/`).
- **Fuente Única de Verdad:** `specs/00-architecture.md`, `specs/01-roadmap.md`, `specs/02-contracts.md`, `specs/TEMPLATE.md`, `specs/sdd/`, `specs/adr/`, `specs/spikes/`.

## 2. Regla de Caja Negra y Salida Clara
- **Verificación única:** Ejecuta siempre `./scripts/verify.sh [all|c|cpp|services|web|mobile]`. Devuelve 1 línea en `PASS` y `<= 20` líneas en `FAIL`.
- **Mapa de código:** Usa `python3 scripts/outline.py <ruta>` antes de abrir archivos de `> 250` líneas.
- **Prohibición de lectura interna:** NO leas `scripts/*` salvo que la spec activa pida modificarlos.
- **Salidas legibles:** Todo script de terminal debe distinguir visualmente su salida real del eco del comando y nunca usar `set -e` en bloques interactivos.
- **Presupuesto:** `< 20.000` tokens de personalización, `< 10` MCPs y `< 80` tools activas.

## 3. Protocolo Obligatorio (Pre-Mortem -> SDD -> TDD -> Autocorrecion -> Handover)
1. **Pre-Mortem obligatorio:** Antes de editar, revisa los riesgos previstos en la spec activa (CORS, red, VRAM, ABI, dependencias) e implementa sus salvaguardas de entrada.
2. **Scope estricto:** Crea o edita ÚNICAMENTE los archivos de `PROPIEDAD EXCLUSIVA` respetando su tope de líneas (`wc -l`).
3. **TDD (`RED -> GREEN -> REFACTOR`):** Escribe primero el test que falla (`RED`), implementa el mínimo para pasar (`GREEN`) y valida los vectores de `specs/test-vectors/`.
4. **Tarea Autocorrectiva Obsesiva:** Ante CUALQUIER error, warning o fricción, prohibido parchear y seguir: identifica la causa raíz, añade un test de regresión o chequeo en `verify.sh` y documenta la lección en el cierre. Si un enfoque falla 2 veces seguidas, detente para `/rewind`.
5. **Revisión aislada:** Ejecuta `./scripts/review_gate.sh <ruta-spec.md>` en contexto limpio.
6. **Relevo y Telemetría:** Ejecuta `./scripts/handover.sh <ruta-spec.md>` (`blueprint-out/handover.md` + `blueprint-out/metrics.jsonl`).

## 4. Guardrails Inviolables
- **Determinismo:** C11 `no-malloc` en `firmware/`; C++20 IEEE-754 estricto (`-ffp-contract=off`, prohibido `-ffast-math`), PRNG `PCG32`, coordenadas Right-Handed Y-Up en SI.
- **Seguridad:** Inyección de fallos bloqueada físicamente si `SKYDECK_TARGET_SIM=0`. `bridge/` escucha solo en `127.0.0.1` con validación `Origin` + token efímero.
- **Higiene:** Nunca rompas contratos de `specs/02-contracts.md` sin actualizar spec y vectores. Nunca dejes código muerto (poda en `N+1`). Nunca pegues logs crudos en el reporte final.
