import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PHYSICS,
  accelerateAir,
  createInitialPlayerState,
  horizontalSpeed,
  stepPlayerPhysics,
  type ArenaGeometry,
  type MovementInput,
} from './physics';
import {
  WEAPONS,
  applyWeaponRecoil,
  computeCmPer360,
  computeHitDamage,
  createRecoilState,
  filterRawMouseDelta,
  horizontalToVerticalFov,
  stepRecoilSpring,
} from './weapons';
import {
  computeAccuracyPct,
  computeAvgTtkMs,
  computeKpm,
  createSessionMetrics,
  recordHit,
  recordShotFired,
  recordShotMiss,
} from './metrics';
import {
  DEFAULT_GRAPHICS,
  applyGraphicsPreset,
  computeNearClampedFogDensity,
  henyeyGreensteinMie,
  kelvinToRgb,
  lumensToPointIntensity,
  luxToThreeIntensity,
} from './graphicsConfig';
import { computeVhsRenderResolution } from './vhsShader';
import {
  PARKOUR_CHECKPOINTS,
  PARKOUR_FINISH_GATE_Z,
  PARKOUR_START_GATE_Z,
  PARKOUR_START_SPAWN,
  PARKOUR_VOID_KILL_Y,
  ParkourRunController,
  formatRunTime,
  formatSplitDelta,
  sampleGhostAt,
} from './parkour';
import {
  BREAKCORE_BPM,
  MAX_MUSIC_GAIN,
  MUSIC_TRACKS,
  REVERB_FEEDBACK_L,
  REVERB_FEEDBACK_R,
  computeReverbSpectralRadius,
  getBreakcoreStepEvents,
  getConcreteStaticStepEvents,
  getLiminalOverpassStepEvents,
  pickNextAutoShuffleTrack,
  stepDurationSec,
} from './breakcoreMusic';
import {
  DUEL_ARENA_HALF_SIZE,
  DUEL_SPAWN_POINTS,
  buildMegastructureComplexGeometry,
  pickDistantSpawnPair,
} from './duelArenaData';
import {
  SnapshotInterpolator,
  buildDuelPeerId,
  computeDuelZoneDamage,
  generateClientRoomCode,
  lerpAngle,
  sanitizeRoomCode,
} from './onlineDuelNet';

const EMPTY_INPUT: MovementInput = {
  forward: 0,
  right: 0,
  jumpHeld: false,
  jumpJustPressed: false,
  crouchHeld: false,
  crouchJustPressed: false,
  dashJustPressed: false,
  leanLeft: false,
  leanRight: false,
  interactJustPressed: false,
};

const TEST_ARENA: ArenaGeometry = {
  boundsHalfSize: 40,
  boxes: [
    // Wall-runnable monolith wall right at x = 2
    { id: 'wall-r', minX: 2.0, maxX: 4.0, minY: 0, maxY: 8, minZ: -20, maxZ: 20, wallRunnable: true },
    // Low overhead concrete beam at y = 1.25 (requires crouch/slide to pass)
    { id: 'low-beam', minX: -5, maxX: 5, minY: 1.25, maxY: 3.0, minZ: -8, maxZ: -6 },
  ],
  ramps: [
    // Downhill ramp heading -Z (rises along +Z so moving -Z goes downhill)
    { id: 'ramp-1', minX: -12, maxX: -6, minZ: -10, maxZ: 10, baseY: 0, topY: 4, riseDir: '+z' },
  ],
  poles: [{ id: 'pole-1', x: 0, y: 0, z: 0, height: 6, radius: 0.4 }],
  launchPads: [],
};

test('Quake air strafing preserves horizontal velocity and gains speed cleanly without air friction', () => {
  const vel = { x: 0, y: 4, z: -10 }; // Moving forward at 10 m/s
  const startSpeed = horizontalSpeed(vel);

  // Strafe right slightly (perpendicular-ish wish dir -> current_speed near 0, add_speed > 0)
  accelerateAir(vel, 1, 0, PHYSICS.BASE_WALK_SPEED, 0.016);
  const newSpeed = horizontalSpeed(vel);

  assert.ok(newSpeed > startSpeed, `Expected air-strafe speed (${newSpeed}) to exceed start (${startSpeed})`);
  assert.equal(vel.z, -10, 'Forward momentum must not experience air friction');
});

test('Dash bursts to >= 18 m/s, pulses FOV +15 deg, and respects 0.5s cooldown', () => {
  const state = createInitialPlayerState({ x: 0, y: 0, z: 10 }, 0);
  const ev = stepPlayerPhysics(
    state,
    { ...EMPTY_INPUT, forward: 1, dashJustPressed: true },
    TEST_ARENA,
    0.016
  );
  assert.equal(ev.dashed, true);
  assert.ok(horizontalSpeed(state.velocity) >= PHYSICS.DASH_SPEED - 1.5);
  assert.equal(state.dashFovPulse, PHYSICS.DASH_FOV_PULSE);
  assert.ok(state.dashCooldown > 0.45);

  // Immediately trying to dash again must not fire
  const ev2 = stepPlayerPhysics(
    state,
    { ...EMPTY_INPUT, forward: 1, dashJustPressed: true },
    TEST_ARENA,
    0.016
  );
  assert.equal(ev2.dashed, false);
});

test('Sliding shrinks capsule to 0.9m, boosts speed, and crouch-leaning tilts 15 deg', () => {
  const state = createInitialPlayerState({ x: -9, y: 3.6, z: 8 }, 0);
  state.velocity.z = -9.0; // Moving downhill on ramp-1
  state.grounded = true;

  const ev = stepPlayerPhysics(
    state,
    { ...EMPTY_INPUT, forward: 1, crouchHeld: true, crouchJustPressed: true, leanRight: true },
    TEST_ARENA,
    0.016
  );

  assert.equal(ev.slideStarted, true);
  assert.equal(state.isSliding, true);
  assert.equal(state.capsuleHeight, PHYSICS.CROUCH_HEIGHT);
  assert.equal(state.leanDir, 1);
  assert.ok(horizontalSpeed(state.velocity) >= 13.0, 'Slide should preserve/boost velocity');

  // Step several frames to verify camera tilt moves toward -15 deg
  for (let i = 0; i < 20; i++) {
    stepPlayerPhysics(
      state,
      { ...EMPTY_INPUT, forward: 1, crouchHeld: true, leanRight: true },
      TEST_ARENA,
      0.016
    );
  }
  assert.ok(state.cameraRollDeg < -10, `Expected lean tilt near -15 deg, got ${state.cameraRollDeg}`);
});

