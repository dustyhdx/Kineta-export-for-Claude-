import type { ParkourHudSnapshot, ParkourSplitFlash, Vec3 } from './types';

export interface GhostFrame {
  t: number; // elapsed ms
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface ParkourPbRecord {
  bestTimeMs: number;
  splitsMs: number[];
  peakSpeed: number;
  avgSpeed: number;
  ghost: GhostFrame[];
}

export interface ParkourCheckpointDef {
  index: number; // 1..4
  id: string;
  label: string;
  sectionName: string;
  triggerZ: number; // crossed when player.z <= triggerZ
  minY: number; // must be above this height (prevents void fall triggering CP)
  respawnPos: Vec3;
  respawnYaw: number;
}

export interface ParkourStepResult {
  started: boolean;
  checkpointReached: ParkourSplitFlash | null;
  finished: boolean;
  isNewRecord: boolean;
  outOfBoundsRespawn: { pos: Vec3; yaw: number; fullReset: boolean } | null;
}

export const PARKOUR_PB_STORAGE_KEY = 'kineta_brutalist_run_pb_v2';
export const PARKOUR_GHOST_SAMPLE_MS = 50;
export const PARKOUR_MAX_GHOST_FRAMES = 4800; // up to 4 minutes @ 20Hz

export const PARKOUR_START_SPAWN: Vec3 = { x: 0, y: 8.0, z: 12.5 };
export const PARKOUR_START_GATE_Z = 6.0;
export const PARKOUR_FINISH_GATE_Z = -708.0;
export const PARKOUR_VOID_KILL_Y = -9.0;

export const PARKOUR_CHECKPOINTS: ParkourCheckpointDef[] = [
  {
    index: 1,
    id: 'cp-1',
    label: 'S1 · MOMENTUM',
    sectionName: 'WALL-RUN GAUNTLET',
    triggerZ: -33.0,
    minY: 0.5,
    respawnPos: { x: 0, y: 2.0, z: -34.0 },
    respawnYaw: 0,
  },
  {
    index: 2,
    id: 'cp-2',
    label: 'S2 · WALL-RUN',
    sectionName: 'KINETIC SLINGSHOT',
    triggerZ: -80.5,
    minY: 1.0,
    respawnPos: { x: 0, y: 2.5, z: -83.5 },
    respawnYaw: 0,
  },
  {
    index: 3,
    id: 'cp-3',
    label: 'S3 · SLINGSHOT',
    sectionName: 'PILLARS & DROP CHUTE',
    triggerZ: -116.5,
    minY: 9.5,
    respawnPos: { x: 0, y: 12.0, z: -119.0 },
    respawnYaw: 0,
  },
  {
    index: 4,
    id: 'cp-4',
    label: 'S4 · DROP CHUTE',
    sectionName: 'DOUBLE SLIDE TUNNEL',
    triggerZ: -184.0,
    minY: 4.5,
    respawnPos: { x: 0, y: 6.0, z: -186.5 },
    respawnYaw: 0,
  },
  {
    index: 5,
    id: 'cp-5',
    label: 'S5 · SLIDE TUNNEL',
    sectionName: 'TWIN CANYON WALLS',
    triggerZ: -263.0,
    minY: 2.0,
    respawnPos: { x: 0, y: 3.4, z: -265.0 },
    respawnYaw: 0,
  },
  {
    index: 6,
    id: 'cp-6',
    label: 'S6 · CANYON WALLS',
    sectionName: 'SKYLINE SLINGSHOT',
    triggerZ: -342.0,
    minY: 3.5,
    respawnPos: { x: 0, y: 5.0, z: -344.5 },
    respawnYaw: 0,
  },
  {
    index: 7,
    id: 'cp-7',
    label: 'S7 · SKYLINE POLES',
    sectionName: 'MEGASTRUCTURE DESCENT',
    triggerZ: -425.0,
    minY: 13.5,
    respawnPos: { x: 0, y: 16.0, z: -428.0 },
    respawnYaw: 0,
  },
  {
    index: 8,
    id: 'cp-8',
    label: 'S8 · MEGA DESCENT',
    sectionName: 'ABYSS CLIMB',
    triggerZ: -523.0,
    minY: 2.5,
    respawnPos: { x: 0, y: 4.0, z: -525.0 },
    respawnYaw: 0,
  },
  {
    index: 9,
    id: 'cp-9',
    label: 'S9 · ABYSS CLIMB',
    sectionName: 'APEX GAUNTLET',
    triggerZ: -614.0,
    minY: 8.5,
    respawnPos: { x: 0, y: 10.6, z: -616.5 },
    respawnYaw: 0,
  },
  {
    index: 10,
    id: 'cp-10',
    label: 'S10 · FINAL SPRINT',
    sectionName: 'FINISH APPROACH',
    triggerZ: -658.0,
    minY: 10.0,
    respawnPos: { x: 0, y: 12.2, z: -661.0 },
    respawnYaw: 0,
  },
];

/** Format milliseconds as exact speedrun timer `MM:SS.mmm` */
export function formatRunTime(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const minutes = Math.floor(safe / 60000);
  const seconds = Math.floor((safe % 60000) / 1000);
  const millis = safe % 1000;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

/** Format split delta in seconds as `-0.34s` (ahead) or `+0.15s` (behind) */
export function formatSplitDelta(deltaMs: number): string {
  const sign = deltaMs <= 0 ? '-' : '+';
  const secs = Math.abs(deltaMs) / 1000;
  return `${sign}${secs.toFixed(2)}s`;
}

/** Interpolate wireframe ghost pose at `timeMs` from recorded 50ms keyframes */
export function sampleGhostAt(frames: GhostFrame[], timeMs: number): GhostFrame | null {
  if (!frames || frames.length === 0) return null;
  if (timeMs <= frames[0].t) return frames[0];
  const last = frames[frames.length - 1];
  if (timeMs >= last.t) return last;

  // Binary search for surrounding keyframes
  let lo = 0;
  let hi = frames.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t <= timeMs) lo = mid;
    else hi = mid;
  }

