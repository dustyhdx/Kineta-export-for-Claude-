import type { ScenarioId } from './types';

export interface SessionMetrics {
  scenario: ScenarioId;
  elapsedSec: number;
  shotsFired: number;
  shotsHit: number;
  headshots: number;
  kills: number;
  score: number;
  combo: number;
  maxCombo: number;
  ttkSamplesMs: number[];
  damageDealt: number;
}

export function createSessionMetrics(scenario: ScenarioId): SessionMetrics {
  return {
    scenario,
    elapsedSec: 0,
    shotsFired: 0,
    shotsHit: 0,
    headshots: 0,
    kills: 0,
    score: 0,
    combo: 0,
    maxCombo: 0,
    ttkSamplesMs: [],
    damageDealt: 0,
  };
}

export function recordShotFired(metrics: SessionMetrics): void {
  metrics.shotsFired += 1;
}

export function recordShotMiss(metrics: SessionMetrics): void {
  metrics.combo = 0;
}

export function recordHit(
  metrics: SessionMetrics,
  damage: number,
  isHeadshot: boolean,
  killed: boolean,
  ttkMs?: number
): void {
  metrics.shotsHit += 1;
  metrics.damageDealt += damage;
  metrics.combo += 1;
  if (metrics.combo > metrics.maxCombo) {
    metrics.maxCombo = metrics.combo;
  }

  if (isHeadshot) {
    metrics.headshots += 1;
  }

  const streakMult = 1 + Math.min(metrics.combo, 20) * 0.05;
  const hitPoints = Math.round(damage * (isHeadshot ? 1.5 : 1.0) * streakMult);
  metrics.score += hitPoints;

  if (killed) {
    metrics.kills += 1;
    metrics.score += Math.round((isHeadshot ? 150 : 100) * streakMult);
    if (typeof ttkMs === 'number' && Number.isFinite(ttkMs) && ttkMs >= 0) {
      metrics.ttkSamplesMs.push(ttkMs);
    }
  }
}

export function computeAccuracyPct(metrics: SessionMetrics): number {
  if (metrics.shotsFired <= 0) return 100;
  return Math.min(100, (metrics.shotsHit / metrics.shotsFired) * 100);
}

export function computeAvgTtkMs(metrics: SessionMetrics): number {
  if (metrics.ttkSamplesMs.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < metrics.ttkSamplesMs.length; i++) {
    sum += metrics.ttkSamplesMs[i];
  }
  return sum / metrics.ttkSamplesMs.length;
}

export function computeKpm(metrics: SessionMetrics): number {
  if (metrics.elapsedSec < 0.5 || metrics.kills === 0) return 0;
  return (metrics.kills / metrics.elapsedSec) * 60;
}

const BEST_SCORE_STORAGE_KEY = 'kineta_best_scores_v1';

export function loadBestScores(): Record<ScenarioId, number> {
  const defaults: Record<ScenarioId, number> = {
    'strafe-flick': 0,
    'volumetric-tracking': 0,
    'duel-trial': 0,
    'brutalist-run': 0,
    'online-1v1': 0,
  };
  try {
    if (typeof window === 'undefined' || !window.localStorage) return defaults;
    const raw = window.localStorage.getItem(BEST_SCORE_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<Record<ScenarioId, number>>;
    return {
      'strafe-flick': Number(parsed['strafe-flick']) || 0,
      'volumetric-tracking': Number(parsed['volumetric-tracking']) || 0,
      'duel-trial': Number(parsed['duel-trial']) || 0,
      'brutalist-run': Number(parsed['brutalist-run']) || 0,
      'online-1v1': Number(parsed['online-1v1']) || 0,
    };
  } catch {
    return defaults;
  }
}

export function saveBestScore(scenario: ScenarioId, score: number): number {
  const current = loadBestScores();
  if (score > current[scenario]) {
    current[scenario] = Math.round(score);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(BEST_SCORE_STORAGE_KEY, JSON.stringify(current));
      }
    } catch {
      // Ignore storage quota errors
    }
  }
  return current[scenario];
}
