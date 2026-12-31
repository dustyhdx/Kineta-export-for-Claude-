# KINETA Systems Architecture

This document explains how KINETA's subsystems fit together so you can modify, extend, or lift individual modules (weapons, VHS renderer, procedural audio/music, level builders, or Online 1v1 networking) into a new game.

---

## 1. High-Level Architecture

KINETA separates **60–240 Hz imperative game simulation** from **React UI rendering**:

```text
┌───────────────────────────────────────────────────────────────────────┐
│ React Shell (src/App.tsx + src/components/*)                          │
│  - Subscribes to throttled HudSnapshot updates (~20-30 Hz)            │
│  - Pure presentational HUD, CrosshairSvg, Settings, OnlineDuelOverlay │
└───────────────────────────────┬───────────────────────────────────────┘
                                │ callbacks & commands
┌───────────────────────────────▼───────────────────────────────────────┐
│ GameEngine (src/game/engine.ts)                                       │
│  - Owns Three.js Scene, Camera, WebGLRenderer, EffectComposer         │
│  - Pointer Lock + Raw Input listener, keyboard/mouse state            │
│  - Mode switcher: Solo Arena | Brutalist Run Parkour | Online 1v1     │
├───────────────┬───────────────────┬──────────────────┬────────────────┤
│ physics.ts    │ weapons.ts &      │ audio.ts &       │ onlineDuelNet  │
│ (pure sim)    │ weaponModels.ts   │ breakcoreMusic   │ + remotePlayer │
└───────────────┴───────────────────┴──────────────────┴────────────────┘
```

- **Zero React in `src/game/`:** Every file under `src/game/` is pure TypeScript + Three.js/Web Audio. React never drives physics frames.
- **Mode Isolation:** The Solo Arena (`levelBuilder.ts`), 714m Parkour Course (`parkourCourse.ts` + `parkour.ts`), and Online 1v1 Megastructure Complex (`duelArenaData.ts` + `duelArena.ts`) build into separate `THREE.Group` roots and swap `ArenaGeometry` cleanly when switching modes.

---

## 2. Weapons, Raw Mouse Input & Aim Math (`src/game/weapons.ts`, `src/game/weaponModels.ts`)

### Weapon Roster (`WEAPONS`)
| Weapon | ID | Damage | Fire Interval | Auto | Spread | Recoil Kick (Pitch) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Kinetic Revolver** | `revolver` | `45` | `0.10 s` | Semi | `0` rad | `0.022` rad |
| **Velocity Railgun** | `railgun` | `100` | `0.55 s` | Semi | `0` rad | `0.038` rad |
| **Pulse Vector SMG** | `smg` | `18` | `0.075 s` | Full | `0.0035` rad | `0.011` rad |

- **Hitzone Multipliers (`computeHitDamage`):** `head = 2.0×`, `torso = 1.0×`, `limb = 0.85×`.
- **Deterministic Spring-Damper Recoil (`applyWeaponRecoil` / `stepRecoilSpring`):** Second-order damped spring (`stiffness`, `damping`) drives visual kick and camera recoil recovery smoothly at any framerate.

### Source-Accurate Raw Input & FOV Conversion
- **Yaw Scale (`SOURCE_YAW_DEG_PER_COUNT = 0.022`):** Matches CS / Source / Quake (`radians = delta * sensitivity * 0.022 * π / 180`).
- **`cm/360°` Calculator (`computeCmPer360`):** `360 / (sensitivity * 0.022 * dpi) * 2.54`.
- **Horizontal → Vertical FOV (`horizontalToVerticalFov`):** Converts KovaaK's horizontal FOV (`90°–115°`) into Three.js vertical FOV for the current viewport aspect ratio: `2 * atan(tan(hFov/2) / aspect)`.
- **Raw Input & Spike Filtering (`filterRawMouseDelta`):**
  - Requests `canvas.requestPointerLock({ unadjustedMovement: true })` and listens to `pointerrawupdate` when `settings.rawInput` is enabled.
  - Ignores OS warp spikes for `45 ms` immediately after acquiring pointer lock and drops single-event glitches exceeding `900 px` (raw) or `320 px` (standard).

### Procedural 3D Viewmodels (`src/game/weaponModels.ts`)
Each weapon is procedurally assembled from PBR `MeshStandardMaterial` meshes using custom Canvas2D brushed-gunmetal, matte polymer, anodized aluminum, and emissive rail textures, with procedural walk bob, slide cant, wall-run tilt, and recoil kickback animations.

---

## 3. Rendering, Brutalist Textures & VHS Post-Processing

### Post-Processing Pipeline (`src/game/postProcess.ts` & `src/game/vhsShader.ts`)
Renders the Three.js scene into an **HDR `THREE.HalfFloatType` render target** (`EffectComposer`):