  const a = frames[lo];
  const b = frames[hi];
  const span = Math.max(1, b.t - a.t);
  const alpha = Math.min(1, Math.max(0, (timeMs - a.t) / span));

  // Shortest-arc yaw interpolation
  let dYaw = b.yaw - a.yaw;
  while (dYaw > Math.PI) dYaw -= Math.PI * 2;
  while (dYaw < -Math.PI) dYaw += Math.PI * 2;

  return {
    t: timeMs,
    x: a.x + (b.x - a.x) * alpha,
    y: a.y + (b.y - a.y) * alpha,
    z: a.z + (b.z - a.z) * alpha,
    yaw: a.yaw + dYaw * alpha,
  };
}

export function loadParkourPb(): ParkourPbRecord | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(PARKOUR_PB_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ParkourPbRecord>;
    if (typeof parsed.bestTimeMs !== 'number' || !Number.isFinite(parsed.bestTimeMs) || parsed.bestTimeMs <= 0) {
      return null;
    }
    return {
      bestTimeMs: parsed.bestTimeMs,
      splitsMs: Array.isArray(parsed.splitsMs) ? parsed.splitsMs.filter((n) => typeof n === 'number') : [],
      peakSpeed: typeof parsed.peakSpeed === 'number' ? parsed.peakSpeed : 0,
      avgSpeed: typeof parsed.avgSpeed === 'number' ? parsed.avgSpeed : 0,
      ghost: Array.isArray(parsed.ghost) ? parsed.ghost : [],
    };
  } catch {
    return null;
  }
}

export function saveParkourPb(record: ParkourPbRecord): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(PARKOUR_PB_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Ignore storage quota errors in restricted environments
  }
}

export class ParkourRunController {
  private runState: 'ready' | 'running' | 'finished' = 'ready';
  private elapsedMs = 0;
  private currentCheckpoint = 0;
  private splitsMs: number[] = [];
  private lastSplit: ParkourSplitFlash | null = null;
  private splitFlashTimer = 0;
  private isNewRecord = false;
  private practiceMode = false;
  private ghostEnabled = true;

  // Speed average accumulators
  private speedWeightedSum = 0;
  private speedTimeSum = 0;
  private runPeakSpeed = 0;

  // Ghost recording (50ms intervals)
  private recordedGhost: GhostFrame[] = [];
  private nextGhostSampleMs = 0;
  private pb: ParkourPbRecord | null;

