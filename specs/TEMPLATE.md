# SPEC: [Fase / Lote ID] — [Título Corto]

## 1. LECTURA OBLIGATORIA ANTES DE CODIFICAR
- `docs/ARCHITECTURE.md`
- [Ruta exacta a interfaces/tipos/contratos existentes que deben leerse antes]

## 2. PROPIEDAD EXCLUSIVA Y CUOTA DE LÍNEAS (WHITELIST)
Únicos archivos permitidos para crear o editar en este lote:
- `ruta/al/archivo_nuevo.ext` (nuevo, < 220 L)
- `ruta/al/archivo_existente.ext` (< 300 L)
- `ruta/al/test_correspondiente.test.ext` (nuevo/actualizado)

## 3. REQUISITOS Y CONTRATOS EXACTOS
1. **[Componente / Función 1]:**
   - Firma exacta: `nombreFuncion(param: Tipo): Retorno`
   - Comportamiento esperado, valores por defecto y manejo de errores.
2. **[Pre-Flight Edge Cases]:**
   - Caso límite 1 (timeout, entrada vacía, cuota, off-by-one).

## 4. PROHIBICIONES ESTRICTAS
- PROHIBIDO modificar cualquier archivo fuera de la Sección 2.
- PROHIBIDO romper firmas públicas existentes o dejar código muerto sin limpiar.
- PROHIBIDO leer el código fuente de `scripts/*`.

## 5. TESTS TDD OBLIGATORIOS (RED -> GREEN)
- Caso 1 (flujo nominal): ...
- Caso 2 (borde / error): ...

## 6. VERIFICACIÓN Y CIERRE
1. Ejecutar `./scripts/verify.sh` -> debe devolver `PASS`.
2. Ejecutar `./scripts/review_gate.sh specs/[este-archivo].md` -> `VERDICT: APPROVE`.
3. Ejecutar `./scripts/handover.sh specs/[este-archivo].md` -> genera `blueprint-out/handover.md`.