test('Wall-running clamps fall rate to -1.5 m/s and wall-jump kicks outward', () => {
  const state = createInitialPlayerState({ x: 1.35, y: 3.0, z: 5.0 }, 0);
  state.grounded = false;
  state.velocity = { x: 0, y: -5.0, z: -9.0 };

  const ev1 = stepPlayerPhysics(state, { ...EMPTY_INPUT, forward: 1 }, TEST_ARENA, 0.016);
  assert.equal(ev1.wallRunStarted, true);
  assert.equal(state.isWallRunning, true);
  assert.ok(state.velocity.y >= PHYSICS.WALL_FALL_CLAMP - 0.01, 'Wall run must clamp fall rate to -1.5 m/s');

  // Wall jump off right wall -> kicks left (-X) and upward
  const ev2 = stepPlayerPhysics(
    state,
    { ...EMPTY_INPUT, forward: 1, jumpHeld: true, jumpJustPressed: true },
    TEST_ARENA,
    0.016
  );
  assert.equal(ev2.wallJumped, true);
  assert.ok(state.velocity.x < -8.0, `Expected outward wall-kick in -X, got ${state.velocity.x}`);
  assert.ok(state.velocity.y > 7.5, `Expected upward wall-jump impulse, got ${state.velocity.y}`);
});

test('Kinetic Speed Pole slingshots player outward with multiplied momentum', () => {
  const state = createInitialPlayerState({ x: 0, y: 1.5, z: 2.5 }, 0);
  state.grounded = false;
  state.velocity = { x: 0, y: 0, z: -12.0 };

  const ev = stepPlayerPhysics(
    state,
    { ...EMPTY_INPUT, interactJustPressed: true },
    TEST_ARENA,
    0.016
  );
  assert.equal(ev.poleSlingshot, true);
  assert.ok(horizontalSpeed(state.velocity) >= PHYSICS.POLE_SLINGSHOT_MIN_SPEED - 0.1);
  assert.ok(state.velocity.y >= PHYSICS.POLE_SLINGSHOT_UP - 0.5);
});

test('Weapons apply 2.0x headshot multiplier, recover recoil deterministically, and convert KovaaK FOV & cm/360', () => {
  assert.equal(computeHitDamage(WEAPONS.revolver, 'torso'), 45);
  assert.equal(computeHitDamage(WEAPONS.revolver, 'head'), 90);
  assert.equal(computeHitDamage(WEAPONS.railgun, 'head'), 200);

  const recoil = createRecoilState();
  applyWeaponRecoil(recoil, WEAPONS.railgun);
  assert.ok(recoil.pitchDeg > 3.0);
  for (let i = 0; i < 60; i++) {
    stepRecoilSpring(recoil, WEAPONS.railgun, 0.016);
  }
  assert.ok(Math.abs(recoil.pitchDeg) < 0.05, 'Recoil spring must settle back to zero');

  // 103 deg horizontal FOV at 16:9 should be ~70.5 deg vertical FOV
  const vFov = horizontalToVerticalFov(103, 16 / 9);
  assert.ok(vFov > 69 && vFov < 72, `Expected ~70.5 vFov, got ${vFov}`);

  // 800 DPI @ 1.8 sens Source = ~28.86 cm/360
  const cm = computeCmPer360(1.8, 800);
  assert.ok(cm > 28 && cm < 29.5, `Expected ~28.86 cm/360, got ${cm}`);
});

test('KovaaK metrics compute accuracy, streak, TTK, and KPM accurately', () => {
  const m = createSessionMetrics('strafe-flick');
  m.elapsedSec = 30;
  recordShotFired(m);
  recordHit(m, 90, true, true, 240);
  recordShotFired(m);
  recordShotMiss(m);
  recordShotFired(m);
  recordHit(m, 45, false, true, 360);

  assert.equal(m.kills, 2);
  assert.equal(m.headshots, 1);
  assert.equal(Math.round(computeAccuracyPct(m)), 67);
  assert.equal(computeAvgTtkMs(m), 300);
  assert.equal(computeKpm(m), 4);
});

test('Physically-based Kelvin color temperature and lux/lumens conversions follow blackbody & radiometric rules', () => {
  const warmFire = kelvinToRgb(2400);
  const coolMoon = kelvinToRgb(9500);
  assert.ok(warmFire.r > warmFire.b + 0.4, '2400K firelight must be strongly warm (R >> B)');
  assert.ok(coolMoon.b > coolMoon.r, '9500K lunar light must be cool-tinted (B > R)');

  assert.ok(luxToThreeIntensity(82000) > luxToThreeIntensity(22000), 'Higher lux must yield stronger light');
  assert.equal(luxToThreeIntensity(0), 0);
  assert.ok(lumensToPointIntensity(1850) > 10, '1850lm brazier must produce visible candela output');
});

test('Volumetric Mie scattering favors forward scatter and distance-clamped fog stays zero near camera', () => {
  const forward = henyeyGreensteinMie(0.95, 0.72);
  const side = henyeyGreensteinMie(0.0, 0.72);
  const back = henyeyGreensteinMie(-0.9, 0.72);
  assert.ok(forward > side * 4 && side > back, 'Mie scattering must strongly favor forward god-ray direction');

  // Near-camera zone (< 8m) must remain strictly zero to preserve silhouette readability
  assert.equal(computeNearClampedFogDensity(3.0, 0.01, 8.0, 68.0), 0);
  assert.equal(computeNearClampedFogDensity(8.0, 0.01, 8.0, 68.0), 0);

  const midFog = computeNearClampedFogDensity(30.0, 0.01, 8.0, 68.0);
  const farFog = computeNearClampedFogDensity(68.0, 0.01, 8.0, 68.0);
  const beyondClamp = computeNearClampedFogDensity(140.0, 0.01, 8.0, 68.0);
  assert.ok(midFog > 0 && farFog > midFog, 'Fog must ramp smoothly across mid-range distances');
  assert.equal(farFog, beyondClamp, 'Fog must clamp cleanly beyond farClampDist');
});