  constructor(initialPb?: ParkourPbRecord | null) {
    this.pb = initialPb !== undefined ? initialPb : loadParkourPb();
  }

  public setModes(practiceMode: boolean, ghostEnabled: boolean): void {
    this.practiceMode = practiceMode;
    this.ghostEnabled = ghostEnabled;
  }

  public reset(): void {
    this.runState = 'ready';
    this.elapsedMs = 0;
    this.currentCheckpoint = 0;
    this.splitsMs = [];
    this.lastSplit = null;
    this.splitFlashTimer = 0;
    this.isNewRecord = false;
    this.speedWeightedSum = 0;
    this.speedTimeSum = 0;
    this.runPeakSpeed = 0;
    this.recordedGhost = [];
    this.nextGhostSampleMs = 0;
  }

  public getPb(): ParkourPbRecord | null {
    return this.pb;
  }

  public getElapsedMs(): number {
    return this.elapsedMs;
  }

  public getRunState(): 'ready' | 'running' | 'finished' {
    return this.runState;
  }

  public getGhostPose(): GhostFrame | null {
    if (!this.ghostEnabled || !this.pb || this.pb.ghost.length === 0) return null;
    if (this.runState === 'ready') return this.pb.ghost[0];
    return sampleGhostAt(this.pb.ghost, this.elapsedMs);
  }

  public step(pos: Vec3, yaw: number, horizontalSpeedMs: number, dtSec: number): ParkourStepResult {
    const result: ParkourStepResult = {
      started: false,
      checkpointReached: null,
      finished: false,
      isNewRecord: false,
      outOfBoundsRespawn: null,
    };

    // Decay split flash banner
    if (this.splitFlashTimer > 0) {
      this.splitFlashTimer = Math.max(0, this.splitFlashTimer - dtSec);
      if (this.lastSplit) {
        this.lastSplit = {
          ...this.lastSplit,
          intensity: Math.min(1, this.splitFlashTimer / 0.45),
        };
      }
      if (this.splitFlashTimer <= 0) {
        this.lastSplit = null;
      }
    }

    if (this.runState === 'finished') {
      return result;
    }

    // 1. Out-of-bounds void fall check
    if (pos.y < PARKOUR_VOID_KILL_Y) {
      if (this.practiceMode && this.currentCheckpoint > 0) {
        const cp = PARKOUR_CHECKPOINTS[this.currentCheckpoint - 1];
        result.outOfBoundsRespawn = {
          pos: { ...cp.respawnPos },
          yaw: cp.respawnYaw,
          fullReset: false,
        };
      } else {
        this.reset();
        result.outOfBoundsRespawn = {
          pos: { ...PARKOUR_START_SPAWN },
          yaw: 0,
          fullReset: true,
        };
      }
      return result;
    }

    // 2. Start Gate Exit Trigger (crossing green laser at Z = +6.0)
    if (this.runState === 'ready') {
      if (pos.z <= PARKOUR_START_GATE_Z) {
        this.runState = 'running';
        this.elapsedMs = 0;
        this.recordedGhost = [{ t: 0, x: pos.x, y: pos.y, z: pos.z, yaw }];
        this.nextGhostSampleMs = PARKOUR_GHOST_SAMPLE_MS;
        result.started = true;
      } else {
        return result;
      }
    }

    // 3. Running clock, speed telemetry & 50ms ghost recording
    this.elapsedMs += dtSec * 1000;
    this.speedWeightedSum += horizontalSpeedMs * dtSec;
    this.speedTimeSum += dtSec;
    if (horizontalSpeedMs > this.runPeakSpeed) {
      this.runPeakSpeed = horizontalSpeedMs;
    }

    if (
      this.elapsedMs >= this.nextGhostSampleMs &&
      this.recordedGhost.length < PARKOUR_MAX_GHOST_FRAMES
    ) {
      this.recordedGhost.push({
        t: Math.round(this.elapsedMs),
        x: Math.round(pos.x * 100) / 100,
        y: Math.round(pos.y * 100) / 100,
        z: Math.round(pos.z * 100) / 100,
        yaw: Math.round(yaw * 1000) / 1000,
      });
      this.nextGhostSampleMs += PARKOUR_GHOST_SAMPLE_MS;
    }

    // 4. Check next sequential checkpoint
    if (this.currentCheckpoint < PARKOUR_CHECKPOINTS.length) {
      const nextCp = PARKOUR_CHECKPOINTS[this.currentCheckpoint];
      if (pos.z <= nextCp.triggerZ && pos.y >= nextCp.minY) {
        const splitTime = Math.round(this.elapsedMs);
        this.splitsMs.push(splitTime);
        const pbSplit = this.pb?.splitsMs[this.currentCheckpoint];
        const deltaMs = typeof pbSplit === 'number' ? splitTime - pbSplit : null;
        const flash: ParkourSplitFlash = {
          index: nextCp.index,
          label: nextCp.label,
          timeMs: splitTime,
          deltaMs,
          intensity: 1.0,
        };
        this.currentCheckpoint++;
        this.lastSplit = flash;
        this.splitFlashTimer = 2.6;
        result.checkpointReached = flash;
      }
    }

    // 5. Finish Gate Threshold Check
    if (pos.z <= PARKOUR_FINISH_GATE_Z && pos.y >= 11.5) {
      const finalTimeMs = Math.round(this.elapsedMs);
      this.elapsedMs = finalTimeMs;
      this.runState = 'finished';
      // Ensure final ghost frame snaps right across finish
      this.recordedGhost.push({
        t: finalTimeMs,
        x: Math.round(pos.x * 100) / 100,
        y: Math.round(pos.y * 100) / 100,
        z: Math.round(pos.z * 100) / 100,
        yaw: Math.round(yaw * 1000) / 1000,
      });

      const avgSpeed = this.speedTimeSum > 0 ? this.speedWeightedSum / this.speedTimeSum : 0;
      const isNewPb = !this.pb || finalTimeMs < this.pb.bestTimeMs;
      this.isNewRecord = isNewPb;

      if (isNewPb) {
        const record: ParkourPbRecord = {
          bestTimeMs: finalTimeMs,
          splitsMs: [...this.splitsMs],
          peakSpeed: this.runPeakSpeed,
          avgSpeed,
          ghost: this.recordedGhost,
        };
        this.pb = record;
        saveParkourPb(record);
      }

      result.finished = true;
      result.isNewRecord = isNewPb;
    }

    return result;
  }

