# LEARNINGS.md — Bóveda Kaizen Acotada (Techo duro <= 60 líneas)

Regla 1->2: 1.ª aparición = anotar aquí + test de regresión. 2.ª aparición = mecanizar en `scripts/verify.sh` o linter y podar esta línea.

## Antipatrones Activos
- **[CMake/WASM]** CMake >= 3.28 activa `CMAKE_CXX_SCAN_FOR_MODULES=ON` y rompe `-msimd128` con `clang-scan-deps`. *Mitigado en `CMakePresets.json` (`OFF`).*
- **[Terminal]** Nunca usar `set -e` en scripts pegados en terminal interactiva (cierra la ventana ante error).
- **[Cuota CLI]** Nunca lanzar lotes de `> 4–5` archivos complejos con `--effort high`; dividir en micro-lotes y usar `REVIEW_MODE=architect` por defecto.
- **[Git/Vite]** Mantener `dist/` y `*.tsbuildinfo` en `.gitignore` para no inflar `handover.md` ni ensuciar commits.

## Micro-Deuda Pendiente (con lote destino)
- `apps/web/src/scene/environmentLoader.ts` (183 L vs 180 L): dentro de margen blando (`+1.6%`), sin acción requerida.
- `apps/web/src/scene/arenaBuilder.ts`: sustituir geometría procedural por carga `.glb` real en **Lote 03-D / 03-E**.
