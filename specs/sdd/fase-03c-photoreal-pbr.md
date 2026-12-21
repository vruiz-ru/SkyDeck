# SPEC: Lote 03-C — Salto Visual Hiperrealista: HDRI Real, PBR, Sombras, Entorno Industrial, Drones Detallados y BVH (SkyDeck)

Ejecutamos el **Lote 03-C: Fotorealismo WebGL2 (PBR + HDRI + Sombras + BVH)** aplicando `AGENTS.md`, `specs/00-architecture.md` y `.agents/skills/threejs-perf-hud/SKILL.md`.

## 1. LECTURA OBLIGATORIA ANTES DE CODIFICAR
- `AGENTS.md`
- `apps/web/package.json`
- `apps/web/src/scene/sceneLifecycle.ts`
- `apps/web/src/scene/arenaBuilder.ts`
- `apps/web/src/scene/droneMesh.ts`
- `apps/web/src/App.tsx`

## 2. PREVISIÓN DE CONTRATIEMPOS (PRE-MORTEM OBLIGATORIO)
- **Riesgo 1 (HDRI ausente o lento en headless/CI):** `RGBELoader` puede fallar en tests Node o si tarda en cargar -> **Mitigación:** cargar HDRI local (`/assets/hdri/{calm,windy,sunset}.hdr`) de forma asíncrona con `PMREMGenerator`, manteniendo cielo atmosférico físico (`Sky` shader) inmediato como fallback instantáneo sin bloquear el arranque ni lanzar errores de consola.
- **Riesgo 2 (Caída de FPS por sombras o texturas pesadas):** Sombras PCF enormes o mapas 4K hunden portátiles sin GPU -> **Mitigación:** `PCFSoftShadowMap` acotado (`2048x2048` con frustum ajustado al entorno), texturas PBR procedurales generadas una sola vez en `CanvasTexture` (`512x512` con `anisotropy` y mipmaps, 0 descargas rotas) y `InstancedMesh` para vegetación/postes/paneles.
- **Riesgo 3 (Fugas de VRAM al cambiar clima o dron):** Crear `PMREM` o `CanvasTexture` sin liberar -> **Mitigación:** registrar todo `PMREMRenderTarget`, `CanvasTexture`, `Geometry` y `Material` en `disposeSceneResources` y probar 5 ciclos en tests.
- **Riesgo 4 (Colisiones atravesando estructuras):** Usar AABBs imprecisos sobre geometría nueva -> **Mitigación:** integrar `three-mesh-bvh` para la colisión de 5 puntos sobre la malla de colisión real (`< 0.1 ms`) manteniendo compatibilidad total con `synthetic-test-arena` para CI.
- **Riesgo 5 (Romper tests existentes del Lote 03-B):** Cambiar firmas exportadas de `arenaBuilder.ts` o `sceneLifecycle.ts` -> **Mitigación:** conservar todas las firmas públicas existentes y ampliar solo con nuevos campos/funciones retrocompatibles.

## 3. PROPIEDAD EXCLUSIVA Y CUOTA DE LÍNEAS (WHITELIST)
Únicos archivos permitidos para crear o editar en este lote:
- `apps/web/package.json` (< 40 L — añadir `three-mesh-bvh` si no está)
- `apps/web/src/scene/pbrTextures.ts` (< 220 L — generador determinista de mapas PBR Albedo + Normal + Roughness en `CanvasTexture`: asfalto agrietado con marcas de helipuerto, hormigón industrial, fibra de carbono trenzada, panel solar fotovoltaico, metal cepillado, hierba/tierra realista)
- `apps/web/src/scene/environmentLoader.ts` (< 180 L — carga `RGBELoader` + `PMREMGenerator` desde `/assets/hdri/{calm,windy,sunset}.hdr` con cielo físico `Sky` de respaldo, soporte para carga opcional de `.glb` Draco/KTX2 vía `manifest.json` y limpieza VRAM)
- `apps/web/src/scene/bvhCollider.ts` (< 160 L — colisión real de 5 puntos contra `three-mesh-bvh` + fallback AABB en Node/headless `< 0.1 ms`)
- `apps/web/src/scene/arenaBuilder.ts` (< 260 L — transformar la arena en un **Complejo Industrial & Parque Solar Realista**: pista de asfalto PBR con helipuerto `H`, nave hangar con cerchas metálicas y ventanales reflectantes, parque de paneles solares inclinados con focos térmicos reales, torres de alta tensión/comunicaciones, árboles instanciados, y puertas FPV LED profesionales con banderas y arcos)
- `apps/web/src/scene/droneMesh.ts` (< 240 L — elevar los 4 arquetipos a modelos PBR detallados: chasis de fibra de carbono / polímero mate DJI, brazos perfilados, motores brushless metálicos con campana, cámara con lente de cristal reflectante + gimbal real, batería LiPo con correa, LEDs de navegación verde/rojo y **discos de hélices translúcidos con motion blur** proporcional a `motor_rpm[4]`)
- `apps/web/src/scene/sceneLifecycle.ts` (< 260 L — `PCFSoftShadowMap`, luz solar direccional alineada al HDRI, niebla atmosférica real `FogExp2`, `EffectComposer` o tone mapping ACES Filmic calibrado + exposición por clima, cámara suavizada con FOV dinámico según velocidad)
- `apps/web/tests/photorealScene.test.ts` (< 140 L — tests TDD N6 de PBR, `bvhCollider` 5 puntos, carga HDRI fallback y 0 fugas VRAM)

