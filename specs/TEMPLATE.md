# SPEC: [Fase / Lote ID] — [Título Corto]

## 1. LECTURA OBLIGATORIA ANTES DE CODIFICAR
- `AGENTS.md`
- `specs/02-contracts.md`
- [Rutas exactas a contratos/archivos existentes]

## 2. PREVISIÓN DE CONTRATIEMPOS (PRE-MORTEM OBLIGATORIO)
- **Riesgo 1:** [Qué puede fallar] -> **Mitigación preventiva:** [Cómo se evita desde el inicio].
- **Riesgo 2:** [Qué puede fallar] -> **Mitigación preventiva:** [Cómo se evita desde el inicio].

## 3. PROPIEDAD EXCLUSIVA Y CUOTA DE LÍNEAS (WHITELIST)
- `ruta/archivo.ext` (< NNN L)

## 4. REQUISITOS Y CONTRATOS EXACTOS
1. [Contratos, firmas, comportamiento visual/funcional y fallbacks]

## 5. PROHIBICIONES ESTRICTAS
- PROHIBIDO modificar archivos fuera de la Sección 3.

## 6. TESTS TDD OBLIGATORIOS (RED -> GREEN)
- Caso 1 (flujo nominal): ...
- Caso 2 (borde / regresión): ...

## 7. VERIFICACIÓN, AUTOCORRECCIÓN OBSESIVA Y CIERRE
1. Ejecutar `./scripts/verify.sh [capa]` y `./scripts/verify.sh all` -> `PASS`.
2. [Si toca UI] Inspeccionar con `/browser` en `1440x900` y `850x700` (0 errores Chrome, 0 solapes).
3. Ejecutar `./scripts/review_gate.sh specs/sdd/[este-archivo].md` -> `VERDICT: APPROVE`.
4. **Autocorrecion obligatoria:** Si apareció cualquier error o fricción durante el lote, añadir test de regresión que lo blinde y anotar la lección aprendida para ElMetodo.
5. Ejecutar `./scripts/handover.sh specs/sdd/[este-archivo].md` -> entregar únicamente `blueprint-out/handover.md`.
