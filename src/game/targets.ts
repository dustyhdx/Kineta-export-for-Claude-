import * as THREE from 'three';
import type { HitZone, ScenarioId, Vec3 } from './types';
import type { StrafatTextureSet } from './strafatTextures';

export type BotPolicy = 'strafe-skater' | 'slide-rusher' | 'high-ground-flanker';

export interface ActiveTarget {
  id: number;
  kind: 'flick-orb' | 'tracking-drone' | 'duel-bot';
  root: THREE.Group;
  hitMeshes: THREE.Mesh[];
  shadowDisc: THREE.Mesh | null;
  hp: number;
  maxHp: number;
  spawnTimeSec: number;
  firstHitTimeSec: number | null;
  hitFlashTimer: number;
  // Motion / AI state
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  phase: number;
  policy: BotPolicy;
  strafeSign: number;
  policyTimer: number;
  slideTimer: number;
  // Attack telegraph & projectile firing (duel bots)
  attackCooldown: number;
  telegraphTimer: number;
  isTelegraphing: boolean;
  // KO dissolve/knockback animation
  dying: boolean;
  deathTimer: number;
  // Visual sub-refs for animation & per-object motion blur
  ringRef?: THREE.Object3D;
  headRef?: THREE.Mesh;
  coreMat?: THREE.MeshStandardMaterial;
  motionTrail?: THREE.Mesh;
  motionTrailMat?: THREE.MeshBasicMaterial;
}

export interface EnemyBolt {
  mesh: THREE.Mesh;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  life: number;
  damage: number;
}

interface HitMeshMeta {
  targetId: number;
  zone: HitZone;
}

const FLICK_WALL_Z = -18.55;
const FLICK_X_RANGE = 8.4;
const FLICK_Y_MIN = 2.0;
const FLICK_Y_MAX = 8.4;
const FLICK_MIN_SEP = 2.25;

/**
 * Manages all scenario targets, composite 3D models, precision head/torso/limb hitboxes,
 * tracking drone trajectories, and STRAFTAT 1v1 Duel Bot AI + telegraphed combat.
 */
export class TargetManager {
  public readonly group = new THREE.Group();
  public targets: ActiveTarget[] = [];
  public bolts: EnemyBolt[] = [];
  private nextId = 1;
  private motionBlurEnabled = true;

