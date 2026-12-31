# KINETA

A 3D brutalist movement shooter, precision aim trainer, unarmed parkour time-trial, and online 1v1 duel arena built with **React 19**, **Three.js**, **TypeScript**, **Web Audio synthesis**, and **WebRTC / WebSocket** multiplayer.

KINETA is intentionally architected with a **zero-dependency pure movement physics engine** (`src/game/physics.ts`) decoupled from Three.js, React, and DOM events—making it straightforward to fork or transplant the movement, collision, weapon feel, VHS post-processing, or networking into a brand-new game.

---

## Documentation Index

| Document | Contents |
| :--- | :--- |
| **[`docs/PHYSICS.md`](docs/PHYSICS.md)** | Complete reference for the Quake/Source + STRAFTAT + VHOLUME physics engine: coordinate system, every `PHYSICS` constant, exact acceleration/friction/air-strafe/slide/dash/wall-run/speed-pole formulas, micro-substepped AABB & solid ramp-wedge collision, tuning recipes, and a copy-paste starter loop for a new game. |
| **[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)** | Full systems guide: Three.js engine & React HUD isolation, Source `0.022°/count` raw mouse input & weapons, HDR + VHS Camcorder post-processing shader, procedural PBR textures, `ArenaGeometry` level authoring, procedural SFX + 3-track Breakcore/Dreamcore synth engine, Online 1v1 dual-transport networking (PeerJS P2P + WebSocket fallback), unit tests, and Windows `.exe` packaging. |

---

## Quick Start

### Prerequisites
- **Node.js 20+** and **npm**

### Install & Run Locally (Full-Stack Dev Server)
Runs Express + Vite middleware + the `/ws/duel` WebSocket relay on `http://localhost:3000`:

```bash
npm install
npm run dev
```

### Type-Check & Production Build

```bash
npm run lint          # TypeScript check (tsc --noEmit)
npm run build         # Production Vite bundle -> dist/
npm run start         # Serve production dist/ + /ws/duel via Node
```

### Run Automated Physics, Weapon, Audio & Networking Tests
Uses Node's built-in `node:test` runner via `tsx` (32 tests covering Quake air-strafing, sliding, ramp collision, dash wall-tangent projection, speed poles, weapon recoil, audio reverb stability, and `SnapshotInterpolator`):

```bash
npx tsx --test src/game/gameLogic.test.ts
```

### Build a Standalone Windows Desktop `.exe`
Packages the app with Electron (`electron/main.cjs` + `electron-builder.json`), unlocking full raw pointer lock and capturing `Ctrl+W` cleanly so crouching while moving forward never closes the window:

```bash
npm run dist:win
```

Output installers/executables are written to `release/`.

---

## Game Modes

| Mode | ID | Arena | Summary |
| :--- | :--- | :--- | :--- |
| **Strafe Flick** | `strafe-flick` | Solo Brutalist Arena (`levelBuilder.ts`) | 60s 1wall-6targets precision click-timing with instant respawn. |
| **Volumetric Tracking** | `volumetric-tracking` | Solo Brutalist Arena (`levelBuilder.ts`) | 60s aerial drone weaving through wall-run corridors and speed poles. |
| **STRAFTAT 1v1 Duel** | `duel-trial` | Solo Brutalist Arena (`levelBuilder.ts`) | Offline high-velocity bot hunters (eliminate 12 or survive 60s). |
| **Brutalist Run** | `brutalist-run` | 714m Void Parkour Course (`parkourCourse.ts`) | Unarmed speedrun time-trial with 6 sections, PB splits, Practice Mode, and wireframe VHS ghost replay. |
| **Online 1v1 Duel** | `online-1v1` | Megastructure Complex (`duelArenaData.ts`) | Exclusive 124m × 124m × 42m brutalist arena with Host/Client room codes, PeerJS WebRTC P2P + `/ws/duel` fallback, live ping, First-to-5/7/10 rounds, and instant rematch. |

---

## Controls

| Action | Default Binding | Notes |
| :--- | :--- | :--- |
| **Move** | `W` `A` `S` `D` | Quake/Source ground accel + zero-friction air-strafing |
| **Jump / B-Hop / Wall-Jump** | `Space` or `Scroll Up/Down` | 110ms coyote time, 120ms jump buffer |
| **Crouch / Slide** | `Ctrl` or `C` | Hold while moving (`>= 5.8 m/s`) to slide; hold mid-air to land straight into a momentum-preserving slide |
| **Dash** | `Shift` | 18 m/s directional burst (0.5s cooldown); preserves wall contact via wall-tangent projection |
| **Crouch-Lean** | `Q` / `E` (while crouching/sliding) | ±15° roll and ±0.42m lateral peek offset |
| **Kinetic Speed Pole** | `E` or `Space` near pole | 3D aim-directed slingshot (look up to climb vertically) |
| **Fire** | `Left Click` | Hitscan (Revolver, Railgun, SMG) |
| **Switch Weapon** | `1` / `2` / `3` | Revolver / Railgun / SMG |
| **Quick Restart (Parkour)** | `R` | Instant reset to start (or last checkpoint in Practice Mode) |
| **Pause / Settings** | `Esc` or `Tab` | Crosshair, sensitivity/DPI, Raw Input, FOV, soundtrack selector |

