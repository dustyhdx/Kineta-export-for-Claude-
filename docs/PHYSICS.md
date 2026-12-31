# KINETA Physics Engine Reference

The entire movement and collision engine lives in **`src/game/physics.ts`** (1,147 lines). It imports **only** the 5 plain data interfaces (`Vec3`, `ArenaBox`, `ArenaRamp`, `SpeedPole`, `LaunchPad`) from `src/game/types.ts`—zero Three.js, zero React, zero browser globals. You can run it identically in the browser, inside a Web Worker, or headlessly in Node.js for server-authoritative validation and unit testing.

---

## 1. Coordinate System & Units

KINETA uses **Three.js right-handed coordinates** in **meters, seconds, and radians** (with camera roll/tilt stored in degrees):

| Axis / Angle | Convention |
| :--- | :--- |
| **`+X`** | Right |
| **`+Y`** | Up (player `position.y` is **feet height**, not eye height) |
| **`-Z`** | Forward when `yaw = 0` |
| **`yaw`** | Radians around `+Y`. Forward vector: `(-sin(yaw), 0, -cos(yaw))`. Right vector: `(cos(yaw), 0, -sin(yaw))`. |
| **`pitch`** | Radians up/down (`+pitch` looks up, `-pitch` looks down). Clamped to `[-1.53, +1.53]` rad in `engine.ts`. |
| **Eye Position** | `(position.x + right.x * leanOffset, position.y + eyeHeight, position.z + right.z * leanOffset)` |

---

## 2. Physics Constants (`PHYSICS`)

Every tunable parameter is exported from `PHYSICS` in `src/game/physics.ts`:

### Core Ground & Air (Quake / Source)
| Constant | Value | Meaning |
| :--- | :--- | :--- |
| `GRAVITY` | `22.0` m/s² | Downward acceleration (reduced to 28% while wall-running, 35% during dash air-float) |
| `BASE_WALK_SPEED` | `7.5` m/s | Target horizontal run speed on flat ground |
| `GROUND_ACCEL` | `14.0` | Ground acceleration multiplier |
| `GROUND_FRICTION` | `6.0` | Standard ground friction coefficient |
| `STOP_SPEED` | `1.8` m/s | Minimum control speed floor for crisp stopping |
| `MAX_AIR_WISH_SPEED` | `3.2` m/s | Cap on wishspeed projection in air (enables classic Quake air-strafing) |
| `AIR_ACCEL` | `28.0` | Air acceleration multiplier (**zero air friction** is applied) |

### Jump & Forgiveness Buffers
| Constant | Value | Meaning |
| :--- | :--- | :--- |
| `JUMP_FORCE` | `8.6` m/s | Upward impulse on normal jump |
| `COYOTE_TIME` | `0.11` s | Grace window to jump after walking off a ledge |
| `JUMP_BUFFER_TIME` | `0.12` s | Grace window for pressing jump just before touching ground/wall |

### Dash / Boost
| Constant | Value | Meaning |
| :--- | :--- | :--- |
| `DASH_SPEED` | `18.0` m/s | Minimum horizontal speed granted on dash (preserves existing speed if already faster) |
| `DASH_COOLDOWN` | `0.5` s | Seconds between dashes |
| `DASH_BUFFER_TIME` | `0.16` s | Input buffer if pressed just before cooldown finishes |
| `DASH_AIR_FLOAT_TIME` | `0.14` s | Low-gravity air-float duration (`0.35 * GRAVITY`) after dashing |
| `DASH_WALL_STICK_TIME` | `0.22` s | Wall-adhesion grace window when dashing alongside a wall |
| `DASH_FOV_PULSE` | `15.0` deg | Instant additive FOV punch that exponentially decays back to `0` |