1. **`RenderPass`** — Main 3D scene (`PCFSoftShadowMap`, ACES filmic tone mapping).
2. **`UnrealBloomPass`** — Selective neon/emissive glow on speed poles, hit tracers, visors, and jump pads (tuned strength `0.26`, threshold `0.85`).
3. **`ShaderPass(VhsCamcorderShader)`** — Custom GLSL pass delivering the surreal brutalist camcorder look:
   - Subtle lens barrel distortion + radial RGB chromatic aberration
   - Animated CRT scanlines + film grain noise
   - Occasional VHS horizontal tracking jitter & soft edge vignette
   - Exposed uniforms (`uTime`, `uAberration`, `uDamageFlash`, `uSpeedIntensity`, `uResolution`) driven every frame by player speed and incoming damage.

### Procedural PBR Textures (`src/game/strafatTextures.ts`)
Zero external image textures are required. `strafatTextures.ts` generates cached `THREE.CanvasTexture` albedo, roughness, and bump maps at startup:
- Board-formed brutalist poured concrete (with tie-rod holes and weathering seams)
- Corrugated ribbed metal wall-run panels
- Industrial amber/cyan hazard chevron strips
- Grated steel catwalks and luminous kinetic rail trims

### Atmosphere & Graphics Tiers (`src/game/atmosphere.ts`, `src/game/graphicsConfig.ts`)
`graphicsConfig.ts` inspects `devicePixelRatio` and WebGL capabilities to size shadow maps and pixel ratios gracefully, while `atmosphere.ts` configures brutalist overcast sky domes, directional sun shadows, and exponential distance fog tuned per arena.

---

## 4. Level Geometry & Authoring New Maps

Every playable space is built from the exact same `ArenaGeometry` contract consumed by `physics.ts`:

1. **Solo Arena (`src/game/levelBuilder.ts`):** Compact brutalist combat court with central monoliths, perimeter wall-run corridors, speed poles, and flanking ramps.
2. **Brutalist Run Parkour (`src/game/parkourCourse.ts` & `src/game/parkour.ts`):**
   - 714m linear void-suspended course (`hasFloorPlane: false`, `wallRunnableBounds: false`) split into 6 named sections with checkpoint gates.
   - `parkour.ts` records a compressed 20 Hz PB ghost (`localStorage`) rendered as a translucent wireframe VHS runner on subsequent attempts.
3. **Online 1v1 Megastructure Complex (`src/game/duelArenaData.ts` & `src/game/duelArena.ts`):**
   - Isolated `124m × 124m` footprint (`DUEL_ARENA_HALF_SIZE = 62`), `42m+` verticality (`-4.2m` underpass slide ducts to `+38m` sky catwalks).
   - Color-coded **Industrial Amber (`-Z` North)** vs. **Cyan (`+Z` South)** sectors for instant VHS readability.
   - 10 spread-out spawns (`DUEL_SPAWN_POINTS`) selected via `pickDistantSpawnPair(roundNumber)` so opponents always spawn across maximum diagonal separation.

### How to Create a Custom Arena
1. Export a pure function returning `ArenaGeometry` (like `buildMegastructureComplexGeometry()` in `duelArenaData.ts`) — keeping data separate from Three.js makes it directly unit-testable with `stepPlayerPhysics`.
2. Build a matching Three.js visual builder that loops over `geometry.boxes`, `geometry.ramps`, `geometry.poles`, and `geometry.launchPads` to generate meshes with identical bounds so visuals and collision never drift out of sync.

---

## 5. Procedural Audio & Breakcore/Dreamcore Soundtrack

Zero `.mp3`/`.wav` assets are bundled — all sound effects and music are synthesized in real time via the **Web Audio API**.

### Dual-Bus Sound Engine (`src/game/audio.ts`)
- **Dry Bus (`dryBus`):** Zero coloration or reverb — used exclusively for KovaaK's-style tactile hitmarkers, headshot dings, kill confirms, and UI chimes so combat feedback stays razor-sharp.
- **VHS Tape Bus (`tapeBus`):** Mild saturation + subtle pitch/EQ warmth — used for weapon shots, footstep impacts, slide scrapes, dash whooshes, wall-run hum, and speed-pole slingshots.
- **Master Brickwall Limiter (`DynamicsCompressorNode`):** Hard protection (`threshold: -2 dB`, `ratio: 20:1`, `attack: 0.002 s`) prevents clipping when multiple shots, explosions, and music stack simultaneously.

### Multi-Track Breakcore / Dreamcore Sequencer (`src/game/breakcoreMusic.ts`)
Lookahead scheduler (`25 ms` interval, `120 ms` schedule-ahead window) synthesizing 3 distinct looping tracks plus **Auto-Shuffle** (rotates every 16 bars):