test('Low graphics preset cleanly disables heavy GPU passes while preserving tone mapping & lighting mode', () => {
  const custom = { ...DEFAULT_GRAPHICS, toneMapping: 'ACES' as const, lightingMode: 'lunar-dusk' as const };
  const low = applyGraphicsPreset(custom, 'low');
  assert.equal(low.preset, 'low');
  assert.equal(low.volumetricFog, false);
  assert.equal(low.bloom, false);
  assert.equal(low.motionBlur, false);
  assert.equal(low.ambientOcclusion, false);
  assert.equal(low.wetReflections, false);
  assert.equal(low.gpuParticles, false);
  assert.equal(low.toneMapping, 'ACES');
  assert.equal(low.lightingMode, 'lunar-dusk');
});

test('VHS 540p downsampling preserves aspect ratio and leaves native resolution untouched when disabled', () => {
  const native = computeVhsRenderResolution(1440, 900, false);
  assert.equal(native.width, 1440);
  assert.equal(native.height, 900);

  const down = computeVhsRenderResolution(1440, 900, true);
  assert.equal(down.height, 540);
  assert.equal(down.width, 864);
});

test('Void-floor parkour geometry (hasFloorPlane: false) lets player fall below y=0 into the chasm', () => {
  const voidArena: ArenaGeometry = {
    boundsHalfSize: 60,
    hasFloorPlane: false,
    wallRunnableBounds: false,
    boxes: [],
    ramps: [],
    poles: [],
    launchPads: [],
  };
  const state = createInitialPlayerState({ x: 0, y: 1.0, z: 0 }, 0);
  state.grounded = false;
  for (let i = 0; i < 40; i++) {
    stepPlayerPhysics(state, EMPTY_INPUT, voidArena, 0.025);
  }
  assert.ok(state.position.y < -4.0, `Expected player to fall into void, got y=${state.position.y}`);
  assert.equal(state.grounded, false);
});

test('Parkour formatting outputs exact MM:SS.mmm timestamps and signed split deltas', () => {
  assert.equal(formatRunTime(0), '00:00.000');
  assert.equal(formatRunTime(75432), '01:15.432');
  assert.equal(formatSplitDelta(-340), '-0.34s');
  assert.equal(formatSplitDelta(150), '+0.15s');
});

test('ParkourRunController tracks Start Gate exit, 4 splits, PB deltas, 50ms ghost recording, and interpolation', () => {
  const ctrl = new ParkourRunController(null);
  ctrl.setModes(false, true);

  // Standing behind Start Gate -> timer must not start
  const r0 = ctrl.step({ x: 0, y: 8, z: PARKOUR_START_GATE_Z + 2 }, 0, 0, 0.1);
  assert.equal(r0.started, false);
  assert.equal(ctrl.getRunState(), 'ready');

  // Cross Start Gate -> starts timer
  const rStart = ctrl.step({ x: 0, y: 8, z: PARKOUR_START_GATE_Z - 0.5 }, 0, 12, 0.05);
  assert.equal(rStart.started, true);
  assert.equal(ctrl.getRunState(), 'running');

  // Cross all 4 checkpoints & finish gate on first run (sets PB + ghost)
  for (const cp of PARKOUR_CHECKPOINTS) {
    ctrl.step({ x: 0, y: cp.minY + 1, z: cp.triggerZ + 1 }, 0, 15, 0.5);
    const rCp = ctrl.step({ x: 0, y: cp.minY + 1, z: cp.triggerZ - 0.5 }, 0, 18, 0.5);
    assert.ok(rCp.checkpointReached, `Expected checkpoint ${cp.index} to trigger`);
    assert.equal(rCp.checkpointReached.deltaMs, null, 'First run without prior PB should have null delta');
  }

  const rFin = ctrl.step({ x: 0, y: 14.2, z: PARKOUR_FINISH_GATE_Z - 0.5 }, 0, 20, 0.5);
  assert.equal(rFin.finished, true);
  assert.equal(rFin.isNewRecord, true);
  const pb = ctrl.getPb();
  assert.ok(pb && pb.ghost.length >= 2, 'PB must record ghost keyframes');

  // Verify ghost midpoint interpolation
  const midGhost = sampleGhostAt(
    [
      { t: 0, x: 0, y: 8, z: 6, yaw: 0 },
      { t: 100, x: 2, y: 4, z: -4, yaw: 1 },
    ],
    50
  );
  assert.ok(midGhost);
  assert.equal(midGhost.x, 1);
  assert.equal(midGhost.y, 6);
  assert.equal(midGhost.z, 1);

  // Second run faster to CP1 -> negative (green) split delta!
  ctrl.reset();
  ctrl.step({ x: 0, y: 8, z: PARKOUR_START_GATE_Z - 0.5 }, 0, 15, 0.05);
  const rFastCp1 = ctrl.step(
    { x: 0, y: PARKOUR_CHECKPOINTS[0].minY + 1, z: PARKOUR_CHECKPOINTS[0].triggerZ - 0.5 },
    0,
    22,
    0.4
  );
  assert.ok(rFastCp1.checkpointReached && rFastCp1.checkpointReached.deltaMs !== null);
  assert.ok(
    rFastCp1.checkpointReached.deltaMs < 0,
    `Expected ahead-of-PB negative delta, got ${rFastCp1.checkpointReached.deltaMs}`
  );
});

