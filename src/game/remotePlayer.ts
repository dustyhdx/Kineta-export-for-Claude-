import * as THREE from 'three';
import type { RemotePoseSnapshot } from './onlineDuelNet';
import type { HitZone, Vec3 } from './types';

/**
 * High-Contrast Brutalist Low-Poly Remote Opponent Silhouette for Online 1v1 Duel.
 * - Distinct raycastable hitboxes tagged with userData.hitZone: 'head' (2.0x) | 'torso' | 'limb'
 * - Glowing emissive visor & armor trim for razor-sharp long-range visibility through deep-fried VHS
 * - Mirrors slide crouch-height compression, Q/E lean tilt, wall-run bank, stride, and weapon muzzle
 */
export class RemoteDuelistRig {
  public readonly root: THREE.Group;
  public readonly hitboxMeshes: THREE.Mesh[] = [];

  private bodyPivot: THREE.Group;
  private upperBody: THREE.Group;
  private headGroup: THREE.Group;
  private leftLeg: THREE.Mesh;
  private rightLeg: THREE.Mesh;
  private leftArm: THREE.Mesh;
  private rightArm: THREE.Group;
  private muzzlePoint: THREE.Object3D;

  private armorMat: THREE.MeshStandardMaterial;
  private visorMat: THREE.MeshStandardMaterial;
  private trimMat: THREE.MeshStandardMaterial;
  private limbMat: THREE.MeshStandardMaterial;

  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];

  private stridePhase = 0;
  private hitFlashTimer = 0;
  private currentHeight = 1.8;
  private currentLean = 0;
  private currentRoll = 0;

  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'RemoteDuelistRig';
    this.root.visible = false;

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      this.geometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      this.materials.push(m);
      return m;
    };

    // High-contrast brutalist charcoal-slate armor + luminous crimson-amber emissive visor/trim
    this.armorMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x262c36,
        roughness: 0.42,
        metalness: 0.62,
        emissive: 0x160a0c,
        emissiveIntensity: 0.35,
      })
    );

    this.limbMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x181c23,
        roughness: 0.56,
        metalness: 0.48,
      })
    );

    this.visorMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xff3b5c,
        emissive: 0xff1e42,
        emissiveIntensity: 2.8,
        roughness: 0.15,
        metalness: 0.1,
        toneMapped: false,
      })
    );

    this.trimMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xff9a2e,
        emissive: 0xff5a1f,
        emissiveIntensity: 2.1,
        roughness: 0.2,
        metalness: 0.2,
        toneMapped: false,
      })
    );

    const registerHitbox = (mesh: THREE.Mesh, zone: HitZone): THREE.Mesh => {
      mesh.userData.isRemotePlayer = true;
      mesh.userData.hitZone = zone;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.hitboxMeshes.push(mesh);
      return mesh;
    };

    this.bodyPivot = new THREE.Group();
    this.root.add(this.bodyPivot);

    // --- LIMB HITBOXES: Articulated Legs ---
    const legGeo = trackGeo(new THREE.BoxGeometry(0.2, 0.78, 0.22));
    this.leftLeg = registerHitbox(new THREE.Mesh(legGeo, this.limbMat), 'limb');
    this.leftLeg.position.set(-0.16, 0.39, 0);
    this.bodyPivot.add(this.leftLeg);

    this.rightLeg = registerHitbox(new THREE.Mesh(legGeo, this.limbMat), 'limb');
    this.rightLeg.position.set(0.16, 0.39, 0);
    this.bodyPivot.add(this.rightLeg);

    // Knee glowing trim bars for leg motion readability at 70m+
    const kneeGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.08, 0.24));
    const lKnee = new THREE.Mesh(kneeGeo, this.trimMat);
    lKnee.position.set(0, 0.06, -0.01);
    this.leftLeg.add(lKnee);
    const rKnee = new THREE.Mesh(kneeGeo, this.trimMat);
    rKnee.position.set(0, 0.06, -0.01);
    this.rightLeg.add(rKnee);

    // --- UPPER BODY (pivots for Q/E Lean & Slide pitch) ---
    this.upperBody = new THREE.Group();
    this.upperBody.position.set(0, 0.78, 0);
    this.bodyPivot.add(this.upperBody);

    // --- TORSO HITBOX: Broad Chamfered Brutalist Chestplate ---
    const torsoMesh = registerHitbox(
      new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.54, 0.64, 0.32)), this.armorMat),
      'torso'
    );
    torsoMesh.position.set(0, 0.34, 0);
    this.upperBody.add(torsoMesh);

    // High-contrast glowing chest & shoulder trim chevron (reads through deep-fried VHS)
    const chestStrip = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.58, 0.1, 0.35)),
      this.trimMat
    );
    chestStrip.position.set(0, 0.52, 0);
    this.upperBody.add(chestStrip);

    const spineStrip = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.12, 0.46, 0.36)),
      this.visorMat
    );
    spineStrip.position.set(0, 0.32, 0);
    this.upperBody.add(spineStrip);

    // --- HEAD HITBOX (2.0x Crit): Angular Helmet + Luminous Crimson Visor ---
    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 0.82, 0);
    this.upperBody.add(this.headGroup);

    const helmetMesh = registerHitbox(
      new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.34, 0.34, 0.36)), this.armorMat),
      'head'
    );
    this.headGroup.add(helmetMesh);

    const visorBand = registerHitbox(
      new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.38, 0.13, 0.24)), this.visorMat),
      'head'
    );
    visorBand.position.set(0, 0.02, -0.1);
    this.headGroup.add(visorBand);

    // Crown beacon strip on top of helmet so headshots are unmistakable at long range
    const crownBeacon = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.1, 0.07, 0.32)),
      this.visorMat
    );
    crownBeacon.position.set(0, 0.19, 0);
    this.headGroup.add(crownBeacon);

    // --- LIMB HITBOXES: Arms + Weapon Silhouette ---
    this.leftArm = registerHitbox(
      new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.56, 0.18)), this.limbMat),
      'limb'
    );
    this.leftArm.position.set(-0.37, 0.32, -0.06);
    this.leftArm.rotation.x = 0.35;
    this.upperBody.add(this.leftArm);

    this.rightArm = new THREE.Group();
    this.rightArm.position.set(0.37, 0.44, -0.04);
    this.upperBody.add(this.rightArm);

    const rightArmMesh = registerHitbox(
      new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.52, 0.18)), this.limbMat),
      'limb'
    );
    rightArmMesh.position.set(0, -0.12, -0.12);
    rightArmMesh.rotation.x = 1.2;
    this.rightArm.add(rightArmMesh);

    const gunSilhouette = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.08, 0.11, 0.54)),
      this.armorMat
    );
    gunSilhouette.position.set(0, -0.02, -0.38);
    this.rightArm.add(gunSilhouette);

    const gunGlow = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.09, 0.03, 0.24)),
      this.trimMat
    );
    gunGlow.position.set(0, 0.04, -0.45);
    this.rightArm.add(gunGlow);

    this.muzzlePoint = new THREE.Object3D();
    this.muzzlePoint.position.set(0, 0, -0.68);
    this.rightArm.add(this.muzzlePoint);
  }

  public setVisible(v: boolean): void {
    this.root.visible = v;
  }

  public resetPose(pos: Vec3, yaw: number): void {
    this.root.visible = true;
    this.root.position.set(pos.x, pos.y, pos.z);
    this.root.rotation.y = yaw;
    this.currentHeight = 1.8;
    this.currentLean = 0;
    this.currentRoll = 0;
    this.hitFlashTimer = 0;
    this.bodyPivot.scale.set(1, 1, 1);
    this.upperBody.position.x = 0;
    this.upperBody.rotation.set(0, 0, 0);
    this.headGroup.rotation.x = 0;
    this.rightArm.rotation.x = 0;
    this.leftLeg.rotation.x = 0;
    this.rightLeg.rotation.x = 0;
  }

  public triggerHitFlash(): void {
    this.hitFlashTimer = 0.12;
  }

  public getMuzzleWorldPos(out: THREE.Vector3): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    return this.muzzlePoint.getWorldPosition(out);
  }

  /**
   * Apply interpolated remote pose snapshot (zero allocations per frame).
   */
  public applyPose(pose: RemotePoseSnapshot, dt: number): void {
    this.root.visible = true;
    this.root.position.set(pose.x, pose.y, pose.z);
    this.root.rotation.y = pose.yaw;

    // Smooth height squash (1.8m standing -> 0.9m crouch/slide)
    const expSmooth = 1 - Math.exp(-18 * dt);
    this.currentHeight += (pose.capsuleHeight - this.currentHeight) * expSmooth;
    const heightScale = Math.max(0.5, Math.min(1.0, this.currentHeight / 1.8));
    this.bodyPivot.scale.set(1, heightScale, 1);

    // Mirror Q/E lean offset + roll + wall-run tilt
    const targetLean = pose.leanDir * 0.34;
    const targetRoll = pose.leanDir !== 0
      ? -pose.leanDir * ((16 * Math.PI) / 180)
      : pose.isWallRunning
        ? pose.wallSide * ((14 * Math.PI) / 180)
        : 0;
    this.currentLean += (targetLean - this.currentLean) * expSmooth;
    this.currentRoll += (targetRoll - this.currentRoll) * expSmooth;

    this.upperBody.position.x = this.currentLean;
    this.upperBody.rotation.z = this.currentRoll;
    // Lean backward slightly during high-speed slides
    this.upperBody.rotation.x = pose.isSliding ? 0.36 : 0;

    // Head & weapon aim pitch mirroring
    this.headGroup.rotation.x = pose.pitch * 0.65;
    this.rightArm.rotation.x = pose.pitch * 0.85;

    // Dynamic leg stride animation
    const speed = Math.hypot(pose.vx, pose.vz);
    if (pose.isSliding) {
      this.leftLeg.rotation.x = -0.95;
      this.rightLeg.rotation.x = 0.55;
    } else if (speed > 1.2) {
      this.stridePhase += dt * Math.min(speed * 1.45, 16);
      const swing = Math.sin(this.stridePhase) * 0.65;
      this.leftLeg.rotation.x = swing;
      this.rightLeg.rotation.x = -swing;
    } else {
      this.leftLeg.rotation.x *= 1 - expSmooth;
      this.rightLeg.rotation.x *= 1 - expSmooth;
    }

    // Hit flash pulse feedback
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
      const k = this.hitFlashTimer / 0.12;
      this.armorMat.emissive.setRGB(0.95 * k + 0.08, 0.35 * k + 0.04, 0.35 * k + 0.05);
      this.armorMat.emissiveIntensity = 0.35 + k * 2.4;
    } else {
      this.armorMat.emissive.setHex(0x160a0c);
      this.armorMat.emissiveIntensity = 0.35;
    }
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