### Sliding & Crouch-Leaning (STRAFTAT)
| Constant | Value | Meaning |
| :--- | :--- | :--- |
| `STAND_HEIGHT` / `CROUCH_HEIGHT` | `1.8` / `0.9` m | Full capsule height vs. crouched/sliding height |
| `STAND_EYE_OFFSET` / `CROUCH_EYE_OFFSET` | `1.62` / `0.78` m | Camera height above `position.y` |
| `PLAYER_RADIUS` | `0.42` m | Horizontal collision cylinder radius |
| `SLIDE_ENTRY_MIN_SPEED` | `5.8` m/s | Minimum horizontal speed to initiate a slide |
| `SLIDE_BOOST_SPEED` | `14.2` m/s | Speed floor on fresh slide entry (subject to `0.55s` slide-boost cooldown) |
| `SLIDE_FRICTION` | `0.95` | Ultra-low flat-ground slide friction |
| `SLIDE_MIN_SPEED` | `3.6` m/s | Below this speed on flat ground, slide transitions into crouch-walk |
| `SLIDE_DOWNHILL_ACCEL` | `42.0` m/s² | Downhill slope acceleration factor (`sin(slope) * 42 * dt`) |
| `SLIDE_MAX_SPEED` | `34.0` m/s | Hard horizontal speed cap while downhill sliding |
| `CROUCH_WALK_SPEED` | `4.2` m/s | Max walking speed while crouched and not sliding |
| `LEAN_ANGLE_DEG` | `15.0` deg | Camera roll magnitude during Q/E crouch-lean |
| `LEAN_HORIZONTAL_OFFSET` | `0.42` m | Lateral eye shift (clamped by collision check so you cannot clip into walls) |

### Wall-Running & Wall-Jumping
| Constant | Value | Meaning |
| :--- | :--- | :--- |
| `WALL_DETECT_DIST` | `1.0` m | Maximum lateral clearance from wall surface to detect wall-run |
| `WALL_MIN_SPEED` | `5.0` m/s | Minimum horizontal speed to initiate/sustain a wall-run |
| `WALL_FALL_CLAMP` | `-1.5` m/s | Maximum downward speed while wall-running |
| `WALL_ENTRY_SPEED_MULT` | `1.15` | 15% speed boost on entering a wall-run (floor `11.5 m/s`, cap `22.0 m/s`) |
| `WALL_JUMP_OUTWARD` | `11.5` m/s | Velocity kick away from wall normal on wall-jump |
| `WALL_JUMP_UP` | `8.8` m/s | Upward impulse on wall-jump |
| `WALL_TILT_DEG` | `12.0` deg | Camera roll tilted away from the wall |
| `WALL_COOLDOWN` | `0.24` s | Re-attach cooldown after jumping off a wall |

### Kinetic Speed Poles (VHOLUME)
| Constant | Value | Meaning |
| :--- | :--- | :--- |
| `POLE_INTERACT_RADIUS` | `5.5` m | Activation radius around a `SpeedPole` cylinder |
| `POLE_SLINGSHOT_MULT` | `1.18` | Speed multiplier on current horizontal speed |
| `POLE_SLINGSHOT_MIN_SPEED` / `MAX_SPEED` | `16.5` / `22.0` m/s | Clamped 3D slingshot launch speed |
| `POLE_SLINGSHOT_UP` | `9.2` m/s | Baseline vertical lift when looking level |
| `POLE_SLINGSHOT_UP_ASSIST` | `6.2` m/s | Additional vertical assist when aiming upward |
| `POLE_SLINGSHOT_MAX_UP` | `21.0` m/s | Vertical velocity cap when aiming straight up |
| `POLE_COOLDOWN` | `0.45` s | Per-pole cooldown to avoid double-triggering the same pole |
| `POLE_CHAIN_DEBOUNCE` | `0.08` s | Short debounce allowing rapid chaining across *different* poles |

---

## 3. Exact Step Pipeline (`stepPlayerPhysics`)

`stepPlayerPhysics(state, input, arena, dt)` mutates `state` in place and returns a `MovementEvents` object (for audio, VFX, and camera shake). `dt` is clamped to `[0.0001, 0.05]` seconds.

Execution order per frame:

1. **Timer & Buffer Decay** — Decrements `dashCooldown`, `wallCooldown`, `poleCooldown`, `slingshotTimer`, `slideBoostCooldown`, `dashAirFloatTimer`, `wallDashStickTimer`, and decays `dashFovPulse` exponentially (`exp(-7.5 * dt)`). Refreshes `jumpBufferTimer` and `dashBufferTimer` on edge presses.
2. **Wish Direction** — `computeWishDir(state.yaw, input.forward, input.right)` produces unit `(x, z)` and magnitude in `[0, 1]`.
3. **Kinetic Speed Pole Detection & 3D Aim Slingshot** — Finds closest `SpeedPole` within `POLE_INTERACT_RADIUS` vertically overlapping `[pole.y - 1.5, pole.y + pole.height + 2.0]`. Triggered by `interactJustPressed` (`E`) or `jumpJustPressed` (`Space` when airborne or holding move input near pole).
   - Computes true 3D look unit vector from `(yaw, pitch)`:
     - `aimX = -sin(yaw) * cos(pitch)`
     - `aimY = sin(pitch)`
     - `aimZ = -cos(yaw) * cos(pitch)`
   - Launch speed `launchSpeed = clamp(max(horizSpeed * 1.18, 16.5), 16.5, 22.0)`.
   - Horizontal velocity = `(aimX, aimZ) * launchSpeed`; vertical velocity blends `aimY * launchSpeed + POLE_SLINGSHOT_UP_ASSIST` (or `POLE_SLINGSHOT_UP` when looking horizontal), clamped to `POLE_SLINGSHOT_MAX_UP`.
   - Clears wall-run/slide, sets `grounded = false`, `slingshotTimer = 0.25`.
4. **Buffered Dash** — Fires if `dashBufferTimer > 0 && dashCooldown <= 0`:
   - Chooses wish direction, or camera forward if no movement keys are held.
   - **Wall-Tangent Projection:** If currently wall-running or within wall detection distance while airborne, projects the dash direction onto the wall tangent plane so you glide *along* the wall instead of clipping into it or detaching, and sets `wallDashStickTimer = 0.22`.
   - Sets horizontal speed to `max(currentHorizSpeed, DASH_SPEED)`.
   - If airborne, lifts `vy = max(vy, 1.5)` and starts `dashAirFloatTimer = 0.14`.
   - Adds `dashFovPulse = DASH_FOV_PULSE`.
5. **Wall-Run Detection & Attachment** — Only when airborne (`!grounded`), `wallCooldown <= 0`, and `horizSpeed >= WALL_MIN_SPEED` (or `wallDashStickTimer > 0`):
   - Probes left/right perpendicular to facing and velocity against world bounds (if `arena.wallRunnableBounds !== false`) and `ArenaBox` faces where `box.wallRunnable !== false`.
   - On entry, projects velocity along the wall tangent and boosts speed by `WALL_ENTRY_SPEED_MULT` (`1.15x`, clamped `[11.5, 22.0]`).
   - While attached, clamps `vy >= WALL_FALL_CLAMP` (`-1.5 m/s`) and applies only `28%` gravity.
6. **Crouch / Slide / Jump-Out-of-Slide Chaining**:
   - **Slide Entry:** Grounded + `crouchHeld` + not already sliding + `horizSpeed >= SLIDE_ENTRY_MIN_SPEED`. Grants boost up to `SLIDE_BOOST_SPEED` (`14.2 m/s`) if `slideBoostCooldown <= 0` (then sets `slideBoostCooldown = 0.55`).
   - **Mid-Air Slide Preservation:** Holding `crouchHeld` in mid-air shrinks capsule/eye height without bleeding momentum; upon landing at `>= SLIDE_ENTRY_MIN_SPEED`, immediately enters a momentum-preserving slide (zero friction frame on touchdown).
   - **Jump Out of Slide:** Pressing jump while sliding immediately releases `isSliding` and executes a full `JUMP_FORCE` b-hop, preserving 100% of horizontal slide velocity; continuing to hold `crouchHeld` chains straight back into a slide on the next landing.
   - **Stand-Up Clearance Check:** Releasing crouch checks overhead `ArenaBox` ceilings (`canStandUp`) so you cannot stand up inside low underpass ducts.