test('ParkourRunController Run Mode resets to Start Gate on void fall while Practice Mode respawns at last checkpoint', () => {
  const ctrl = new ParkourRunController(null);
  ctrl.setModes(false, false); // Official Run Mode
  ctrl.step({ x: 0, y: 8, z: PARKOUR_START_GATE_Z - 0.5 }, 0, 12, 0.05);
  ctrl.step({ x: 0, y: 2.5, z: PARKOUR_CHECKPOINTS[0].triggerZ - 0.5 }, 0, 14, 0.5);

  const oobRun = ctrl.step({ x: 0, y: PARKOUR_VOID_KILL_Y - 1, z: -45 }, 0, 10, 0.05);
  assert.ok(oobRun.outOfBoundsRespawn);
  assert.equal(oobRun.outOfBoundsRespawn.fullReset, true);
  assert.deepEqual(oobRun.outOfBoundsRespawn.pos, PARKOUR_START_SPAWN);
  assert.equal(ctrl.getRunState(), 'ready');

  // Practice Mode preserves checkpoint & timer
  ctrl.setModes(true, false);
  ctrl.step({ x: 0, y: 8, z: PARKOUR_START_GATE_Z - 0.5 }, 0, 12, 0.05);
  ctrl.step({ x: 0, y: 2.5, z: PARKOUR_CHECKPOINTS[0].triggerZ - 0.5 }, 0, 14, 0.5);
  const oobPrac = ctrl.step({ x: 0, y: PARKOUR_VOID_KILL_Y - 1, z: -45 }, 0, 10, 0.05);
  assert.ok(oobPrac.outOfBoundsRespawn);
  assert.equal(oobPrac.outOfBoundsRespawn.fullReset, false);
  assert.deepEqual(oobPrac.outOfBoundsRespawn.pos, PARKOUR_CHECKPOINTS[0].respawnPos);
  assert.equal(ctrl.getRunState(), 'running');
});

test('Breakcore sequencer computes 178 BPM 16th-note duration and generates chopped Amen patterns & 1/64 drill fills', () => {
  const stepSec = stepDurationSec(BREAKCORE_BPM);
  assert.ok(stepSec > 0.08 && stepSec < 0.09, `Expected ~0.084s 16th step at 178 BPM, got ${stepSec}`);

  // Bar 0 downbeat triggers kick, Reese bass, and 5-note Dm9 jungle pad chord
  const downbeat = getBreakcoreStepEvents(0, 0, 0.8);
  assert.ok(downbeat.kick >= 0.9);
  assert.ok(downbeat.bassFreq !== null && downbeat.bassFreq > 40);
  assert.ok(Array.isArray(downbeat.padChord) && downbeat.padChord.length === 5);

  // Bar 7 (8th bar turnaround) steps 12..15 trigger high-speed 1/64 snare drill rolls (4 subdivisions)
  const drillFill = getBreakcoreStepEvents(7, 14, 0.85);
  assert.ok(drillFill.snare > 0.8);
  assert.equal(drillFill.snareSubdivisions, 4, 'Bar 8 turnaround must fire 1/64 drill-snare retriggers');
  assert.ok(drillFill.snarePitch > 1.1, 'Rising snare pitch during turnaround fill');
});

test('Sliding downhill on a ramp accelerates player speed continuously while staying grounded', () => {
  const rampArena: ArenaGeometry = {
    boundsHalfSize: 60,
    boxes: [],
    ramps: [
      { id: 'down-chute', minX: -6, maxX: 6, minZ: -30, maxZ: 6, baseY: 2, topY: 12, riseDir: '+z' },
    ],
    poles: [],
    launchPads: [],
  };
  const state = createInitialPlayerState({ x: 0, y: 11.72, z: 5.0 }, 0);
  state.grounded = true;
  state.velocity = { x: 0, y: 0, z: -8.0 };

  // Enter slide at top of ramp
  stepPlayerPhysics(
    state,
    { ...EMPTY_INPUT, forward: 1, crouchHeld: true, crouchJustPressed: true },
    rampArena,
    0.016
  );
  assert.equal(state.isSliding, true);
  const initialSlideSpeed = horizontalSpeed(state.velocity);

  // Slide down the ramp for 0.8s (50 frames)
  for (let i = 0; i < 50; i++) {
    stepPlayerPhysics(
      state,
      { ...EMPTY_INPUT, forward: 1, crouchHeld: true },
      rampArena,
      0.016
    );
    assert.equal(state.grounded, true, `Player detached from ramp on frame ${i}`);
    assert.equal(state.isSliding, true, `Slide cancelled prematurely on frame ${i}`);
  }

  const endSlideSpeed = horizontalSpeed(state.velocity);
  assert.ok(
    endSlideSpeed > initialSlideSpeed + 5.0,
    `Expected downhill slide speed (${endSlideSpeed.toFixed(2)}) to gain > 5 m/s over start (${initialSlideSpeed.toFixed(2)})`
  );
});

test('Extended Brutalist Run parkour course spans ~700m+ with 10 sequential checkpoints for a ~1 minute run', () => {
  const courseLengthMeters = PARKOUR_START_GATE_Z - PARKOUR_FINISH_GATE_Z;
  assert.ok(courseLengthMeters >= 680, `Expected course >= 680m for ~1 min run, got ${courseLengthMeters}m`);
  assert.equal(PARKOUR_CHECKPOINTS.length, 10);
  for (let i = 1; i < PARKOUR_CHECKPOINTS.length; i++) {
    assert.ok(
      PARKOUR_CHECKPOINTS[i].triggerZ < PARKOUR_CHECKPOINTS[i - 1].triggerZ,
      'Checkpoints must progress strictly forward along -Z'
    );
  }
});

test('Raw Mouse Input delta filter drops pointer-lock acquisition spikes while preserving fast high-DPI flicks', () => {
  // Acquisition jump guard (< 45ms after lock)
  assert.equal(filterRawMouseDelta(12, -4, true, 15), null);
  // Standard crisp aim packet
  assert.deepEqual(filterRawMouseDelta(42, -18, true, 120), { dx: 42, dy: -18 });
  // Fast 180-deg high-DPI flick (550 counts) preserved in Raw Input mode
  assert.deepEqual(filterRawMouseDelta(550, 10, true, 120), { dx: 550, dy: 10 });
  // Corrupt browser bug spike (> 900) rejected
  assert.equal(filterRawMouseDelta(1400, 0, true, 120), null);
});