> **Browser `Ctrl+W` Note:** Browsers reserve `Ctrl+W` to close tabs unless running in fullscreen Pointer Lock (with Keyboard Lock API support) or via the Electron desktop wrapper (`npm run dist:win`). `C` is always bound as an alternate crouch/slide key.

---

## Repository Structure

```text
.
├── server.ts                      # Express server, Vite dev middleware, and /ws/duel WebSocket relay
├── electron/
│   └── main.cjs                   # Electron desktop shell (intercepts Ctrl+W, fullscreen/pointer lock)
├── electron-builder.json          # Windows NSIS / portable .exe build configuration
├── docs/
│   ├── PHYSICS.md                 # Full physics math, constants, collision & standalone reuse guide
│   └── ARCHITECTURE.md            # Rendering, weapons, audio/music, levels & multiplayer architecture
└── src/
    ├── App.tsx                    # Top-level React shell subscribing to throttled HUD snapshots
    ├── components/                # Pure UI overlays (HUD, CrosshairSvg, Menu, OnlineDuel, Results, VHS OSD)
    └── game/
        ├── physics.ts             # ZERO-DEPENDENCY movement physics & collision engine (start here!)
        ├── types.ts               # Shared geometry primitives, settings, HUD snapshots, scenario metadata
        ├── engine.ts              # Main Three.js game loop, input, mode switching & orchestration
        ├── weapons.ts             # Weapon specs, Source 0.022°/count mouse math, recoil spring, hitzones
        ├── weaponModels.ts        # Procedural 3D weapon viewmodels with PBR materials & animations
        ├── levelBuilder.ts        # Solo arena geometry + procedural brutalist mesh builder
        ├── parkourCourse.ts       # 714m 6-section Brutalist Run course geometry & checkpoints
        ├── parkour.ts             # Speedrun timer, split tracker, PB ghost recorder & playback
        ├── duelArenaData.ts       # 124m×124m×42m Megastructure Complex geometry & distant spawn picker
        ├── duelArena.ts           # Megastructure Complex 3D meshes, amber/cyan sector lighting & chevrons
        ├── onlineDuelNet.ts       # PeerJS WebRTC P2P + /ws/duel WebSocket transport + SnapshotInterpolator
        ├── remotePlayer.ts        # High-contrast low-poly opponent mesh + Head/Torso/Limb hitboxes
        ├── targets.ts             # Aim-trainer targets, tracking drone & offline STRAFTAT duel bots
        ├── vfx.ts                 # Tracers, hit sparks, shatter debris & speed lines
        ├── postProcess.ts         # HDR HalfFloat EffectComposer + Bloom + VHS Camcorder shader pass
        ├── vhsShader.ts           # Custom GLSL VHS tape grain, chroma aberration, scanlines & vignette
        ├── strafatTextures.ts     # Procedural Canvas2D brutalist concrete, steel & warning stripe PBR maps
        ├── atmosphere.ts          # Brutalist sky dome, directional sun, hemisphere fill & exponential fog
        ├── graphicsConfig.ts      # Hardware-tiered renderer & shadow settings
        ├── audio.ts               # Dual-bus Web Audio SFX synth (dry hitmarkers + VHS tape ambient bus)
        ├── breakcoreMusic.ts      # 3-track procedural Breakcore/Dreamcore sequencer + brickwall limiter
        ├── metrics.ts             # Accuracy, TTK, KPM & localStorage high-score persistence
        └── gameLogic.test.ts      # 32 automated node:test unit tests
```

---

## Reusing KINETA's Physics in a New Game

If you want to build a brand-new game on top of KINETA's movement feel, you only need **two files**:

1. **`src/game/physics.ts`** — Contains `PHYSICS`, `createInitialPlayerState()`, `stepPlayerPhysics()`, `sampleRampAt()`, and all Quake/Source/STRAFTAT/VHOLUME mechanics. It has **zero Three.js, DOM, or React imports**.
2. **Geometry types from `src/game/types.ts`** — Copy `Vec3`, `ArenaBox`, `ArenaRamp`, `SpeedPole`, and `LaunchPad`.

See **[`docs/PHYSICS.md`](docs/PHYSICS.md#reusing-the-physics-engine-in-a-new-game)** for a complete, minimal copy-paste integration example.