  public getSnapshot(active: boolean): ParkourHudSnapshot {
    const sectionName =
      this.runState === 'ready'
        ? 'START GATE'
        : this.runState === 'finished'
          ? 'FINISH GATE'
          : this.currentCheckpoint === 0
            ? 'MOMENTUM BUILD'
            : PARKOUR_CHECKPOINTS[Math.min(this.currentCheckpoint - 1, PARKOUR_CHECKPOINTS.length - 1)].sectionName;

    const avgSpeed = this.speedTimeSum > 0 ? this.speedWeightedSum / this.speedTimeSum : 0;

    return {
      active,
      runState: this.runState,
      elapsedMs: this.elapsedMs,
      pbMs: this.pb ? this.pb.bestTimeMs : null,
      isNewRecord: this.isNewRecord,
      practiceMode: this.practiceMode,
      ghostEnabled: this.ghostEnabled,
      hasPbGhost: Boolean(this.pb && this.pb.ghost.length > 1),
      currentCheckpoint: this.currentCheckpoint,
      totalCheckpoints: PARKOUR_CHECKPOINTS.length,
      sectionName,
      avgSpeed,
      splitsMs: [...this.splitsMs],
      pbSplitsMs: this.pb ? [...this.pb.splitsMs] : [],
      lastSplit: this.lastSplit ? { ...this.lastSplit } : null,
    };
  }
}

export function createInactiveParkourSnapshot(): ParkourHudSnapshot {
  return {
    active: false,
    runState: 'ready',
    elapsedMs: 0,
    pbMs: null,
    isNewRecord: false,
    practiceMode: false,
    ghostEnabled: true,
    hasPbGhost: false,
    currentCheckpoint: 0,
    totalCheckpoints: PARKOUR_CHECKPOINTS.length,
    sectionName: 'START GATE',
    avgSpeed: 0,
    splitsMs: [],
    pbSplitsMs: [],
    lastSplit: null,
  };
}