test('Directional Speed Poles follow 3D look pitch to climb steeply upward and chain onto elevated Section 3 catwalk', () => {
  const levelState = createInitialPlayerState({ x: 0, y: 3.0, z: 2.0 }, 0);
  levelState.grounded = false;
  levelState.pitch = 0;
  levelState.velocity = { x: 0, y: 0, z: -12 };
  stepPlayerPhysics(levelState, { ...EMPTY_INPUT, interactJustPressed: true }, TEST_ARENA, 0.016);

  const upState = createInitialPlayerState({ x: 0, y: 3.0, z: 2.0 }, 0);
  upState.grounded = false;
  upState.pitch = (38 * Math.PI) / 180; // Looking 38 deg upward
  upState.velocity = { x: 0, y: 0, z: -12 };
  stepPlayerPhysics(upState, { ...EMPTY_INPUT, interactJustPressed: true }, TEST_ARENA, 0.016);

  assert.ok(
    upState.velocity.y > levelState.velocity.y + 6.0,
    `Expected upward aim pole launch (${upState.velocity.y.toFixed(2)}) to beat level launch (${levelState.velocity.y.toFixed(2)}) by > 6 m/s`
  );

  // Verify Section 3 parkour pole chain climbs from pole-1 -> pole-2 -> lands cleanly on y=12.0 catwalk!
  const s3Arena: ArenaGeometry = {
    boundsHalfSize: 200,
    hasFloorPlane: false,
    wallRunnableBounds: false,
    boxes: [
      { id: 'pk-s3-catwalk', minX: -5.5, maxX: 5.5, minY: 9.8, maxY: 12.0, minZ: -124.5, maxZ: -113.0 },
    ],
    ramps: [],
    poles: [
      { id: 'pk-pole-1', x: -2.2, y: 4.4, z: -96.0, height: 6.8, radius: 0.34 },
      { id: 'pk-pole-2', x: 2.2, y: 8.0, z: -106.0, height: 6.8, radius: 0.34 },
    ],
    launchPads: [],
  };

  // Start airborne approaching pole-1 aiming upward toward pole-2 -> catwalk
  const runner = createInitialPlayerState({ x: -1.8, y: 6.0, z: -95.5 }, 0);
  runner.grounded = false;
  runner.velocity = { x: 0, y: 2.0, z: -12.0 };

  let landedOnCatwalk = false;
  for (let frame = 0; frame < 150; frame++) {
    let tx = 0;
    let ty = 12.8;
    let tz = -118.5;
    let triggerPole = false;
    if (runner.position.z > -101.0) {
      tx = 2.2;
      ty = 11.2;
      tz = -106.0;
      triggerPole = true;
    } else if (runner.position.z > -110.5) {
      tx = 0.0;
      ty = 12.6;
      tz = -118.5;
      triggerPole = true;
    }
    const dx = tx - runner.position.x;
    const dy = ty - (runner.position.y + 1.4);
    const dz = tz - runner.position.z;
    runner.yaw = Math.atan2(-dx, -dz);
    runner.pitch = Math.atan2(dy, Math.hypot(dx, dz));

    stepPlayerPhysics(
      runner,
      { ...EMPTY_INPUT, forward: runner.position.z > -116.0 ? 1 : 0, interactJustPressed: triggerPole },
      s3Arena,
      0.016
    );

    if (runner.grounded && runner.position.y >= 11.9 && runner.position.z <= -113.0 && runner.position.z >= -124.5) {
      landedOnCatwalk = true;
      break;
    }
  }
  assert.equal(
    landedOnCatwalk,
    true,
    `Expected directional Speed Pole chain to land cleanly on y=12.0 catwalk (ended at y=${runner.position.y.toFixed(2)}, z=${runner.position.z.toFixed(2)})`
  );
});

test('Dash input buffer triggers reliably when Shift is pressed slightly before cooldown expires', () => {
  const state = createInitialPlayerState({ x: 0, y: 0, z: 0 }, 0);
  state.dashCooldown = 0.06;

  const evEarly = stepPlayerPhysics(
    state,
    { ...EMPTY_INPUT, forward: 1, dashJustPressed: true },
    TEST_ARENA,
    0.016
  );
  assert.equal(evEarly.dashed, false);
  assert.ok(state.dashBufferTimer > 0.1, 'Dash buffer timer should be primed');

  let fired = false;
  for (let i = 0; i < 5; i++) {
    const ev = stepPlayerPhysics(state, { ...EMPTY_INPUT, forward: 1 }, TEST_ARENA, 0.016);
    if (ev.dashed) {
      fired = true;
      break;
    }
  }
  assert.equal(fired, true, 'Buffered Dash press must fire automatically once cooldown expires');
  assert.ok(
    horizontalSpeed(state.velocity) >= PHYSICS.DASH_SPEED - 0.2,
    `Expected speed >= ${PHYSICS.DASH_SPEED}, got ${horizontalSpeed(state.velocity)}`
  );
});

test('Dashing while wall-running boosts along the wall tangent and does not knock the player off the wall', () => {
  const wallArena: ArenaGeometry = {
    boundsHalfSize: 60,
    hasFloorPlane: false,
    wallRunnableBounds: false,
    boxes: [
      { id: 'wr-slab', minX: 2.5, maxX: 4.5, minY: 0, maxY: 12, minZ: -60, maxZ: 10, wallRunnable: true },
    ],
    ramps: [],
    poles: [],
    launchPads: [],
  };

  const state = createInitialPlayerState({ x: 1.9, y: 5.0, z: 0 }, 0);
  state.grounded = false;
  state.velocity = { x: 0, y: 0, z: -11.0 };

  stepPlayerPhysics(state, { ...EMPTY_INPUT, forward: 1 }, wallArena, 0.016);
  assert.equal(state.isWallRunning, true, 'Player should attach to right wall slab');

  state.yaw = (28 * Math.PI) / 180;
  const dashEv = stepPlayerPhysics(
    state,
    { ...EMPTY_INPUT, forward: 1, dashJustPressed: true },
    wallArena,
    0.016
  );
  assert.equal(dashEv.dashed, true, 'Dash must register while wall-running');
  assert.equal(state.isWallRunning, true, 'Player must remain attached to wall on Dash frame');
  assert.ok(
    Math.abs(state.velocity.z) >= PHYSICS.DASH_SPEED - 0.5,
    `Expected high tangent velocity along wall (-Z), got vz=${state.velocity.z.toFixed(2)}`
  );

  for (let i = 0; i < 20; i++) {
    stepPlayerPhysics(state, { ...EMPTY_INPUT, forward: 1 }, wallArena, 0.016);
    assert.equal(state.isWallRunning, true, `Player unexpectedly fell off the wall on frame ${i + 1}`);
  }
  assert.ok(state.position.y > 4.0, `Player should maintain elevation on wall-dash, got y=${state.position.y.toFixed(2)}`);
});