## 4. REQUISITOS Y CONTRATOS EXACTOS
1. **Fin absoluto del aspecto «Minecraft»:**
   - Cero colores planos sin textura en suelo, edificios ni drones: todo usa `MeshStandardMaterial` / `MeshPhysicalMaterial` con mapas `map`, `roughnessMap` y `normalMap` reales + reflejos del entorno **HDRI** (`scene.environment`).
   - Sombras reales proyectadas por el dron, el hangar, los paneles solares, los postes y los gates sobre el asfalto y el terreno.
2. **Iluminación HDRI real por clima:**
   - `calm` carga `/assets/hdri/calm.hdr`, `windy` carga `/assets/hdri/windy.hdr`, `sunset` carga `/assets/hdri/sunset.hdr` como `scene.background` y `scene.environment` (vía `PMREMGenerator`), ajustando automáticamente el ángulo/color del sol y la niebla atmosférica.
3. **Colisión `three-mesh-bvh` de 5 puntos:**
   - Construir `MeshBVH` sobre la geometría estática de colisión del complejo industrial y consultar los 5 puntos (centro + 4 rotores) en `< 0.1 ms` sin allocar vectores por frame.
4. **Rendimiento y Cero Errores:**
   - Mantener `0` allocations/frame en el loop, `0` errores en consola de Chrome y validar visualmente con `/browser` en `1440x900` y `850x700` tanto el **Hangar 3D** como el **Vuelo** con los 3 climas.

## 5. PROHIBICIONES ESTRICTAS
- PROHIBIDO modificar `firmware/`, `physics-core/`, `services/`, `scripts/` o `apps/web/src/sim/*`.
- PROHIBIDO depender de URLs externas en tiempo de ejecución (todo HDRI/textura debe cargarse en local desde `/assets/` o generarse en `pbrTextures.ts`).
- PROHIBIDO dejar sin liberar `PMREM` o `CanvasTexture` en `dispose()`.

## 6. TESTS TDD OBLIGATORIOS (RED -> GREEN)
Escribe primero los tests en `apps/web/tests/photorealScene.test.ts` (RED) y luego implementa (GREEN):
1. **HDRI & Manifest:** Verifica que los 3 presets de clima (`calm`, `windy`, `sunset`) resuelven a sus archivos locales en `apps/web/public/assets/hdri/*.hdr` y que el fallback de entorno funciona sin WebGL real.
2. **BVH 5 puntos:** Verifica que `bvhCollider` detecta contacto continuo con el suelo (`normal = [0,1,0]`) y colisión contra el hangar/estructura sin allocaciones ni `NaN`.
3. **Drones PBR y Memoria:** Verifica que los 4 arquetipos crean mallas con discos de hélice (`propDiscs.length === 4`) y que 5 ciclos de creación + `disposeSceneResources` completan limpios sin errores.

## 7. VERIFICACIÓN, AUTOCORRECCIÓN OBSESIVA Y CIERRE
1. Ejecutar `./scripts/verify.sh web` y `./scripts/verify.sh all` -> `PASS`.
2. Levantar Vite local e inspeccionar con `/browser` en `1440x900` y `850x700` comprobando visualmente el salto PBR/HDRI/sombras, 0 errores Chrome y 0 solapes (y cerrar cualquier proceso de Vite al terminar).
3. Ejecutar `./scripts/review_gate.sh specs/sdd/fase-03c-photoreal-pbr.md` -> `VERDICT: APPROVE`.
4. **Autocorrecion obligatoria:** Si surge cualquier problema (WebGL, `three-mesh-bvh`, tipos, HDRI o rendimiento), blindarlo con test de regresión y documentar la lección en el reporte final.
5. Ejecutar `./scripts/handover.sh specs/sdd/fase-03c-photoreal-pbr.md` -> entregar únicamente `blueprint-out/handover.md` + 2 líneas de lecciones aprendidas (si hubo errores).