7. **Horizontal Acceleration & Friction**:
   - **Wall-Running:** Projects wish steering along the wall tangent with light steering (`accelerateAir` constrained to wall tangent) and gentle inward adhesion force (`-wallNormal * 1.2 * dt`).
   - **Sliding on Ground:** Samples slope under feet via `sampleRampAt`. Applies ultra-low `SLIDE_FRICTION` (`0.95`), adds downhill gravity acceleration `SLIDE_DOWNHILL_ACCEL * sin(slope) * dt` aligned with the downhill vector (capped at `SLIDE_MAX_SPEED = 34.0`), and allows subtle lateral carving.
   - **Normal Ground:** Applies Quake friction (`applyGroundFriction`) then `accelerateGround` toward `CROUCH_WALK_SPEED` or `BASE_WALK_SPEED`. **Crucial b-hop detail:** Friction is skipped on frames where a buffered jump triggers immediately, allowing lossless bunny-hopping.
   - **Airborne:** Calls `accelerateAir` with `MAX_AIR_WISH_SPEED = 3.2` and `AIR_ACCEL = 28.0` and **zero air friction**:
     ```ts
     const currentSpeed = vel.x * wishDirX + vel.z * wishDirZ;
     const addSpeed = Math.min(wishSpeed, PHYSICS.MAX_AIR_WISH_SPEED) - currentSpeed;
     if (addSpeed > 0) {
       const accelSpeed = Math.min(PHYSICS.AIR_ACCEL * wishSpeed * dt, addSpeed);
       vel.x += accelSpeed * wishDirX;
       vel.z += accelSpeed * wishDirZ;
     }
     ```
     Because `currentSpeed` is a dot product, strafing perpendicular to your velocity keeps `currentSpeed ≈ 0`, allowing continuous speed gain while carving turns in mid-air.
8. **Jumping (Wall-Jump & Ground/Coyote Jump)** — Consumes `jumpBufferTimer`:
   - If wall-running: adds `wallNormal * WALL_JUMP_OUTWARD`, sets `vy = WALL_JUMP_UP`, starts `wallCooldown = 0.24`, detaches wall-run.
   - Else if `grounded || coyoteTimer > 0`: sets `vy = JUMP_FORCE`, `grounded = false`, `coyoteTimer = 0`, clears `isSliding`.
9. **Gravity** — Applies `GRAVITY * dt` (scaled by `0.28` during wall-run, `0.35` during `dashAirFloatTimer > 0`).
10. **Micro-Substepped Integration & Collision Resolution** — Prevents tunneling through thin walls, floors, or ramps at `34+ m/s`:
    - Computes `maxStep = max(|vXZ| * dt, |vy| * dt)`.
    - Splits into `steps = min(6, max(1, ceil(maxStep / 0.26)))` substeps whenever `maxStep > 0.28m`.
    - Each substep integrates `position += velocity * subDt`, then runs:
      1. **`resolveHorizontalCollisions`** — Clamps to `boundsRect` / `boundsHalfSize`, resolves cylinder-vs-AABB against every `ArenaBox`, and resolves cylinder-vs-solid-wedge against the back face and two side walls of every `ArenaRamp` (auto-stepping onto a ramp if feet are within `0.48m` of the local ramp surface).
      2. **`resolveVerticalCollisions`** — Samples every `ArenaRamp` across the player's cylinder footprint (`center` + 4 perimeter probes at `±radius`), clamps feet against ramp surfaces (including during upward arcs so you smoothly launch up ramps), resolves `ArenaBox` tops/ceilings (step-up up to `0.35m`), enforces optional `y = 0` floor plane (`hasFloorPlane !== false`), and snaps feet downhill onto steep ramps while grounded (`<= 0.55m` snap tolerance) so downhill sliding stays glued to the slope.
11. **Launch Pads** — Checks proximity to every `LaunchPad`; on trigger, overrides/boosts velocity with `(impulseX, impulseY, impulseZ)` and resets `grounded = false`.
12. **Smooth Capsule, Eye Height, Crouch-Lean & Camera Roll** — Exponentially interpolates `capsuleHeight`, `eyeHeight`, `leanOffset` (clamped by lateral wall probe), and `cameraRollDeg` (wall-run tilt + lean tilt + subtle strafe tilt).

---

## 4. Arena Geometry Data Model (`ArenaGeometry`)

