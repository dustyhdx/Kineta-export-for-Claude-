import type { HitZone, WeaponId } from './types';

export interface WeaponSpec {
  id: WeaponId;
  slot: 1 | 2 | 3;
  name: string;
  role: string;
  automatic: boolean;
  fireIntervalSec: number; // cycle time
  baseDamage: number;
  headMultiplier: number;
  limbMultiplier: number;
  spreadRad: number; // 0 for precision hitscan
  recoilPitchDeg: number; // deterministic upward camera kick
  recoilKickBack: number; // viewmodel Z kickback
  recoilStiffness: number;
  recoilDamping: number;
  beamColor: string;
  beamDurationSec: number;
  beamRadius: number;
}

export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  revolver: {
    id: 'revolver',
    slot: 1,
    name: 'V-01 Revolver',
    role: 'Zero-Spread Precision Hitscan · 100ms',
    automatic: false,
    fireIntervalSec: 0.1,
    baseDamage: 45,
    headMultiplier: 2.0,
    limbMultiplier: 0.85,
    spreadRad: 0,
    recoilPitchDeg: 1.45,
    recoilKickBack: 0.085,
    recoilStiffness: 240,
    recoilDamping: 22,
    beamColor: '#ffb74d',
    beamDurationSec: 0.065,
    beamRadius: 0.007,
  },
  railgun: {
    id: 'railgun',
    slot: 2,
    name: 'K-08 Rail Rifle',
    role: 'Kinetic Flick Beam · High Impact',
    automatic: false,
    fireIntervalSec: 0.55,
    baseDamage: 100,
    headMultiplier: 2.0,
    limbMultiplier: 0.85,
    spreadRad: 0,
    recoilPitchDeg: 3.4,
    recoilKickBack: 0.16,
    recoilStiffness: 185,
    recoilDamping: 18,
    beamColor: '#00f0ff',
    beamDurationSec: 0.2,
    beamRadius: 0.017,
  },
  smg: {
    id: 'smg',
    slot: 3,
    name: 'M-14 Pulse SMG',
    role: 'Rapid Tracking Laser · Micro-Spread',
    automatic: true,
    fireIntervalSec: 0.075,
    baseDamage: 18,
    headMultiplier: 2.0,
    limbMultiplier: 0.85,
    spreadRad: 0.0035,
    recoilPitchDeg: 0.42,
    recoilKickBack: 0.032,
    recoilStiffness: 320,
    recoilDamping: 28,
    beamColor: '#ff5a1f',
    beamDurationSec: 0.045,
    beamRadius: 0.006,
  },
};

export const WEAPON_LIST: WeaponSpec[] = [WEAPONS.revolver, WEAPONS.railgun, WEAPONS.smg];

export interface RecoilSpringState {
  pitchDeg: number;
  pitchVel: number;
  kickZ: number;
  kickVel: number;
}

export function createRecoilState(): RecoilSpringState {
  return { pitchDeg: 0, pitchVel: 0, kickZ: 0, kickVel: 0 };
}

export function applyWeaponRecoil(recoil: RecoilSpringState, spec: WeaponSpec): void {
  recoil.pitchDeg += spec.recoilPitchDeg;
  recoil.pitchVel += spec.recoilPitchDeg * 3.5;
  recoil.kickZ = Math.min(0.24, recoil.kickZ + spec.recoilKickBack);
  recoil.kickVel += spec.recoilKickBack * 4.0;
}

/**
 * Spring-damper procedural recoil recovery (deterministic, zero RNG bloom)
 */
export function stepRecoilSpring(recoil: RecoilSpringState, spec: WeaponSpec, dt: number): void {
  const safeDt = Math.min(dt, 0.04);
  const k = spec.recoilStiffness;
  const c = spec.recoilDamping;

  const accPitch = -k * recoil.pitchDeg - c * recoil.pitchVel;
  recoil.pitchVel += accPitch * safeDt;
  recoil.pitchDeg += recoil.pitchVel * safeDt;
  if (Math.abs(recoil.pitchDeg) < 0.005 && Math.abs(recoil.pitchVel) < 0.05) {
    recoil.pitchDeg = 0;
    recoil.pitchVel = 0;
  }

  const accKick = -k * recoil.kickZ - c * recoil.kickVel;
  recoil.kickVel += accKick * safeDt;
  recoil.kickZ += recoil.kickVel * safeDt;
  if (Math.abs(recoil.kickZ) < 0.0005 && Math.abs(recoil.kickVel) < 0.01) {
    recoil.kickZ = 0;
    recoil.kickVel = 0;
  }
}

export function computeHitDamage(spec: WeaponSpec, zone: HitZone): number {
  if (zone === 'head') return Math.round(spec.baseDamage * spec.headMultiplier);
  if (zone === 'limb') return Math.round(spec.baseDamage * spec.limbMultiplier);
  return spec.baseDamage;
}

/**
 * Convert KovaaK's / Quake horizontal FOV (90-115 deg) into Three.js vertical FOV.
 */
export function horizontalToVerticalFov(horizontalFovDeg: number, aspect: number): number {
  const safeAspect = Math.max(aspect, 0.5);
  const hRad = (horizontalFovDeg * Math.PI) / 180;
  const vRad = 2 * Math.atan(Math.tan(hRad / 2) / safeAspect);
  return (vRad * 180) / Math.PI;
}

/**
 * Exact Source / Quake yaw scale: 0.022 degrees per raw mouse count * sensitivity.
 */
export const SOURCE_YAW_DEG_PER_COUNT = 0.022;

export function mouseDeltaToRadians(rawDelta: number, sensitivity: number): number {
  return rawDelta * sensitivity * SOURCE_YAW_DEG_PER_COUNT * (Math.PI / 180);
}

/**
 * Compute real cm/360° from Source/Quake sensitivity and mouse DPI.
 */
export function computeCmPer360(sensitivity: number, dpi: number): number {
  const safeSens = Math.max(sensitivity, 0.05);
  const safeDpi = Math.max(dpi, 100);
  const countsPer360 = 360 / (safeSens * SOURCE_YAW_DEG_PER_COUNT);
  const inchesPer360 = countsPer360 / safeDpi;
  return inchesPer360 * 2.54;
}

/**
 * Guards against browser pointer-lock acquisition synthetic jumps while keeping
 * raw input 100% lossless (no smoothing, no acceleration, high flick ceiling).
 */
export function filterRawMouseDelta(
  dx: number,
  dy: number,
  rawInput: boolean,
  msSinceLock: number
): { dx: number; dy: number } | null {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  if (msSinceLock < 45) return null;
  const maxSpike = rawInput ? 900 : 320;
  if (Math.abs(dx) > maxSpike || Math.abs(dy) > maxSpike) return null;
  return { dx, dy };
}
