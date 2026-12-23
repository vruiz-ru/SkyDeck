# AGENTS.md — Constitución Operativa de SkyDeck (ElMetodo v3.3 Kaizen)

## 1. Identidad y Arquitectura
- **Propósito:** SkyDeck — Simulador realista de drones (6-DOF a 240 Hz) y plataforma modular B2B de entrenamiento operacional, carreras FPV y control seguro de flotas.
- **Stack:** C11 (`firmware/`), C++20 (`physics-core/` -> WASM SIMD + Nativo, `bridge/`), TS/Fastify + Prisma/PG + Redis (`services/`), React + Vite + Three.js + MapLibre + CesiumJS (`apps/web/`), Flutter (`apps/mobile/`).
- **Fuente Única de Verdad:** `specs/00-architecture.md`, `specs/01-roadmap.md`, `specs/02-contracts.md`, `specs/LEARNINGS.md`, `specs/sdd/`.

## 2. Economía de Contexto y Caja Negra (0 Tokens)
- **Verificación única:** Ejecuta `./scripts/verify.sh [all|c|cpp|services|web|mobile]` (1 línea `PASS` / `<= 20` líneas `FAIL`).
- **Mapa de código:** Usa `python3 scripts/outline.py <ruta>` antes de abrir archivos de `> 250` L.
- **Prohibición de lectura interna:** NO leas `scripts/*` salvo que la spec activa pida modificarlos.
- **Lectura mínima:** Lee como máximo 2–3 archivos exactos de la spec; prohibido explorar carpetas fuera de scope.
- **Comandos de ahorro:** Usa `!` para inspecciones locales (`!git status`), `/btw` para dudas laterales y `/clear` obligatorio al cerrar cada lote.
- **Equivalencia OpenCode:** En sesiones OpenCode usar `/new` (equivale a `/clear`) y `/undo` (equivale a `/rewind`).
- **Salidas legibles:** Color ANSI solo en TTY; texto plano puro en archivos y relevos. Nunca usar `set -e` en bloques interactivos.

## 3. Controles Anti-Quema y Protocolo Kaizen
- **Escalera `--effort`:** `low` (UI, copy, tests, refactors mecánicos) | `medium` (lógica estándar) | `high` (solo matemáticas 6-DOF, memoria WASM o seguridad crítica).
- **Cuotas de líneas blandas:** Respeta `PROPIEDAD EXCLUSIVA`, pero si tras formatear un archivo supera su cuota en `<= 20%`, NO iteres recortando líneas: detente y repórtalo.
- **Poda rápida:** Si un enfoque falla 2 veces seguidas o te atascas `> 60 s` en un archivo, detente para `/rewind`.
- **Revisión por defecto:** `review_gate.sh` usa `REVIEW_MODE=architect` (0 cuota CLI). Reservar `REVIEW_MODE=agy` (`--effort low`) solo para seguridad/cripto/firmware.
- **Autocorrección (Regla 1->2):** 1.ª aparición de error -> corregir causa raíz + test de regresión + anotar en `specs/LEARNINGS.md` (`<= 60` L). 2.ª aparición -> mecanizar en `verify.sh`/linter y podar de `LEARNINGS.md`.

## 4. Guardrails Inviolables
- **Determinismo:** C11 `no-malloc` en `firmware/`; C++20 IEEE-754 estricto (`-ffp-contract=off`, sin `-ffast-math`), PRNG `PCG32`, coordenadas Right-Handed Y-Up en SI.
- **Seguridad:** Inyección de fallos bloqueada físicamente si `SKYDECK_TARGET_SIM=0`. `bridge/` escucha solo en `127.0.0.1` con `Origin` + token efímero.
- **Higiene:** Nunca rompas contratos de `specs/02-contracts.md` sin actualizar vectores. Secuencial supervisado (1 lote a la vez; `/browser` siempre en pestaña única).