```ts
export interface ArenaGeometry {
  boundsHalfSize: number;          // Symmetric [-N, +N] fallback bounds
  boundsRect?: {                   // Optional rectangular bounds override
    minX: number; maxX: number;
    minZ: number; maxZ: number;
  };
  boxes: ArenaBox[];               // Axis-aligned solid blocks (wallRunnable defaults true)
  ramps: ArenaRamp[];              // Solid wedge ramps rising along '+x' | '-x' | '+z' | '-z'
  poles: SpeedPole[];              // Vertical kinetic slingshot poles
  launchPads: LaunchPad[];         // Instant directional jump pads
  hasFloorPlane?: boolean;         // Default true (y = 0 floor). Set false for void parkour
  wallRunnableBounds?: boolean;    // Default true. Set false for open-void maps
}
```

### Ramp Height Helper (`sampleRampAt`)
Exported so renderers, AI bots, or custom level tools can query the exact surface elevation and slope gradient of any `ArenaRamp` at `(x, z)`:

```ts
const sample = sampleRampAt(ramp, x, z, margin = 0);
// Returns { y, slopeX, slopeZ, riseX, riseZ } | null
```

---

## 5. Reusing the Physics Engine in a New Game

Copy `src/game/physics.ts` and the 5 geometry interfaces (`Vec3`, `ArenaBox`, `ArenaRamp`, `SpeedPole`, `LaunchPad`) from `src/game/types.ts` into your new project. Here is the entire minimal loop:

```ts
import {
  createInitialPlayerState,
  stepPlayerPhysics,
  type ArenaGeometry,
  type MovementInput,
} from './physics';

// 1. Define your world geometry (pure data — sync your renderer meshes from this same array)
const arena: ArenaGeometry = {
  boundsHalfSize: 40,
  hasFloorPlane: true,
  wallRunnableBounds: true,
  boxes: [
    { id: 'center_block', minX: -4, maxX: 4, minY: 0, maxY: 5, minZ: -4, maxZ: 4, wallRunnable: true },
  ],
  ramps: [
    { id: 'boost_ramp', minX: 6, maxX: 14, minZ: -12, maxZ: 0, baseY: 0, topY: 5, riseDir: '-z' },
  ],
  poles: [
    { id: 'pole_1', x: -10, y: 0, z: -8, height: 10, radius: 0.35 },
  ],
  launchPads: [
    { id: 'pad_1', x: 0, y: 0, z: 14, radius: 2.0, impulseX: 0, impulseY: 16, impulseZ: -10 },
  ],
};

// 2. Create player state
const player = createInitialPlayerState({ x: 0, y: 0, z: 20 }, 0);

// 3. Inside your requestAnimationFrame loop:
function tick(dt: number, input: MovementInput) {
  // Update player.yaw & player.pitch from mouse look first
  const events = stepPlayerPhysics(player, input, arena, dt);

  // Sync camera transform (Three.js example)
  const rightX = Math.cos(player.yaw);
  const rightZ = -Math.sin(player.yaw);
  camera.position.set(
    player.position.x + rightX * player.leanOffset,
    player.position.y + player.eyeHeight,
    player.position.z + rightZ * player.leanOffset,
  );
  camera.rotation.order = 'YXZ';
  camera.rotation.set(player.pitch, player.yaw, (player.cameraRollDeg * Math.PI) / 180);

  // Trigger audio / VFX from returned events
  if (events.jumped) playJumpSound();
  if (events.dashed) playDashSound();
  if (events.poleSlingshot) playSlingshotSound();
}
```

### Quick Tuning Recipes
- **Faster Quake 3 / Reflex feel:** Increase `BASE_WALK_SPEED` to `9.0`, `AIR_ACCEL` to `35.0`, and `JUMP_FORCE` to `9.2`.
- **Heavier CS / Valorant feel:** Reduce `AIR_ACCEL` to `10.0`, `MAX_AIR_WISH_SPEED` to `1.2`, and `SLIDE_BOOST_SPEED` to `9.0`.
- **More vertical Titanfall wall-running:** Lower `WALL_FALL_CLAMP` to `0.0` (zero drop), raise `WALL_JUMP_UP` to `10.5`, and increase `WALL_DETECT_DIST` to `1.2`.