test('Jumping out of a slide while holding crouch chains seamlessly into another slide on touchdown', () => {
  const flatArena: ArenaGeometry = {
    boundsHalfSize: 80,
    boxes: [],
    ramps: [],
    poles: [],
    launchPads: [],
  };
  const state = createInitialPlayerState({ x: 0, y: 0, z: 30 }, 0);
  state.grounded = true;
  state.velocity = { x: 0, y: 0, z: -10.0 };

  // Enter first slide
  stepPlayerPhysics(state, { ...EMPTY_INPUT, forward: 1, crouchHeld: true, crouchJustPressed: true }, flatArena, 0.016);
  assert.equal(state.isSliding, true, 'Initial slide must start');
  const firstSlideSpeed = horizontalSpeed(state.velocity);

  // Jump out of the slide while STILL holding crouch
  const jumpEv = stepPlayerPhysics(
    state,
    { ...EMPTY_INPUT, forward: 1, crouchHeld: true, jumpHeld: true, jumpJustPressed: true },
    flatArena,
    0.016
  );
  assert.equal(jumpEv.jumped, true, 'Must jump cleanly out of slide');
  assert.equal(state.grounded, false);

  // Fly through the air holding crouch until touchdown
  let reEnteredSlide = false;
  let landingSpeed = 0;
  for (let i = 0; i < 80; i++) {
    const ev = stepPlayerPhysics(state, { ...EMPTY_INPUT, forward: 1, crouchHeld: true }, flatArena, 0.016);
    if (state.grounded) {
      reEnteredSlide = state.isSliding && ev.slideStarted;
      landingSpeed = horizontalSpeed(state.velocity);
      break;
    }
  }
  assert.equal(reEnteredSlide, true, 'Landing while holding crouch after a slide-jump must immediately chain into a new slide');
  assert.ok(
    landingSpeed >= firstSlideSpeed - 0.5,
    `Expected slide-jump chain to preserve momentum (${landingSpeed.toFixed(2)} vs ${firstSlideSpeed.toFixed(2)})`
  );
});

test('Holding crouch/slide mid-air and hitting the ground preserves high incoming momentum without ground-friction braking', () => {
  const flatArena: ArenaGeometry = {
    boundsHalfSize: 80,
    boxes: [],
    ramps: [],
    poles: [],
    launchPads: [],
  };
  const state = createInitialPlayerState({ x: 0, y: 2.5, z: 30 }, 0);
  state.grounded = false;
  state.velocity = { x: 0, y: -3.0, z: -22.0 }; // High air speed (e.g. post-dash / wall-kick)

  // Hold crouch while airborne, descend and hit the ground, then slide 5 frames
  let touchedDown = false;
  for (let i = 0; i < 40; i++) {
    stepPlayerPhysics(state, { ...EMPTY_INPUT, forward: 1, crouchHeld: true }, flatArena, 0.016);
    if (state.grounded) {
      touchedDown = true;
      break;
    }
  }
  assert.equal(touchedDown, true, 'Player should land on floor');
  assert.equal(state.isSliding, true, 'Mid-air crouch touchdown must immediately transition into active slide');
  const speedAtTouchdown = horizontalSpeed(state.velocity);
  assert.ok(
    speedAtTouchdown >= 21.5,
    `Expected full 22 m/s air momentum preserved on touchdown, got ${speedAtTouchdown.toFixed(2)}`
  );

  // Step 5 frames after landing: low slide friction must NOT brake player like crouch-walk
  for (let i = 0; i < 5; i++) {
    stepPlayerPhysics(state, { ...EMPTY_INPUT, forward: 1, crouchHeld: true }, flatArena, 0.016);
  }
  const postLandSpeed = horizontalSpeed(state.velocity);
  assert.equal(state.isSliding, true, 'Player should stay sliding across post-landing frames');
  assert.ok(
    postLandSpeed >= 20.0,
    `Expected momentum preserved after touchdown slide (>20 m/s), got ${postLandSpeed.toFixed(2)}`
  );
});

test('Add-On 2: Concrete Static (184 BPM) and Liminal Overpass (146 BPM) procedural tracks & Auto-Shuffle', () => {
  assert.equal(MUSIC_TRACKS.length, 3);
  const cs = MUSIC_TRACKS.find((t) => t.id === 'concrete-static');
  const lo = MUSIC_TRACKS.find((t) => t.id === 'liminal-overpass');
  assert.ok(cs && cs.bpm >= 178 && cs.bpm <= 185, 'Concrete Static must be 178-185 BPM');
  assert.ok(lo && lo.bpm >= 140 && lo.bpm <= 150, 'Liminal Overpass must be 140-150 BPM');

  // Concrete Static: frantic chopped Amen micro-slices, 1/64 stutter rolls & bitcrushed tails
  const csDownbeat = getConcreteStaticStepEvents(0, 0, 0.9);
  assert.ok(csDownbeat.kick >= 0.95);
  assert.ok(csDownbeat.bassFreq !== null && csDownbeat.bassFreq > 40);
  assert.ok((csDownbeat.bitcrushMix ?? 0) > 0.5, 'Concrete Static must engage bitcrushed percussion tails');
  const csGlitchRoll = getConcreteStaticStepEvents(7, 14, 0.9);
  assert.ok(csGlitchRoll.snareSubdivisions >= 4, 'Concrete Static bar-8 glitch roll must fire 1/64 stutters');
  assert.ok(csGlitchRoll.snarePitch > 1.15, 'Concrete Static glitch roll must pitch-shift upward');

  // Liminal Overpass: VHS Rhodes chords, dream arps, and softer filtered liquid breaks
  const loDownbeat = getLiminalOverpassStepEvents(0, 0, 0.3);
  assert.ok(loDownbeat.rhodesChord && loDownbeat.rhodesChord.length >= 4, 'Liminal Overpass must trigger Rhodes/bell chords');
  assert.equal(loDownbeat.softBreaks, true, 'Liminal Overpass must use softer filtered liquid breaks');
  let arpCount = 0;
  for (let s = 0; s < 16; s++) {
    if ((getLiminalOverpassStepEvents(0, s, 0.3).arpNote ?? null) !== null) arpCount++;
  }
  assert.ok(arpCount >= 4, 'Liminal Overpass must generate melancholic synth arpeggios');

  // Auto-shuffle context awareness
  assert.equal(pickNextAutoShuffleTrack('concrete-static', true), 'liminal-overpass');
  const nextCombat = pickNextAutoShuffleTrack('liminal-overpass', false);
  assert.notEqual(nextCombat, 'liminal-overpass');
});