| Track ID | Title | BPM | Musical Character |
| :--- | :--- | :--- | :--- |
| `concrete-static` | **CONCRETE STATIC** | `184` | Frantic chopped Amen breakbeats, 1/32 & 1/64 glitch snare rolls, bitcrushed tails, gritty F# Phrygian Reese bass, eerie detuned pads. |
| `liminal-overpass` | **LIMINAL OVERPASS** | `146` | Dreamcore VHS tape-warped Rhodes/bell chords (LFO pitch wow/flutter), cavernous pads, melancholic arpeggios, filtered liquid jungle breaks. |
| `kineta-protocol` | **KINETA PROTOCOL** | `178` | Classic chopped 90s Amen breakcore, acid Reese slides, and Dm9 jungle synth swells. |

**Audio Safety Architecture:**
- The stereo ping-pong delay/reverb uses strictly bounded cross-feedback gains (`<= 0.30` per channel, total loop gain `< 0.65`) with a low-pass damping filter (`<= 2800 Hz`) inside the feedback path and a dedicated `musicLimiter` (`-3 dB`, `20:1`) before the destination—making runaway feedback impossible.
- `setMuffled(true)` smoothly sweeps a low-pass filter down while paused, in lobby, or between rounds without affecting the dry SFX bus.

---

## 6. Online 1v1 Multiplayer Architecture

Online 1v1 uses a **Listen-Server (Host-Authoritative Match Loop + Local Movement Authority)** architecture implemented in **`src/game/onlineDuelNet.ts`**, **`src/game/remotePlayer.ts`**, and **`server.ts`**.

### Dual-Transport Connection Strategy
To guarantee two players can connect whether they share the same host server or open different preview/deployment links across the internet:

1. **Primary — PeerJS WebRTC DataChannel (Global P2P):**
   - Host opens a PeerJS peer with deterministic ID `kineta-duel-v1-<ROOMCODE>` using Google & Cloudflare STUN servers.
   - Client connects directly via WebRTC DataChannel (low-latency UDP-like transport) regardless of which URL/instance each player loaded.
2. **Simultaneous Fallback — `/ws/duel` WebSocket Relay (`server.ts`):**
   - When both players share the same backend instance (or if strict NAT blocks WebRTC), the Express + `ws` relay on `/ws/duel` mirrors room hosting, joining, ping/pong, and packet forwarding seamlessly.
   - `OnlineDuelNet` races/coordinates both transports and binds cleanly to whichever channel opens first.

### High-Speed Movement Sync & `SnapshotInterpolator`
- Both players simulate full local movement physics at native refresh rate (zero input lag).
- Pose snapshots (`x, y, z, vx, vy, vz, yaw, pitch, capsuleHeight, leanDir, isSliding, isWallRunning, wallSide, weapon`) stream at **30–60 Hz**.
- **`SnapshotInterpolator`** maintains a 24-entry ring buffer and renders the remote player `85 ms` behind arrival time using linear position interpolation, shortest-path `lerpAngle()` yaw wrapping, and **bounded velocity dead-reckoning (capped at `90 ms`)** when a packet is late—eliminating rubber-banding at `20+ m/s`.

### Remote Opponent & Hitbox Replication (`src/game/remotePlayer.ts`)
- Low-poly brutalist silhouette with glowing cyan/amber visor trim for long-range VHS visibility.
- Separate Three.js raycastable hitbox meshes tagged with `userData.hitZone`: `'head'` (`2.0×`), `'torso'` (`1.0×`), and `'limb'` (`0.85×`).
- Mirrors crouch/slide height compression, Q/E lean tilt, wall-run lean, and remote weapon tracers.
- Match flow: `lobby` → 3s `countdown` at opposite spawns → `active` duel → `round_end` banner → next round with swapped distant spawns → `match_end` summary with instant **Rematch** or **Return to Menu**.

---

## 7. Testing & Desktop Packaging

### Automated Test Suite (`src/game/gameLogic.test.ts`)
Run `npx tsx --test src/game/gameLogic.test.ts` to execute 32 deterministic unit tests covering:
- Quake ground friction, air-strafing speed gain, bunny-hop preservation
- Slide entry, downhill ramp acceleration, jump-out-of-slide, and mid-air slide landing retention
- Solid `ArenaRamp` wedge collision from front, side, and back faces + micro-substep anti-tunneling
- Buffered wall-tangent dash and wall-run adhesion
- 3D pitch-directed Kinetic Speed Pole slingshot (horizontal & vertical climb)
- Weapon damage multipliers, spring recoil convergence, Source mouse math, and `filterRawMouseDelta`
- Breakcore sequencer step generation, audio gain bounds, and `SnapshotInterpolator` angle wrapping / bounded extrapolation

### Electron Desktop Export (`electron/main.cjs` & `electron-builder.json`)
Running `npm run dist:win` builds the Vite bundle with relative asset paths (`--base=./`) and wraps it in Electron:
- Intercepts `Ctrl+W` and `Ctrl+R` at the `before-input-event` level so crouching (`Ctrl`) while moving forward (`W`) never closes the app.
- Launches fullscreen-ready with hardware-accelerated WebGL and zero browser URL chrome.
