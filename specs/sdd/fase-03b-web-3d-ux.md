# SPEC: Lote 03-B — Simulador 3D Three.js, Hangar «3 Clics» y HUD Contextual DJI/FPV (SkyDeck)

Ejecutamos el **Lote 03-B: Simulador 3D Web + Hangar + HUD** aplicando `AGENTS.md`, `specs/00-architecture.md`, `specs/02-contracts.md` y `.agents/skills/threejs-perf-hud/SKILL.md`.

## 1. LECTURA OBLIGATORIA ANTES DE CODIFICAR
- `AGENTS.md`
- `specs/00-architecture.md`
- `specs/02-contracts.md`
- `apps/web/src/sim/wasmBridge.ts`
- `apps/web/src/sim/cborSigner.ts`
- `apps/web/src/sim/droneCatalog.ts`
- `apps/web/src/input/inputManager.ts`
- `apps/web/src/audio/rotorAudio.ts`

## 2. PROPIEDAD EXCLUSIVA Y CUOTA DE LÍNEAS (WHITELIST)
Únicos archivos permitidos para crear o editar en este lote:
- `apps/web/src/scene/sceneLifecycle.ts` (< 220 L — WebGLRenderer ACES Filmic, cámara FPV/DJI/Hangar, 3 presets de clima, `dispose()` sin fugas VRAM y `webglcontextlost`)
- `apps/web/src/scene/arenaBuilder.ts` (< 220 L — `synthetic-test-arena` procedural 0 KB: suelo, pista, hangar, 8 gates FPV, objetivos térmicos + colisión de 5 puntos `< 0.1 ms`)
- `apps/web/src/scene/droneMesh.ts` (< 180 L — geometría 3D diferenciada para los 4 arquetipos con 4 hélices animadas por `motor_rpm[4]` y LED de estado FSM)
- `apps/web/src/scene/thermalShader.ts` (< 100 L — overlay/shader GLSL Térmico IR *White-Hot / Ironbow* para `industrial-c2`)
- `apps/web/src/ui/HangarOverlay.tsx` (< 180 L — flujo «3 clics / 15 s» en Anillo 1: 2 pestañas `Volar` y `Mis Vuelos`, 4 tarjetas de dron, 4 ejercicios, 3 climas, píldora de mando y botón «Despegar»)
- `apps/web/src/ui/FlightHud.tsx` (< 220 L — HUD contextual automático: estilo DJI Fly para `micro-c0`/`industrial-c2` vs. OSD FPV minimalista para `fpv-5inch`/`cinewhoop-c1`, alertas `ATTI`/`GEOFENCE`/`CRASHED`)
- `apps/web/src/ui/CalibrationModal.tsx` (< 160 L — asistente rápido Mode 2/1 + AETR/TAER + engranaje `Esc` de Ajustes Avanzados con inyección local de fallos GPS/Viento/Jamming)
- `apps/web/src/App.tsx` (< 240 L — loop 60–120 FPS conectando WASM + CBOR local firmado + InputManager + RotorAudio + SceneLifecycle + UI)
- `apps/web/src/styles.css` (< 140 L) y `apps/web/src/main.tsx` (< 25 L)
- `apps/web/tests/sceneAndHud.test.ts` (< 150 L — tests unitarios N6 de colisión 5 puntos, `SceneLifecycle.dispose()`, selección automática HUD DJI vs FPV y flujo Hangar)

## 3. REQUISITOS Y CONTRATOS EXACTOS
1. **Hangar 3D «3 Clics / 15 Segundos» (Anillo 1, 0 ruido):**
   - Fondo 3D vivo con el dron seleccionado flotando suavemente.
   - Solo 2 pestañas visibles por defecto: `Volar` y `Mis Vuelos` (sin menús B2B).
   - 3 decisiones limpias: (1) 4 tarjetas de dron (`micro-c0`, `cinewhoop-c1`, `fpv-5inch`, `industrial-c2`), (2) 4 ejercicios (*Vuelo Libre*, *Inspección Técnica*, *Emergencias*, *Circuito FPV*) + 3 presets de clima (*Calma*, *Viento*, *Atardecer*), (3) botón principal **«Despegar»**.
   - Al pulsar «Despegar»: desbloquea `RotorAudioEngine`, envía comando `ARM` firmado en CBOR al firmware C11 en WASM y pasa a vista de vuelo.