test('Add-On 1: Megastructure Complex arena geometry (124m scale, 35m+ verticality, underpass slide tunnels, distant spawns)', () => {
  const geo = buildMegastructureComplexGeometry();
  assert.ok(geo.boundsHalfSize >= 60, `Expected >= 120m arena footprint, got ${geo.boundsHalfSize * 2}m`);
  assert.equal(DUEL_ARENA_HALF_SIZE, geo.boundsHalfSize);

  const maxY = Math.max(...geo.boxes.map((b) => b.maxY));
  assert.ok(maxY >= 34, `Expected towering >= 34m verticality, got ${maxY}m`);

  const wallRunnableCount = geo.boxes.filter((b) => b.wallRunnable).length;
  assert.ok(wallRunnableCount >= 8, `Expected >= 8 perimeter wall-runnable highways, got ${wallRunnableCount}`);
  assert.ok(geo.poles.length >= 10, `Expected >= 10 kinetic speed poles, got ${geo.poles.length}`);
  assert.ok(geo.launchPads.length >= 6, `Expected >= 6 launch pads, got ${geo.launchPads.length}`);

  // Verify underpass subfloor and slide-clearance lintels (1.35m clearance > CROUCH_HEIGHT, < STAND_HEIGHT)
  const subfloor = geo.boxes.find((b) => b.id === 'mc-subfloor');
  assert.ok(subfloor && subfloor.maxY < -3.5, 'Underpass sub-floor must sit cleanly beneath main deck');
  const lintels = geo.boxes.filter((b) => b.id.startsWith('mc-lintel-'));
  assert.equal(lintels.length, 4);
  for (const lintel of lintels) {
    const clearance = lintel.minY - subfloor!.maxY;
    assert.ok(
      clearance > PHYSICS.CROUCH_HEIGHT + 0.2 && clearance < PHYSICS.STAND_HEIGHT,
      `Underpass slide lintel clearance (${clearance.toFixed(2)}m) must allow sliding under but block standing`
    );
  }

  // Verify >= 8 spawns and maximum-distance spawn pairing with sector swap on alternating rounds
  assert.ok(DUEL_SPAWN_POINTS.length >= 8, `Expected >= 8 duel spawns, got ${DUEL_SPAWN_POINTS.length}`);
  for (let round = 1; round <= 10; round++) {
    const { hostSpawn, clientSpawn, distance } = pickDistantSpawnPair(round);
    assert.ok(distance >= 85, `Round ${round} spawns must be >= 85m apart, got ${distance.toFixed(1)}m`);
    assert.notEqual(hostSpawn.sector, clientSpawn.sector, 'Host and Client must spawn in opposing sectors');
  }
  // Sectors swap after cycling the 5 opposing pairs (round 1 vs round 6)
  const r1 = pickDistantSpawnPair(1);
  const r6 = pickDistantSpawnPair(6);
  assert.notEqual(r1.hostSpawn.sector, r6.hostSpawn.sector, 'Sectors must swap between pair cycles');
});

test('Add-On 1: SnapshotInterpolator smoothly blends 30Hz movement, wraps yaw across +/-PI, and clamps extrapolation', () => {
  const interp = new SnapshotInterpolator(80, 90);
  interp.push({
    ts: 1000,
    x: 0,
    y: 0,
    z: 0,
    vx: 20,
    vy: 0,
    vz: 0,
    yaw: Math.PI - 0.1,
    pitch: 0,
    capsuleHeight: 1.8,
    leanDir: 0,
    isSliding: false,
    isWallRunning: false,
    wallSide: 0,
    weapon: 'revolver',
  });
  interp.push({
    ts: 1040,
    x: 10,
    y: 2,
    z: -4,
    vx: 20,
    vy: 0,
    vz: 0,
    yaw: -Math.PI + 0.1,
    pitch: 0.2,
    capsuleHeight: 0.95,
    leanDir: 1,
    isSliding: true,
    isWallRunning: false,
    wallSide: 0,
    weapon: 'railgun',
  });

  // Sample at renderTs = 1020 (nowMs = 1100 with 80ms delay) -> exact midpoint
  const mid = interp.sample(1100);
  assert.ok(mid);
  assert.ok(Math.abs(mid.x - 5) < 1e-4, `Expected midpoint x=5, got ${mid.x}`);
  assert.ok(Math.abs(mid.y - 1) < 1e-4);
  assert.ok(Math.abs(mid.z - -2) < 1e-4);
  // Shortest-path angle wrap between +PI-0.1 and -PI+0.1 passes through +/-PI (NOT 0!)
  assert.ok(Math.abs(Math.abs(mid.yaw) - Math.PI) < 0.05, `Yaw wrap failed: got ${mid.yaw}`);
  assert.ok(Math.abs(lerpAngle(Math.PI - 0.1, -Math.PI + 0.1, 0.5) - Math.PI) < 0.05);

  // Bounded velocity extrapolation clamped to maxExtrapMs (90ms)
  const extrap = interp.sample(1500);
  assert.ok(extrap);
  assert.ok(
    Math.abs(extrap.x - (10 + 20 * 0.09)) < 1e-4,
    `Expected bounded 90ms extrapolation x=11.8, got ${extrap.x}`
  );

  // Hitzone damage multipliers: Head 2.0x, Torso 1.0x, Limb 0.85x
  assert.equal(computeDuelZoneDamage(50, 'head'), 100);
  assert.equal(computeDuelZoneDamage(50, 'torso'), 50);
  assert.equal(computeDuelZoneDamage(50, 'limb'), 43);
});

