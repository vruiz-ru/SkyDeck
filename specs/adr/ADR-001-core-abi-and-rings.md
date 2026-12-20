# ADR-001: ABI C Estable y Arquitectura en 3 Anillos

- **Estado:** Aceptado (Congelado en Lote 00)
- **Fecha:** 2026-12-20

## Contexto
SkyDeck combina firmware embebido C11 (`no-malloc`), motor de físicas 6-DOF C++20 compilado a nativo y WASM SIMD, servicios B2B TypeScript y clientes Web/Mobile/Desktop. Necesitamos una frontera binaria determinista y una separación estricta entre la experiencia de vuelo inmediata y las capacidades B2B avanzadas.

## Decisión
1. **ABI C Congelada (`physics-core/include/sim_core_api.h`):**
   - `SIM_CORE_ABI_VERSION = 1u`.
   - `SimControlInput` exactamente **24 bytes** y `SimRenderState` exactamente **88 bytes** (`battery_pct` como `uint8_t` y `reserved[2]` para mantener alineación exacta de 88 B sin padding implícito), validados mediante `static_assert` / `_Static_assert` en `wasm32` y `64-bit`.
   - Coordenadas Right-Handed Y-Up en SI (`+X` derecha, `+Y` arriba, `-Z` adelante), paso fijo `dt = 1/240 s`, IEEE-754 estricto (`-ffp-contract=off`, prohibido `-ffast-math`).
   - `sim_inject_fault()` desactivado físicamente (`-8 = ERR_FAULT_INJECTION_DISABLED`) cuando `SKYDECK_TARGET_SIM=0`.
2. **Arquitectura en 3 Anillos gobernada por `OrgCapabilities`:**
   - **Anillo 1:** Núcleo de vuelo (Hangar 3D, simulador, blackbox propia) siempre activo para `PILOT` y `ADMIN`.
   - **Anillo 2:** Suite B2B (`fpvRacing`, `fleetGcs`, `instructorLive`, `auditHashChain`, `orgAdmin`) activada por organización y controlada por matriz `RBAC x OrgCapabilities`.
   - **Anillo 3:** Puntos de extensión data-driven (`assets/drones/*.json`, `assets/maps/*/manifest.json`, `bridge/`, evaluadores y proveedores de auth/firma).

## Consecuencias
- **Positivas:** Paridad binaria garantizada entre C11, C++20 nativo, WASM y TypeScript mediante `specs/test-vectors/`; evolución B2B sin añadir ruido al Anillo 1.
- **Restricciones:** Ningún lote puede romper firmas o tamaños de `sim_core_api.h` sin incrementar `SIM_CORE_ABI_VERSION` y actualizar los vectores binarios en el mismo lote.