  // Shared geometries & base materials
  private orbCoreGeo = new THREE.IcosahedronGeometry(0.42, 2);
  private orbCollarGeo = new THREE.TorusGeometry(0.46, 0.055, 8, 24);
  private orbCapGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.14, 8);
  private shadowGeo = new THREE.CircleGeometry(0.68, 20);
  private boltGeo = new THREE.SphereGeometry(0.18, 10, 10);
  private trailGeo = new THREE.CylinderGeometry(0.32, 0.06, 1.0, 8, 1, true);

  private shadowMat = new THREE.MeshBasicMaterial({
    color: 0x0b0d11,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });

  private collarMat = new THREE.MeshStandardMaterial({
    color: 0x1d2128,
    roughness: 0.42,
    metalness: 0.72,
  });

  private armorMat = new THREE.MeshStandardMaterial({
    color: 0x262b33,
    roughness: 0.58,
    metalness: 0.45,
  });

  private limbMat = new THREE.MeshStandardMaterial({
    color: 0x454c57,
    roughness: 0.74,
    metalness: 0.2,
  });

  private boltMat = new THREE.MeshBasicMaterial({ color: 0xff3b1f });

  private _tmpDir = new THREE.Vector3();
  private _tmpPos = new THREE.Vector3();
  private _upAxis = new THREE.Vector3(0, 1, 0);

  public applyStrafatTextures(textures: StrafatTextureSet): void {
    this.collarMat.color.setHex(0xbcb2b0);
    this.collarMat.map = textures.corrodedMetalMap;
    this.collarMat.normalMap = textures.corrodedMetalNormal;
    this.collarMat.normalScale.set(1.15, 1.15);
    this.collarMat.roughnessMap = textures.corrodedMetalRoughness;
    this.collarMat.roughness = 0.72;
    this.collarMat.metalness = 0.76;
    this.collarMat.needsUpdate = true;

    this.armorMat.color.setHex(0x88847a);
    this.armorMat.map = textures.chippedArmorMap;
    this.armorMat.normalMap = textures.chippedArmorNormal;
    this.armorMat.normalScale.set(1.0, 1.0);
    this.armorMat.roughnessMap = textures.chippedArmorRoughness;
    this.armorMat.roughness = 0.76;
    this.armorMat.metalness = 0.34;
    this.armorMat.needsUpdate = true;

    this.limbMat.color.setHex(0x9a938c);
    this.limbMat.map = textures.gripMap;
    this.limbMat.normalMap = textures.gripNormal;
    this.limbMat.normalScale.set(1.0, 1.0);
    this.limbMat.roughness = 0.88;
    this.limbMat.metalness = 0.16;
    this.limbMat.needsUpdate = true;
  }

  public setMotionBlurEnabled(enabled: boolean): void {
    this.motionBlurEnabled = enabled;
    for (const t of this.targets) {
      if (t.motionTrail) t.motionTrail.visible = enabled;
    }
  }

  public clear(): void {
    for (const t of this.targets) {
      this.group.remove(t.root);
      if (t.shadowDisc) this.group.remove(t.shadowDisc);
      if (t.motionTrail) this.group.remove(t.motionTrail);
      t.coreMat?.dispose();
      t.motionTrailMat?.dispose();
    }
    this.targets = [];

    for (const b of this.bolts) {
      this.group.remove(b.mesh);
    }
    this.bolts = [];
  }

  public getRaycastHitMeshes(): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (let i = 0; i < this.targets.length; i++) {
      const t = this.targets[i];
      if (t.dying) continue;
      for (let j = 0; j < t.hitMeshes.length; j++) {
        out.push(t.hitMeshes[j]);
      }
    }
    return out;
  }

  public getMetaForMesh(mesh: THREE.Object3D): HitMeshMeta | null {
    const ud = mesh.userData as Partial<HitMeshMeta>;
    if (typeof ud.targetId === 'number' && ud.zone) {
      return { targetId: ud.targetId, zone: ud.zone };
    }
    return null;
  }

  public findTarget(id: number): ActiveTarget | undefined {
    return this.targets.find((t) => t.id === id);
  }

  /** Initialize all targets for the selected scenario */
  public setupScenario(scenario: ScenarioId, nowSec: number): void {
    this.clear();
    if (scenario === 'strafe-flick') {
      // 1wall 6targets: 6 luminous targets distributed cleanly across the concrete monolith wall
      for (let i = 0; i < 6; i++) {
        this.spawnFlickOrb(nowSec);
      }
    } else if (scenario === 'volumetric-tracking') {
      // High-mobility Volumetric Tracking Ascent Drone
      this.spawnTrackingDrone(nowSec);
    } else {
      // STRAFTAT 1v1 Duel Trial: 2 agile hostile bots active concurrently (respawns continuously up to 12 kills)
      this.spawnDuelBot(nowSec, 'strafe-skater', -10, -10);
      this.spawnDuelBot(nowSec, 'slide-rusher', 10, -8);
    }
  }

  /** Spawn a single 1wall 6targets orb avoiding overlap with existing orbs */
  public spawnFlickOrb(nowSec: number): ActiveTarget {
    const id = this.nextId++;
    const pos = new THREE.Vector3(0, 4.5, FLICK_WALL_Z);
    for (let attempt = 0; attempt < 30; attempt++) {
      const cx = (Math.random() * 2 - 1) * FLICK_X_RANGE;
      const cy = FLICK_Y_MIN + Math.random() * (FLICK_Y_MAX - FLICK_Y_MIN);
      let ok = true;
      for (const other of this.targets) {
        if (other.dying) continue;
        if (Math.hypot(other.position.x - cx, other.position.y - cy) < FLICK_MIN_SEP) {
          ok = false;
          break;
        }
      }
      if (ok) {
        pos.set(cx, cy, FLICK_WALL_Z);
        break;
      }
    }

    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xff421c,
      emissive: 0xff3b14,
      emissiveIntensity: 0.95,
      roughness: 0.24,
      metalness: 0.12,
    });

    const root = new THREE.Group();
    root.position.copy(pos);

    const core = new THREE.Mesh(this.orbCoreGeo, coreMat);
    core.userData = { targetId: id, zone: 'head' } satisfies HitMeshMeta; // 1-tap crisp head/crit orb
    root.add(core);

    const collar = new THREE.Mesh(this.orbCollarGeo, this.collarMat);
    collar.rotation.x = Math.PI * 0.35;
    root.add(collar);

    const capTop = new THREE.Mesh(this.orbCapGeo, this.collarMat);
    capTop.position.y = 0.44;
    root.add(capTop);

    const capBot = new THREE.Mesh(this.orbCapGeo, this.collarMat);
    capBot.position.y = -0.44;
    root.add(capBot);

    this.group.add(root);

    const target: ActiveTarget = {
      id,
      kind: 'flick-orb',
      root,
      hitMeshes: [core],
      shadowDisc: null,
      hp: 45, // 1-tap with Revolver/Rail, 3-tap with SMG
      maxHp: 45,
      spawnTimeSec: nowSec,
      firstHitTimeSec: null,
      hitFlashTimer: 0,
      position: pos,
      velocity: new THREE.Vector3(),
      phase: Math.random() * Math.PI * 2,
      policy: 'strafe-skater',
      strafeSign: 1,
      policyTimer: 0,
      slideTimer: 0,
      attackCooldown: 99,
      telegraphTimer: 0,
      isTelegraphing: false,
      dying: false,
      deathTimer: 0,
      ringRef: collar,
      coreMat,
    };
    this.targets.push(target);
    return target;
  }

  /** Spawn composite Volumetric Tracking Hover Drone */
  public spawnTrackingDrone(nowSec: number): ActiveTarget {
    const id = this.nextId++;
    const startPos = new THREE.Vector3(0, 4.2, -6);

    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x00f0ff,
      emissive: 0x00c8ff,
      emissiveIntensity: 1.1,
      roughness: 0.2,
      metalness: 0.25,
    });

    const root = new THREE.Group();
    root.position.copy(startPos);

    // 1. Armored torso chassis (1.0x hitzone)
    const chassis = new THREE.Mesh(new THREE.OctahedronGeometry(0.68, 0), this.armorMat);
    chassis.scale.set(1.2, 0.72, 1.2);
    chassis.userData = { targetId: id, zone: 'torso' } satisfies HitMeshMeta;
    root.add(chassis);

    // 2. Luminous critical head/eye core (2.0x hitzone)
    const coreEye = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 16), coreMat);
    coreEye.position.set(0, 0.12, 0);
    coreEye.userData = { targetId: id, zone: 'head' } satisfies HitMeshMeta;
    root.add(coreEye);

    // 3. Spinning gyro stabilizer ring
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.98, 0.075, 8, 28), this.collarMat);
    ring.rotation.x = Math.PI / 2;
    root.add(ring);

    // 4. Twin thruster fins
    const finGeo = new THREE.BoxGeometry(0.18, 0.55, 0.36);
    const finL = new THREE.Mesh(finGeo, this.limbMat);
    finL.position.set(-0.92, -0.1, 0);
    finL.userData = { targetId: id, zone: 'limb' } satisfies HitMeshMeta;
    root.add(finL);

    const finR = new THREE.Mesh(finGeo, this.limbMat);
    finR.position.set(0.92, -0.1, 0);
    finR.userData = { targetId: id, zone: 'limb' } satisfies HitMeshMeta;
    root.add(finR);

    // Ground contact shadow disc
    const shadow = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(startPos.x, 0.02, startPos.z);
    this.group.add(shadow);
    this.group.add(root);

    // Per-object velocity motion-blur trail
    const motionTrailMat = new THREE.MeshBasicMaterial({
      color: 0x00e5ff,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const motionTrail = new THREE.Mesh(this.trailGeo, motionTrailMat);
    motionTrail.visible = false;
    this.group.add(motionTrail);

    const target: ActiveTarget = {
      id,
      kind: 'tracking-drone',
      root,
      hitMeshes: [coreEye, chassis, finL, finR],
      shadowDisc: shadow,
      hp: 360,
      maxHp: 360,
      spawnTimeSec: nowSec,
      firstHitTimeSec: null,
      hitFlashTimer: 0,
      position: startPos,
      velocity: new THREE.Vector3(),
      phase: Math.random() * Math.PI * 2,
      policy: 'high-ground-flanker',
      strafeSign: 1,
      policyTimer: 2.0,
      slideTimer: 0,
      attackCooldown: 99,
      telegraphTimer: 0,
      isTelegraphing: false,
      dying: false,
      deathTimer: 0,
      ringRef: ring,
      headRef: coreEye,
      coreMat,
      motionTrail,
      motionTrailMat,
    };
    this.targets.push(target);
    return target;
  }

  /** Spawn a composite humanoid STRAFTAT 1v1 Duel Bot with distinct head/torso/limb hitboxes */
  public spawnDuelBot(nowSec: number, policy?: BotPolicy, spawnX?: number, spawnZ?: number): ActiveTarget {
    const id = this.nextId++;
    const policies: BotPolicy[] = ['strafe-skater', 'slide-rusher', 'high-ground-flanker'];
    const chosenPolicy = policy ?? policies[id % policies.length];

    const sx = spawnX ?? (Math.random() > 0.5 ? 1 : -1) * (8 + Math.random() * 14);
    const sz = spawnZ ?? -12 + Math.random() * 16;
    const pos = new THREE.Vector3(sx, 0, sz);

    const coreColor =
      chosenPolicy === 'strafe-skater' ? 0xff451a : chosenPolicy === 'slide-rusher' ? 0xffb703 : 0x00e5ff;

    const coreMat = new THREE.MeshStandardMaterial({
      color: coreColor,
      emissive: coreColor,
      emissiveIntensity: 0.9,
      roughness: 0.25,
      metalness: 0.15,
    });

    // Bottom-center pivot at y = 0 so bot sits flush on concrete!
    const root = new THREE.Group();
    root.position.copy(pos);

    // Legs (0.85x limb hitzone)
    const legGeo = new THREE.BoxGeometry(0.24, 0.82, 0.24);
    const legL = new THREE.Mesh(legGeo, this.limbMat);
    legL.position.set(-0.2, 0.41, 0);
    legL.userData = { targetId: id, zone: 'limb' } satisfies HitMeshMeta;
    root.add(legL);

    const legR = new THREE.Mesh(legGeo, this.limbMat);
    legR.position.set(0.2, 0.41, 0);
    legR.userData = { targetId: id, zone: 'limb' } satisfies HitMeshMeta;
    root.add(legR);

    // Armored Brutalist Torso (1.0x torso hitzone)
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.78, 0.4), this.armorMat);
    torso.position.set(0, 1.2, 0);
    torso.userData = { targetId: id, zone: 'torso' } satisfies HitMeshMeta;
    root.add(torso);

    // Shoulder pads / Arms (0.85x limb hitzone)
    const armGeo = new THREE.BoxGeometry(0.2, 0.66, 0.22);
    const armL = new THREE.Mesh(armGeo, this.limbMat);
    armL.position.set(-0.48, 1.22, 0);
    armL.userData = { targetId: id, zone: 'limb' } satisfies HitMeshMeta;
    root.add(armL);

    const armR = new THREE.Mesh(armGeo, this.limbMat);
    armR.position.set(0.48, 1.22, 0);
    armR.userData = { targetId: id, zone: 'limb' } satisfies HitMeshMeta;
    root.add(armR);

    // Glowing Head / Visor Core (2.0x precision headshot hitzone)
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), coreMat);
    head.position.set(0, 1.84, 0);
    head.userData = { targetId: id, zone: 'head' } satisfies HitMeshMeta;
    root.add(head);

    // Backpack Kinetic Thruster Accent
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.48, 0.22), this.collarMat);
    pack.position.set(0, 1.26, -0.28);
    root.add(pack);

    const shadow = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(pos.x, 0.02, pos.z);
    this.group.add(shadow);
    this.group.add(root);

    const motionTrailMat = new THREE.MeshBasicMaterial({
      color: coreColor,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const motionTrail = new THREE.Mesh(this.trailGeo, motionTrailMat);
    motionTrail.visible = false;
    this.group.add(motionTrail);

    const target: ActiveTarget = {
      id,
      kind: 'duel-bot',
      root,
      hitMeshes: [head, torso, legL, legR, armL, armR],
      shadowDisc: shadow,
      hp: 150,
      maxHp: 150,
      spawnTimeSec: nowSec,
      firstHitTimeSec: null,
      hitFlashTimer: 0,
      position: pos,
      velocity: new THREE.Vector3(),
      phase: Math.random() * Math.PI * 2,
      policy: chosenPolicy,
      strafeSign: Math.random() > 0.5 ? 1 : -1,
      policyTimer: 1.4 + Math.random() * 1.2,
      slideTimer: 0,
      attackCooldown: 1.8 + Math.random() * 1.4,
      telegraphTimer: 0,
      isTelegraphing: false,
      dying: false,
      deathTimer: 0,
      headRef: head,
      coreMat,
      motionTrail,
      motionTrailMat,
    };
    this.targets.push(target);
    return target;
  }

  /** Apply damage to a target and return whether it was killed + TTK in ms */
  public damageTarget(
    target: ActiveTarget,
    damage: number,
    nowSec: number
  ): { killed: boolean; ttkMs: number | undefined } {
    if (target.dying) return { killed: false, ttkMs: undefined };
    if (target.firstHitTimeSec === null) {
      target.firstHitTimeSec = nowSec;
    }
    target.hp -= damage;
    target.hitFlashTimer = 0.065;

    if (target.hp <= 0) {
      target.hp = 0;
      target.dying = true;
      target.deathTimer = target.kind === 'flick-orb' ? 0.05 : 0.28;
      const ttkMs =
        target.kind === 'flick-orb'
          ? Math.round((nowSec - target.spawnTimeSec) * 1000)
          : Math.round((nowSec - target.firstHitTimeSec) * 1000);
      return { killed: true, ttkMs };
    }
    return { killed: false, ttkMs: undefined };
  }

  /**
   * Step target animations, drone splines, duel bot AI, telegraphs, and incoming enemy bolts.
   */
  public update(
    dt: number,
    nowSec: number,
    playerPos: Vec3,
    scenario: ScenarioId,
    isPlaying: boolean,
    onTelegraph: () => void,
    onPlayerHit: (damage: number) => void,
    onTargetRespawned: () => void
  ): void {
    const toRemove: number[] = [];

    for (let i = 0; i < this.targets.length; i++) {
      const t = this.targets[i];
      t.phase += dt;

      // Hit flash visual feedback (white emissive pop)
      if (t.hitFlashTimer > 0) {
        t.hitFlashTimer = Math.max(0, t.hitFlashTimer - dt);
        if (t.coreMat) {
          t.coreMat.emissiveIntensity = t.hitFlashTimer > 0 ? 3.2 : 0.95;
        }
      }

      // KO knockback & dissolve transition
      if (t.dying) {
        t.deathTimer -= dt;
        const frac = Math.max(0, t.deathTimer / 0.28);
        t.root.scale.setScalar(Math.max(0.01, frac));
        t.root.rotation.x += dt * 7;
        t.root.position.y += dt * 2.5;
        if (t.deathTimer <= 0) {
          toRemove.push(i);
        }
        continue;
      }

      if (t.kind === 'flick-orb') {
        if (t.ringRef) {
          t.ringRef.rotation.z += dt * 2.2;
          t.ringRef.rotation.y += dt * 1.4;
        }
        // Subtle crisp breathing scale
        const pulse = 1 + Math.sin(t.phase * 4.5) * 0.035;
        t.root.scale.setScalar(pulse);
      } else if (t.kind === 'tracking-drone') {
        // Volumetric 3D parkour trajectory weaving between wall-run corridors & height tiers
        const s = t.phase * 0.72;
        const tx = Math.sin(s * 1.15) * 12.8 + Math.cos(s * 2.3) * 3.0;
        const ty = 3.2 + Math.sin(s * 1.85) * 2.3 + Math.cos(s * 0.9) * 1.2;
        const tz = -3.0 + Math.cos(s * 0.85) * 11.5;

        const prevX = t.position.x;
        const prevY = t.position.y;
        const prevZ = t.position.z;
        t.position.lerp(this._tmpPos.set(tx, ty, tz), 1 - Math.exp(-5.5 * dt));
        t.root.position.copy(t.position);

        // Instantaneous velocity vector for banking + per-object motion blur streak
        const invDt = 1 / Math.max(dt, 0.001);
        const vx = (t.position.x - prevX) * invDt;
        const vy = (t.position.y - prevY) * invDt;
        const vz = (t.position.z - prevZ) * invDt;
        t.velocity.set(vx, vy, vz);
        t.root.rotation.z = THREE.MathUtils.clamp(-vx * 0.04, -0.45, 0.45);
        t.root.rotation.x = THREE.MathUtils.clamp(vz * 0.03, -0.35, 0.35);

        this.updateMotionBlurTrail(t, 0);

        if (t.ringRef) t.ringRef.rotation.z += dt * 4.8;
        if (t.shadowDisc) {
          t.shadowDisc.position.set(t.position.x, 0.02, t.position.z);
          const sScale = Math.max(0.45, 1.15 - t.position.y * 0.08);
          t.shadowDisc.scale.setScalar(sScale);
        }
      } else if (t.kind === 'duel-bot') {
        this.updateDuelBot(t, dt, playerPos, isPlaying, onTelegraph);
        this.updateMotionBlurTrail(t, 1.15);
      }
    }

    // Remove finished KO targets and respawn according to scenario rules
    for (let i = toRemove.length - 1; i >= 0; i--) {
      const idx = toRemove[i];
      const removed = this.targets[idx];
      this.group.remove(removed.root);
      if (removed.shadowDisc) this.group.remove(removed.shadowDisc);
      if (removed.motionTrail) this.group.remove(removed.motionTrail);
      removed.coreMat?.dispose();
      removed.motionTrailMat?.dispose();
      this.targets.splice(idx, 1);

      if (isPlaying) {
        if (scenario === 'strafe-flick') {
          this.spawnFlickOrb(nowSec);
          onTargetRespawned();
        } else if (scenario === 'volumetric-tracking') {
          this.spawnTrackingDrone(nowSec);
          onTargetRespawned();
        } else if (scenario === 'duel-trial') {
          this.spawnDuelBot(nowSec);
          onTargetRespawned();
        }
      }
    }

    // Update enemy plasma bolts in Duel Trial
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.life -= dt;
      b.position.addScaledVector(b.velocity, dt);
      b.mesh.position.copy(b.position);

      // Check hit against player capsule
      if (isPlaying) {
        const dx = b.position.x - playerPos.x;
        const dz = b.position.z - playerPos.z;
        const dy = b.position.y - (playerPos.y + 1.0);
        if (dx * dx + dz * dz < 0.72 * 0.72 && Math.abs(dy) < 0.95) {
          onPlayerHit(b.damage);
          this.group.remove(b.mesh);
          this.bolts.splice(i, 1);
          continue;
        }
      }

      if (b.life <= 0 || Math.abs(b.position.x) > 34 || Math.abs(b.position.z) > 34 || b.position.y < 0.1) {
        this.group.remove(b.mesh);
        this.bolts.splice(i, 1);
      }
    }
  }

  private updateDuelBot(
    bot: ActiveTarget,
    dt: number,
    playerPos: Vec3,
    isPlaying: boolean,
    onTelegraph: () => void
  ): void {
    const toPlayerX = playerPos.x - bot.position.x;
    const toPlayerZ = playerPos.z - bot.position.z;
    const dist = Math.hypot(toPlayerX, toPlayerZ) || 1;
    const dirX = toPlayerX / dist;
    const dirZ = toPlayerZ / dist;

    // Face player
    bot.root.rotation.y = Math.atan2(dirX, dirZ);

    bot.policyTimer -= dt;
    if (bot.policyTimer <= 0) {
      bot.strafeSign *= -1;
      bot.policyTimer = bot.policy === 'strafe-skater' ? 0.65 + Math.random() * 0.7 : 1.2 + Math.random() * 1.1;

      // Erratic jumps & slides per movement archetype
      if (bot.position.y <= 0.05) {
        if (bot.policy === 'strafe-skater' && Math.random() < 0.72) {
          bot.velocity.y = 7.4;
        } else if (bot.policy === 'slide-rusher' && Math.random() < 0.65) {
          bot.slideTimer = 0.65;
        } else if (bot.policy === 'high-ground-flanker' && Math.random() < 0.6) {
          bot.velocity.y = 9.4;
        }
      }
    }

    // Lateral strafe tangent
    const perpX = -dirZ * bot.strafeSign;
    const perpZ = dirX * bot.strafeSign;

    let moveX = 0;
    let moveZ = 0;
    if (bot.policy === 'strafe-skater') {
      const desiredDist = 11.5;
      const radial = dist > desiredDist ? 0.45 : dist < 6.5 ? -0.65 : 0;
      moveX = (perpX * 1.0 + dirX * radial) * 7.8;
      moveZ = (perpZ * 1.0 + dirZ * radial) * 7.8;
    } else if (bot.policy === 'slide-rusher') {
      const spd = bot.slideTimer > 0 ? 11.5 : 7.2;
      const radial = dist > 5.5 ? 0.85 : -0.35;
      moveX = (dirX * radial + perpX * 0.55) * spd;
      moveZ = (dirZ * radial + perpZ * 0.55) * spd;
    } else {
      // High-ground flanker orbits wider and leaps
      const radial = dist > 15 ? 0.55 : dist < 9 ? -0.55 : 0;
      moveX = (perpX * 1.1 + dirX * radial) * 8.4;
      moveZ = (perpZ * 1.1 + dirZ * radial) * 8.4;
    }

    bot.velocity.x += (moveX - bot.velocity.x) * (1 - Math.exp(-8 * dt));
    bot.velocity.z += (moveZ - bot.velocity.z) * (1 - Math.exp(-8 * dt));
    bot.velocity.y -= 20.0 * dt;

    bot.position.x += bot.velocity.x * dt;
    bot.position.z += bot.velocity.z * dt;
    bot.position.y += bot.velocity.y * dt;

    if (bot.position.y < 0) {
      bot.position.y = 0;
      bot.velocity.y = 0;
    }

    // Keep bots within open central courtyard bounds (avoid clipping into monolith or outer walls)
    bot.position.x = THREE.MathUtils.clamp(bot.position.x, -13.2, 13.2);
    bot.position.z = THREE.MathUtils.clamp(bot.position.z, -16.5, 20.0);

    // Visual slide crouch compression
    if (bot.slideTimer > 0) {
      bot.slideTimer -= dt;
      bot.root.scale.set(1.12, 0.58, 1.12);
    } else {
      const bob = bot.position.y <= 0.05 ? Math.abs(Math.sin(bot.phase * 10)) * 0.06 : 0;
      bot.root.scale.set(1, 1 + bob, 1);
    }

    bot.root.position.copy(bot.position);
    if (bot.shadowDisc) {
      bot.shadowDisc.position.set(bot.position.x, 0.02, bot.position.z);
    }

    // Telegraphed Combat Firing (0.45s bright flare + audio cue before launching bolt)
    if (!isPlaying) return;
    if (bot.isTelegraphing) {
      bot.telegraphTimer -= dt;
      if (bot.coreMat) {
        bot.coreMat.emissiveIntensity = 2.8 + Math.sin(bot.phase * 35) * 0.8;
      }
      if (bot.telegraphTimer <= 0) {
        bot.isTelegraphing = false;
        bot.attackCooldown = 2.0 + Math.random() * 1.4;
        if (bot.coreMat) bot.coreMat.emissiveIntensity = 0.9;
        this.fireEnemyBolt(bot, playerPos);
      }
    } else {
      bot.attackCooldown -= dt;
      if (bot.attackCooldown <= 0 && dist < 26) {
        bot.isTelegraphing = true;
        bot.telegraphTimer = 0.45;
        onTelegraph();
      }
    }
  }

  private fireEnemyBolt(bot: ActiveTarget, playerPos: Vec3): void {
    const start = new THREE.Vector3(bot.position.x, bot.position.y + 1.45, bot.position.z);
    this._tmpDir
      .set(playerPos.x - start.x, playerPos.y + 1.05 - start.y, playerPos.z - start.z)
      .normalize();

    const mesh = new THREE.Mesh(this.boltGeo, this.boltMat);
    mesh.position.copy(start);
    this.group.add(mesh);

    this.bolts.push({
      mesh,
      position: start,
      velocity: this._tmpDir.clone().multiplyScalar(21.0),
      life: 2.2,
      damage: 14,
    });
  }

  private updateMotionBlurTrail(target: ActiveTarget, centerOffsetY: number): void {
    const trail = target.motionTrail;
    const mat = target.motionTrailMat;
    if (!trail || !mat) return;
    if (!this.motionBlurEnabled || target.dying) {
      trail.visible = false;
      return;
    }
    const spd = target.velocity.length();
    if (spd < 3.0) {
      trail.visible = false;
      return;
    }
    trail.visible = true;
    const trailLen = THREE.MathUtils.clamp(spd * 0.22, 0.6, 3.2);
    this._tmpDir.copy(target.velocity).divideScalar(spd);
    trail.position.set(
      target.position.x - this._tmpDir.x * trailLen * 0.5,
      target.position.y + centerOffsetY - this._tmpDir.y * trailLen * 0.5,
      target.position.z - this._tmpDir.z * trailLen * 0.5
    );
    trail.quaternion.setFromUnitVectors(this._upAxis, this._tmpDir);
    trail.scale.set(1, trailLen, 1);
    mat.opacity = THREE.MathUtils.clamp((spd - 3.0) / 14.0, 0.06, 0.32);
  }

  public dispose(): void {
    this.clear();
    this.orbCoreGeo.dispose();
    this.orbCollarGeo.dispose();
    this.orbCapGeo.dispose();
    this.shadowGeo.dispose();
    this.boltGeo.dispose();
    this.trailGeo.dispose();
    this.shadowMat.dispose();
    this.collarMat.dispose();
    this.armorMat.dispose();
    this.limbMat.dispose();
    this.boltMat.dispose();
  }
}