test('Regression: Ramp sides & tall back walls are 100% solid (never walk through ramps from back or side)', () => {
  const duelGeo = buildMegastructureComplexGeometry();
  // mc-atrium-ramp-nw: minX=-27, maxX=-18, minZ=-25, maxZ=-12, baseY=0, topY=7.4, riseDir='+z'
  // 1. Approach tall back face (z=-12, height=7.4m) moving toward -Z from z=-10.5
  const backState = createInitialPlayerState({ x: -22.5, y: 0, z: -10.5 }, 0);
  backState.velocity = { x: 0, y: 0, z: -12 };
  for (let i = 0; i < 40; i++) {
    stepPlayerPhysics(backState, { ...EMPTY_INPUT, forward: 1 }, duelGeo, 1 / 60);
  }
  assert.ok(
    backState.position.z >= -12 + PHYSICS.PLAYER_RADIUS - 0.02,
    `Player walked through tall back wall of ramp! z=${backState.position.z.toFixed(3)}`
  );

  // 2. Approach tall left side wall (x=-27, at z=-15 where surfaceY=5.7m) moving toward +X from x=-29
  const sideState = createInitialPlayerState({ x: -29, y: 0, z: -15 }, -Math.PI / 2);
  sideState.velocity = { x: 12, y: 0, z: 0 };
  for (let i = 0; i < 40; i++) {
    stepPlayerPhysics(sideState, { ...EMPTY_INPUT, forward: 1 }, duelGeo, 1 / 60);
  }
  assert.ok(
    sideState.position.x <= -27 - PHYSICS.PLAYER_RADIUS + 0.02,
    `Player walked through solid side wall of ramp! x=${sideState.position.x.toFixed(3)}`
  );
});

test('Regression: High-speed dash & bunny-hop up steep Megastructure ramps climbs smoothly without clipping through', () => {
  const duelGeo = buildMegastructureComplexGeometry();
  // mc-atrium-ramp-nw rises along +Z from z=-25 (y=0) to z=-12 (y=7.4)
  // Test at coarse 20fps dt=0.05 with a real Dash onto the ramp AND a mid-climb bunny-hop!
  const state = createInitialPlayerState({ x: -22.5, y: 0, z: -26.0 }, Math.PI); // yaw=PI faces +Z
  let maxYReached = 0;
  for (let i = 0; i < 40; i++) {
    const dashNow = i === 0;
    const jumpNow = i === 4;
    stepPlayerPhysics(
      state,
      { ...EMPTY_INPUT, forward: 1, dashJustPressed: dashNow, jumpJustPressed: jumpNow, jumpHeld: jumpNow },
      duelGeo,
      0.05
    );
    if (state.position.y > maxYReached) maxYReached = state.position.y;
    // Never fall beneath the ramp surface while inside its XZ footprint
    if (state.position.z >= -25 && state.position.z <= -12) {
      const expectedY = ((state.position.z - -25) / 13) * 7.4;
      assert.ok(
        state.position.y >= expectedY - 0.15,
        `Clipped beneath steep ramp at step ${i}: z=${state.position.z.toFixed(2)}, y=${state.position.y.toFixed(2)} < ${expectedY.toFixed(2)}`
      );
    }
  }
  assert.ok(
    maxYReached >= 7.2,
    `Expected smooth climb to top of 7.4m atrium ramp, reached only y=${maxYReached.toFixed(2)}`
  );
});

test('Regression: Sliding down Megastructure underpass ramp stays grounded and accelerates onto y=-4.2 sub-floor', () => {
  const duelGeo = buildMegastructureComplexGeometry();
  // mc-under-ramp-n: z=-28 (y=0) down to z=-14 (y=-4.2), riseDir='-z'
  const state = createInitialPlayerState({ x: 0, y: 0, z: -29 }, Math.PI); // faces +Z downhill
  state.velocity = { x: 0, y: 0, z: 9.0 };
  for (let i = 0; i < 65; i++) {
    stepPlayerPhysics(
      state,
      { ...EMPTY_INPUT, forward: 1, crouchHeld: true, crouchJustPressed: i === 2 },
      duelGeo,
      1 / 60
    );
  }
  assert.ok(
    state.position.y <= -3.5 && state.position.y >= -4.25,
    `Expected player to slide cleanly down underpass ramp onto y=-4.2 sub-floor, got y=${state.position.y.toFixed(2)} at z=${state.position.z.toFixed(2)}`
  );
  assert.ok(
    state.peakSpeed > 15.5,
    `Expected downhill slide acceleration > 15.5 m/s, got peakSpeed=${state.peakSpeed.toFixed(2)}`
  );
});

test('Regression: Music reverb feedback network is strictly stable (spectral radius << 1.0, prevents runaway ear-blast)', () => {
  const oldBuggyRadius = computeReverbSpectralRadius(0.54, 0.48, true);
  assert.ok(oldBuggyRadius > 1.0, `Old shared-filter topology had unstable eigenvalue ${oldBuggyRadius}`);

  const fixedRadius = computeReverbSpectralRadius(REVERB_FEEDBACK_L, REVERB_FEEDBACK_R, false);
  assert.ok(
    fixedRadius < 0.45,
    `Fixed ping-pong reverb spectral radius (${fixedRadius}) must stay well below 0.45 for guaranteed decay`
  );
  assert.ok(MAX_MUSIC_GAIN <= 0.85, `MAX_MUSIC_GAIN (${MAX_MUSIC_GAIN}) must preserve safe headroom`);
});

test('Regression: Cross-origin P2P Duel Room Code generation, sanitization & deterministic PeerJS ID mapping', () => {
  const code = generateClientRoomCode(6);
  assert.equal(code.length, 6);
  assert.match(code, /^[A-Z0-9]{6}$/);

  assert.equal(sanitizeRoomCode('  k7m-9qx! '), 'K7M9QX');
  assert.equal(buildDuelPeerId(' k7m9qx '), buildDuelPeerId('K7M9QX'));
  assert.ok(buildDuelPeerId('K7M9QX').endsWith('K7M9QX'));
});