2. **Escena 3D, Colisión 5 Puntos y VRAM limpia (`scene/`):**
   - Coordenadas **Right-Handed Y-Up** idénticas al motor C++20.
   - `arenaBuilder.ts`: genera `synthetic-test-arena` (0 KB, sin descargas externas obligatorias) con suelo, pista, 8 gates FPV y 3 puntos calientes de inspección.
   - Colisión de 5 puntos (centro + 4 rotores): contacto suave contra suelo llama a `resolveContact(...)`; impacto fuerte (> 8 G) llama a `notifyCollision(...)` -> `CRASHED` (reset instantáneo con tecla `R`).
   - `sceneLifecycle.ts`: implementa `dispose()` liberando todas las geometrías, materiales y texturas, y gestiona `webglcontextlost`/`webglcontextrestored`.
3. **HUD Contextual Automático + Térmica IR (`FlightHud.tsx` + `thermalShader.ts`):**
   - `micro-c0` e `industrial-c2` muestran HUD **DJI Fly** (horizonte artificial, altura, velocidad, distancia a Home, batería %, inclinación de gimbal, botón RTH y conmutador **Térmico IR** en `industrial-c2`).
   - `fpv-5inch` y `cinewhoop-c1` muestran **OSD FPV minimalista** (voltaje por celda, tiempo de vuelo, modo Acro/Angle, calidad de enlace y cronómetro).
   - Opciones avanzadas (calibración Mode 2/1, inyección de fallos GPS->ATTI, ráfagas de viento, jamming->RTL) ocultas tras engranaje (`Esc`).

## 4. PROHIBICIONES ESTRICTAS
- PROHIBIDO modificar `firmware/`, `physics-core/`, `services/` o `scripts/`.
- PROHIBIDO allocar objetos pesados por frame en el bucle `requestAnimationFrame` de `App.tsx`.
- PROHIBIDO dejar errores o warnings no controlados en la consola de Chrome.
- PROHIBIDO modificar archivos fuera de la Sección 2.

## 5. TESTS TDD OBLIGATORIOS (RED -> GREEN)
Escribe primero los tests en `apps/web/tests/sceneAndHud.test.ts` (RED) y luego implementa (GREEN):
1. **Colisión 5 puntos:** Verifica detección de contacto contra suelo (`penetration > 0`, `normal = [0,1,0]`) sin fallo y detección de impacto contra obstáculo.
2. **HUD Contextual:** Verifica que `getHudProfile('micro-c0') === 'dji'`, `getHudProfile('industrial-c2') === 'dji'`, `getHudProfile('fpv-5inch') === 'fpv'` y `getHudProfile('cinewhoop-c1') === 'fpv'`.
3. **Ciclo de vida sin fugas:** Verifica que `disposeSceneResources` libera geometrías y materiales en 5 ciclos consecutivos de creación/destrucción sin lanzar excepciones.

## 6. VERIFICACIÓN Y CIERRE
1. Ejecutar `./scripts/verify.sh web` y `./scripts/verify.sh all` -> debe devolver `PASS`.
2. Levantar el servidor Vite local e inspeccionar con `/browser` en **`1440x900`** y **`850x700`** comprobando: 0 errores en consola de Chrome, 0 solapes en Hangar y en HUD tras pulsar «Despegar».
3. Ejecutar `./scripts/review_gate.sh specs/sdd/fase-03b-web-3d-ux.md` -> `VERDICT: APPROVE`.
4. Ejecutar `./scripts/handover.sh specs/sdd/fase-03b-web-3d-ux.md` -> entregar únicamente el contenido de `blueprint-out/handover.md`.
