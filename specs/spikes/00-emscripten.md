# Spike 00 — Compilación Emscripten WASM SIMD (C11 + C++20)

- **Fecha:** 2026-12-21
- **Toolchain:** Emscripten 3.1.74 + CMake 4.2.3 + Ninja 1.13.2
- **Hallazgo crítico:** CMake >= 3.28/4.x activa por defecto `CMAKE_CXX_SCAN_FOR_MODULES=ON` con `/usr/bin/clang-scan-deps` nativo (`x86_64`), que rechaza `-msimd128`.
- **Solución aplicada:** Fijar `"CMAKE_CXX_SCAN_FOR_MODULES": "OFF"` en el preset `wasm-emscripten` de `CMakePresets.json`.
- **Resultado medido:**
  - `libskydeck_firmware.a`: 22 KB
  - `libskydeck_physics_core.a`: 24 KB
  - `skydeck_physics_wasm.js`: 15 KB
  - `skydeck_physics_wasm.wasm`: 44 KB
- **Estado:** PASS — Listo para consumo en `apps/web/`.
