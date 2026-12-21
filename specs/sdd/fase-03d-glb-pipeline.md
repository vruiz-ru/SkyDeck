# SPEC: Lote 03-D — Pipeline Declarativo de Mapas Reales (.glb Draco + manifest.json + BVH)

Ejecutamos el **Micro-Lote 03-D: Cargador Declarativo de Escenarios Reales** aplicando `AGENTS.md` (ElMetodo v3.1 Antifrágil), `specs/02-contracts.md` y `.agents/skills/threejs-perf-hud/SKILL.md`.

## 1. LECTURA OBLIGATORIA ANTES DE CODIFICAR
- `AGENTS.md`
- `specs/02-contracts.md` (esquema `assets/maps/<id>/manifest.json`)
- `apps/web/src/scene/bvhCollider.ts`
- `apps/web/src/scene/arenaBuilder.ts`
- `apps/web/src/scene/sceneLifecycle.ts`

## 2. PREVISIÓN DE CONTRATIEMPOS (PRE-MORTEM OBLIGATORIO)
- **Riesgo 1 (Decodificador Draco sin red/CORS en runtime):** `DRACOLoader` intenta bajar decoders de CDN externo si no se configura -> **Mitigación:** permitir ruta local configurable (`/assets/draco/`) y activar `DRACOLoader` de forma perezosa solo cuando el manifiesto indique un `.glb` real, sin romper entornos Node/Vitest.
- **Riesgo 2 (Archivo `.glb` ausente, corrupto o > 15 MB):** Un mapa faltante podría dejar la pantalla negra o lanzar excepción no controlada -> **Mitigación:** `loadMapFromManifest()` valida el JSON y, si falla la carga de `visual_glb` o `collision_glb`, cae limpiamente en `createSyntheticArena()` devolviendo `fallbackUsed: true` sin errores en consola.
- **Riesgo 3 (Fugas de VRAM al cambiar de mapa):** Geometrías, materiales y texturas de un `.glb` cargado deben liberarse al cambiar de escenario -> **Mitigación:** registrar todo el grafo cargado y exponer `disposeLoadedMap()` verificado en TDD.
- **Riesgo 4 (Colisión lenta sobre malla visual densa):** Construir BVH sobre una fotogrametría de alta densidad degrada FPS -> **Mitigación:** priorizar `collision_glb` si existe en el manifiesto; si no, construir `BvhArenaCollider` sobre las mallas estáticas filtradas y reutilizar buffers preasignados (0 allocations/frame).

## 3. PROPIEDAD EXCLUSIVA Y CUOTA DE LÍNEAS (WHITELIST — MICRO-LOTE 4 ARCHIVOS)
Únicos archivos permitidos para crear o editar en este lote:
- `apps/web/public/assets/maps/synthetic-test-arena/manifest.json` (< 50 L — manifiesto canónico conforme a `specs/02-contracts.md`)
- `apps/web/src/scene/mapManifest.ts` (< 130 L — tipos estrictos `MapManifest`, validador defensivo `parseMapManifest()` sin dependencias pesadas y registro de mapas disponibles)
- `apps/web/src/scene/glbMapLoader.ts` (< 190 L — cargador `GLTFLoader` + `DRACOLoader`, activación automática de `castShadow`/`receiveShadow`, generación de colisión `BvhArenaCollider`, fallback seguro a `synthetic-test-arena` y `disposeLoadedMap()`)
- `apps/web/tests/glbMapLoader.test.ts` (< 140 L — suite TDD N6 completa)

## 4. REQUISITOS Y CONTRATOS EXACTOS
1. **Esquema `MapManifest` (`mapManifest.ts`):**
   - Soporta exactamente los campos congelados en `specs/02-contracts.md`: `id`, `version`, `visual_glb` (opcional/null para arena sintética), `collision_glb` (opcional), `hdri_presets` (`calm`, `windy`, `sunset`), `spawn` (`pos[3]`, `yaw_deg`), `default_geofence` (`radius_m`, `max_alt_m`), `fpv_gates[]` e `inspection_targets[]`.
   - `parseMapManifest(raw)` rechaza JSON inválido, coordenadas con `NaN/Inf`, radios `<= 0` o rutas externas `http(s)://` no permitidas por seguridad local.
2. **Cargador `.glb` + BVH (`glbMapLoader.ts`):**
   - `loadMapFromManifest(manifest, opts?)` devuelve `{ root, collider, manifest, fallbackUsed, dispose() }`.
   - Si `manifest.visual_glb` es nulo o falla al cargar, usa `createSyntheticArena()` de forma determinista con `fallbackUsed: true`.
   - Cuando carga un `THREE.Object3D` de `GLTFLoader` (inyectable para tests unitarios sin red), habilita `castShadow`/`receiveShadow` en sus mallas y construye un colisionador BVH funcional de 5 puntos.

## 5. PROHIBICIONES ESTRICTAS
- PROHIBIDO modificar `firmware/`, `physics-core/`, `services/`, `scripts/`, `App.tsx` o `sceneLifecycle.ts` en este micro-lote (la conexión UI/selector se hará en el siguiente micro-lote para aislar cambios y ahorrar cuota).
- PROHIBIDO instalar paquetes externos nuevos innecesarios (usar `three/examples/jsm/loaders/GLTFLoader.js` y `DRACOLoader.js` ya incluidos en `three`).

## 6. TESTS TDD OBLIGATORIOS (RED -> GREEN)
Escribe primero los tests en `apps/web/tests/glbMapLoader.test.ts` (RED) y luego implementa (GREEN):
1. **Validación de Manifiesto:** Carga y valida `apps/web/public/assets/maps/synthetic-test-arena/manifest.json` real; rechaza manifiestos malformados o con URLs remotas no autorizadas.
2. **Carga `.glb` + Colisión BVH:** Inyecta un `THREE.Group` sintético simulando la salida de `GLTFLoader`, verifica que las mallas quedan con sombras activas, que el colisionador BVH detecta contacto contra el suelo/obstáculo y que `fallbackUsed === false`.
3. **Fallback Seguro + Limpieza VRAM:** Simula un error de carga de `.glb`, verifica degradación limpia a `synthetic-test-arena` (`fallbackUsed === true`) sin excepciones y ejecuta 5 ciclos de `dispose()` limpios.

## 7. VERIFICACIÓN, AUTOCORRECCIÓN OBSESIVA Y CIERRE
1. Ejecutar `./scripts/verify.sh web` y `./scripts/verify.sh all` -> `PASS`.
2. Ejecutar `./scripts/review_gate.sh specs/sdd/fase-03d-glb-pipeline.md` -> `VERDICT: APPROVE` (si el gate se quedara sin cuota externa, indicarlo explícitamente sin ocultar nada).
3. **Autocorrecion obligatoria:** Si surge cualquier fallo de tipos, importación de `three/examples/jsm` o BVH, blindarlo con test de regresión y anotar la lección aprendida.
4. Ejecutar `./scripts/handover.sh specs/sdd/fase-03d-glb-pipeline.md` -> entregar únicamente `blueprint-out/handover.md`.
