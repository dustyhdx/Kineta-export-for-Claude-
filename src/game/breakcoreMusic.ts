/**
 * Procedural Web Audio Breakcore & Dreamcore Soundtrack Engine
 * Zero external audio files — 100% programmatic Web Audio synthesis with 3 tracks + Auto-Shuffle:
 *
 * 1. CONCRETE STATIC (~184 BPM — High-Energy Breakcore / Active Duel):
 *    Frantic chopped Amen breakbeats, rapid 1/32 & 1/64 snare stutters, pitch-shifted glitch rolls,
 *    tight micro-slicing, bitcrushed percussion tails, gritty Reese basslines, eerie detuned synth pads.
 * 2. LIMINAL OVERPASS (~146 BPM — Atmospheric Dreamcore / Ambient Breakbeat):
 *    Hypnotic mid-fast tempo with VHS tape-warped Rhodes/bell chords (LFO pitch wow/flutter),
 *    cavernous multi-tap reverb pads, melancholic synth arpeggios, and filtered liquid jungle breaks.
 * 3. KINETA PROTOCOL (~178 BPM — Classic Chopped Amen Breakcore):
 *    Original 178 BPM Amen breakcore + Reese sub-bass + Dm9 atmospheric jungle pads.
 *
 * Master mood filter applies a subtle low-pass muffle while paused, in lobby, or between rounds,
 * while keeping hitmarkers and UI chimes completely dry on separate buses.
 */

export const BREAKCORE_BPM = 178;

export type MusicTrackId = 'concrete-static' | 'liminal-overpass' | 'kineta-protocol';
export type MusicTrackSelection = MusicTrackId | 'auto-shuffle';

export interface MusicTrackMeta {
  id: MusicTrackId;
  title: string;
  genre: string;
  bpm: number;
  vibe: string;
}

export const MUSIC_TRACKS: MusicTrackMeta[] = [
  {
    id: 'concrete-static',
    title: 'CONCRETE STATIC',
    genre: 'High-Energy Breakcore',
    bpm: 184,
    vibe: 'Frantic Amen micro-slices, glitch snare rolls & gritty Reese bass',
  },
  {
    id: 'liminal-overpass',
    title: 'LIMINAL OVERPASS',
    genre: 'Dreamcore / Liquid Breakbeat',
    bpm: 146,
    vibe: 'Tape-warped VHS Rhodes, cavernous reverb pads & soft liquid breaks',
  },
  {
    id: 'kineta-protocol',
    title: 'KINETA PROTOCOL',
    genre: 'Amen Breakcore',
    bpm: 178,
    vibe: 'Chopped 90s jungle breaks, acid Reese & Dm9 synth swells',
  },
];

export const MUSIC_TRACK_MAP: Record<MusicTrackId, MusicTrackMeta> = {
  'concrete-static': MUSIC_TRACKS[0],
  'liminal-overpass': MUSIC_TRACKS[1],
  'kineta-protocol': MUSIC_TRACKS[2],
};

export interface BreakcoreStepEvent {
  kick: number; // 0 = off, 0..1 velocity
  snare: number; // 0 = off, 0..1 velocity
  snarePitch: number; // pitch multiplier (allows Amen chop pitch jumps)
  /** Number of rapid stutter retriggers within this 16th-note step (1 = normal, 2 = 32nd, 4 = 64th drill roll) */
  snareSubdivisions: number;
  hat: number; // 0..1 closed/metallic hat velocity
  openHat: number; // 0..1 crash/ride accent
  bassFreq: number | null; // Hz or null
  bassSlideTo: number | null; // optional acid slide target Hz
  padChord: number[] | null; // chord frequencies triggered on bar downbeats
  /** Optional dreamcore tape-warped Rhodes chord hit */
  rhodesChord?: number[] | null;
  /** Optional melancholic synth arpeggio note Hz */
  arpNote?: number | null;
  /** Optional bitcrush intensity for percussion tails (0..1) */
  bitcrushMix?: number;
  /** Soft liquid-break filtering flag (for Liminal Overpass) */
  softBreaks?: boolean;
}

export function stepDurationSec(bpm = BREAKCORE_BPM): number {
  const safeBpm = Math.max(80, Math.min(240, bpm));
  // 16th note duration in seconds
  return 60 / safeBpm / 4;
}

// --- Track 0 (Kineta Protocol, 178 BPM) harmony in D minor ---
const KINETA_PAD_CHORDS: number[][] = [
  [146.83, 220.0, 261.63, 329.63, 349.23], // Dm9
  [116.54, 174.61, 220.0, 293.66, 349.23], // Bbmaj7
  [98.0, 174.61, 220.0, 233.08, 293.66], // Gm9
  [110.0, 164.81, 196.0, 293.66, 329.63], // A7sus4
];
const KINETA_BASS_ROOTS = [73.42, 58.27, 49.0, 55.0]; // D2, Bb1, G1, A1
const KINETA_BASS_FIFTHS = [110.0, 87.31, 73.42, 82.41];
const KINETA_BASS_OCTAVES = [146.83, 116.54, 98.0, 110.0];

// --- Track 1 (Concrete Static, 184 BPM) eerie F# Phrygian / industrial minor ---
const CONCRETE_PAD_CHORDS: number[][] = [
  [185.0, 220.0, 277.18, 329.63, 415.3], // F#m9
  [196.0, 246.94, 293.66, 369.99, 440.0], // Gmaj9#11 (Phrygian tension)
  [164.81, 196.0, 246.94, 293.66, 369.99], // Em9
  [138.59, 174.61, 207.65, 246.94, 311.13], // C#7#9 eerie industrial turn
];
const CONCRETE_BASS_ROOTS = [46.25, 49.0, 41.2, 69.3]; // F#1, G1, E1, C#2
const CONCRETE_BASS_FIFTHS = [69.3, 73.42, 61.74, 103.83];
const CONCRETE_BASS_OCTAVES = [92.5, 98.0, 82.41, 138.59];

// --- Track 2 (Liminal Overpass, 146 BPM) nostalgic VHS dreamcore in Eb major / C minor ---
const LIMINAL_RHODES_CHORDS: number[][] = [
  [155.56, 233.08, 293.66, 349.23, 392.0], // Ebmaj9
  [130.81, 196.0, 233.08, 293.66, 349.23], // Cm11
  [103.83, 155.56, 196.0, 233.08, 311.13], // Abmaj9
  [98.0, 146.83, 174.61, 233.08, 293.66], // Gm7(add9)
];
const LIMINAL_BASS_ROOTS = [77.78, 65.41, 51.91, 49.0]; // Eb2, C2, Ab1, G1
const LIMINAL_ARP_SCALES: number[][] = [
  [311.13, 392.0, 466.16, 587.33, 622.25, 587.33, 466.16, 349.23], // Ebmaj9 dream arp
  [261.63, 311.13, 392.0, 466.16, 523.25, 466.16, 392.0, 349.23], // Cm11 arp
  [207.65, 311.13, 392.0, 466.16, 622.25, 466.16, 392.0, 311.13], // Abmaj9 arp
  [196.0, 293.66, 349.23, 466.16, 587.33, 466.16, 349.23, 293.66], // Gm7 arp
];

/**
 * Pure deterministic step generator for the original KINETA PROTOCOL 178 BPM breakcore track.
 * Preserved with exact signature for backwards compatibility & unit tests.
 */
export function getBreakcoreStepEvents(
  bar: number,
  step16: number,
  intensity = 0.75
): BreakcoreStepEvent {
  const s = ((step16 % 16) + 16) % 16;
  const barIn4 = ((bar % 4) + 4) % 4;
  const barIn8 = ((bar % 8) + 8) % 8;
  const energy = Math.max(0, Math.min(1, intensity));

  const hash = Math.abs(Math.sin(bar * 12.9898 + s * 78.233) * 43758.5453) % 1;

  let kick = 0;
  let snare = 0;
  let snarePitch = 1.0;
  let snareSubdivisions = 1;
  let hat = 0;
  let openHat = 0;

  if (barIn8 === 7) {
    if (s === 0 || s === 6) kick = 0.95;
    if (s === 2 || s === 4 || s === 8 || s === 10) {
      snare = 0.9;
      snarePitch = s === 8 ? 1.24 : s === 10 ? 0.88 : 1.05;
      snareSubdivisions = energy > 0.4 ? 2 : 1;
    }
    if (s >= 12) {
      snare = 0.92;
      snarePitch = 0.92 + (s - 12) * 0.16;
      snareSubdivisions = energy > 0.35 ? 4 : 2;
    }
    hat = s % 2 === 0 ? 0.55 : 0.35;
    if (s === 0 || s === 12) openHat = 0.75;
  } else if (barIn4 === 3) {
    if (s === 0 || s === 2 || s === 10) kick = s === 2 ? 0.78 : 1.0;
    if (s === 4 || s === 7 || s === 12 || s === 14 || s === 15) {
      snare = s === 7 ? 0.58 : 0.92;
      snarePitch = s === 14 ? 1.18 : s === 15 ? 1.34 : s === 7 ? 0.9 : 1.0;
      snareSubdivisions = s >= 14 && energy > 0.35 ? 3 : s === 12 && energy > 0.6 ? 2 : 1;
    }
    hat = s % 2 === 0 ? 0.5 : 0.32;
    if (s === 6 || s === 10) openHat = 0.55;
  } else if (barIn8 === 5) {
    if (s === 0 || s === 3 || s === 10 || s === 11) kick = 0.95;
    if (s === 4 || s === 9 || s === 13) {
      snare = 0.88;
      snarePitch = s === 9 ? 1.15 : 0.96;
      snareSubdivisions = s === 13 && energy > 0.45 ? 4 : 1;
    }
    hat = 0.42;
    if (s === 0 || s === 8) openHat = 0.6;
  } else {
    if (s === 0 || s === 2 || s === 10 || (barIn4 === 1 && s === 11)) {
      kick = s === 2 || s === 11 ? 0.8 : 1.0;
    }
    if (s === 4 || s === 12) {
      snare = 0.95;
      snarePitch = 1.0;
    } else if (s === 7 || s === 9 || s === 15) {
      snare = s === 15 ? 0.65 : 0.48;
      snarePitch = s === 15 ? 1.14 : 0.93;
      if (s === 15 && energy > 0.65 && hash > 0.45) {
        snareSubdivisions = 2;
      }
    }
    hat = s % 2 === 0 ? 0.52 : 0.28;
    if (s === 0 || s === 6 || s === 14) openHat = s === 0 ? 0.58 : 0.36;
  }

  if (energy > 0.8 && snare > 0 && snareSubdivisions === 1 && (s === 4 || s === 12) && hash > 0.72) {
    snareSubdivisions = 2;
    snarePitch *= 1.12;
  }

  let bassFreq: number | null = null;
  let bassSlideTo: number | null = null;
  const root = KINETA_BASS_ROOTS[barIn4];
  const fifth = KINETA_BASS_FIFTHS[barIn4];
  const oct = KINETA_BASS_OCTAVES[barIn4];

  if (s === 0) {
    bassFreq = root;
  } else if (s === 6) {
    bassFreq = root;
    bassSlideTo = fifth;
  } else if (s === 10) {
    bassFreq = barIn4 === 3 ? fifth : root * 1.12246;
  } else if (s === 14 && (barIn4 === 1 || barIn4 === 3)) {
    bassFreq = oct;
    bassSlideTo = root;
  }

  const padChord = s === 0 ? KINETA_PAD_CHORDS[barIn4] : null;

  return {
    kick,
    snare,
    snarePitch,
    snareSubdivisions,
    hat,
    openHat,
    bassFreq,
    bassSlideTo,
    padChord,
    bitcrushMix: 0.2,
    softBreaks: false,
  };
}

/**
 * Pure deterministic step generator for Track 1: "CONCRETE STATIC" (184 BPM High-Energy Breakcore).
 * Driven by frantic chopped Amen micro-slices, rapid snare stutters, pitch-shifted glitch rolls,
 * bitcrushed percussion tails, gritty Reese basslines, and eerie detuned Phrygian synth pads.
 */
export function getConcreteStaticStepEvents(
  bar: number,
  step16: number,
  intensity = 0.85
): BreakcoreStepEvent {
  const s = ((step16 % 16) + 16) % 16;
  const barIn4 = ((bar % 4) + 4) % 4;
  const barIn8 = ((bar % 8) + 8) % 8;
  const energy = Math.max(0, Math.min(1, intensity));
  const hash = Math.abs(Math.sin(bar * 31.4159 + s * 91.771) * 29483.172) % 1;

  let kick = 0;
  let snare = 0;
  let snarePitch = 1.0;
  let snareSubdivisions = 1;
  let hat = 0;
  let openHat = 0;

  if (barIn8 === 7) {
    // Bar 8: Full hyper-sliced breakcore glitch cascade + rising/falling pitch stutter
    if (s === 0 || s === 5 || s === 10) kick = 1.0;
    if (s === 2 || s === 3 || s === 6 || s === 8 || s === 11) {
      snare = 0.94;
      snarePitch = s === 3 ? 1.42 : s === 6 ? 0.78 : s === 11 ? 1.32 : 1.08;
      snareSubdivisions = s === 6 || s === 11 ? 3 : 2;
    }
    if (s >= 12) {
      snare = 0.98;
      snarePitch = 0.85 + (s - 12) * 0.22;
      snareSubdivisions = 4;
    }
    hat = 0.58;
    if (s === 0 || s === 8 || s === 14) openHat = 0.82;
  } else if (barIn8 === 3) {
    // Bar 4: Reverse-feel Amen chop with 1/64 micro-slice roll at steps 13-15
    if (s === 0 || s === 2 || s === 7 || s === 10) kick = s === 7 ? 0.82 : 1.0;
    if (s === 4 || s === 9 || s === 12 || s >= 13) {
      snare = 0.92;
      snarePitch = s === 9 ? 0.82 : s >= 13 ? 1.05 + (s - 13) * 0.19 : 1.12;
      snareSubdivisions = s >= 14 ? 4 : s === 12 ? 2 : 1;
    }
    hat = s % 2 === 0 ? 0.56 : 0.4;
    if (s === 4 || s === 12) openHat = 0.68;
  } else if (barIn4 === 2) {
    // Bar 3/7: Syncopated double-kick drill & pitch-jumped ghost snares
    if (s === 0 || s === 1 || s === 6 || s === 10 || s === 11) {
      kick = s === 1 || s === 11 ? 0.76 : 0.98;
    }
    if (s === 4 || s === 8 || s === 12 || s === 15) {
      snare = s === 8 ? 0.66 : 0.95;
      snarePitch = s === 8 ? 1.28 : s === 15 ? 0.84 : 1.04;
      snareSubdivisions = s === 15 && energy > 0.35 ? 3 : s === 12 && hash > 0.4 ? 2 : 1;
    }
    hat = s % 2 === 0 ? 0.55 : 0.34;
    if (s === 0 || s === 10) openHat = 0.62;
  } else {
    // High-velocity Amen base slice with crisp micro-stutters
    if (s === 0 || s === 2 || s === 8 || s === 10) {
      kick = s === 8 ? 0.72 : 1.0;
    }
    if (s === 4 || s === 12) {
      snare = 0.98;
      snarePitch = s === 12 ? 1.08 : 0.98;
      if (energy > 0.6 && hash > 0.55) snareSubdivisions = 2;
    } else if (s === 7 || s === 9 || s === 14 || s === 15) {
      snare = s === 14 ? 0.72 : 0.56;
      snarePitch = s === 14 ? 1.22 : s === 15 ? 0.88 : 1.06;
      if (s === 15 && energy > 0.4) snareSubdivisions = 2;
    }
    hat = s % 2 === 0 ? 0.58 : 0.34;
    if (s === 0 || s === 6 || s === 12) openHat = 0.52;
  }

  // Gritty F#m/Phrygian Reese bassline
  let bassFreq: number | null = null;
  let bassSlideTo: number | null = null;
  const root = CONCRETE_BASS_ROOTS[barIn4];
  const fifth = CONCRETE_BASS_FIFTHS[barIn4];
  const oct = CONCRETE_BASS_OCTAVES[barIn4];

  if (s === 0) {
    bassFreq = root;
    bassSlideTo = barIn4 === 1 ? root * 0.9438 : null; // subtle sinister pitch bend
  } else if (s === 4 && barIn4 % 2 === 1) {
    bassFreq = oct;
    bassSlideTo = fifth;
  } else if (s === 8) {
    bassFreq = fifth;
  } else if (s === 12) {
    bassFreq = barIn4 === 3 ? oct : root * 1.05946; // Phrygian b2 crunch
    bassSlideTo = root;
  }

  // Eerie detuned synth pad on downbeats + high shimmer stab on beat 3 of even bars
  const padChord = s === 0 ? CONCRETE_PAD_CHORDS[barIn4] : null;
  const arpNote =
    s === 6 || s === 14
      ? CONCRETE_PAD_CHORDS[barIn4][(s === 6 ? 4 : 2) % CONCRETE_PAD_CHORDS[barIn4].length] * 2
      : null;

  return {
    kick,
    snare,
    snarePitch,
    snareSubdivisions,
    hat,
    openHat,
    bassFreq,
    bassSlideTo,
    padChord,
    arpNote,
    bitcrushMix: 0.72,
    softBreaks: false,
  };
}

/**
 * Pure deterministic step generator for Track 2: "LIMINAL OVERPASS" (146 BPM Dreamcore / Ambient Breakbeat).
 * Blends tape-warped VHS Rhodes/bell chords, cavernous reverb pads, melancholic arpeggios,
 * and softer filtered liquid jungle breakbeats.
 */
export function getLiminalOverpassStepEvents(
  bar: number,
  step16: number,
  intensity = 0.55
): BreakcoreStepEvent {
  const s = ((step16 % 16) + 16) % 16;
  const barIn4 = ((bar % 4) + 4) % 4;
  const barIn8 = ((bar % 8) + 8) % 8;
  const energy = Math.max(0, Math.min(1, intensity));

  let kick = 0;
  let snare = 0;
  let snarePitch = 0.94;
  let snareSubdivisions = 1;
  let hat = 0;
  let openHat = 0;

  // Soft, flowing liquid-jungle / dreamcore breakbeat pattern
  if (s === 0 || s === 10 || (barIn4 % 2 === 1 && s === 2)) {
    kick = s === 0 ? 0.78 : 0.58;
  }
  if (s === 4 || s === 12) {
    snare = 0.62;
    snarePitch = s === 12 ? 0.96 : 0.91;
  } else if (s === 7 || s === 9 || s === 15) {
    // Airy liquid ghost rim/snare skips
    snare = 0.34;
    snarePitch = s === 15 ? 1.04 : 0.88;
    if (barIn8 === 7 && s === 15 && energy > 0.4) {
      snareSubdivisions = 2;
    }
  }
  // Delicate 16th-note liquid shaker hats with soft swing dynamics
  hat = s % 4 === 0 ? 0.38 : s % 2 === 0 ? 0.28 : 0.18;
  if (s === 0 || s === 8) openHat = 0.32;

  // Deep warm sub-bass root pulses
  const root = LIMINAL_BASS_ROOTS[barIn4];
  let bassFreq: number | null = null;
  let bassSlideTo: number | null = null;
  if (s === 0) {
    bassFreq = root;
  } else if (s === 10) {
    bassFreq = root * 1.498; // warm 5th float
    bassSlideTo = root;
  }

  // Nostalgic tape-warped VHS Rhodes chord swells on bar downbeat + syncopated dotted-quarter echo
  const chord = LIMINAL_RHODES_CHORDS[barIn4];
  const rhodesChord = s === 0 || s === 6 || (barIn4 === 3 && s === 12) ? chord : null;
  const padChord = s === 0 ? chord : null;

  // Melancholic dreamcore bell arpeggio (plays on crisp 8th/16th pockets)
  const arpScale = LIMINAL_ARP_SCALES[barIn4];
  let arpNote: number | null = null;
  if (s % 2 === 0) {
    const arpIdx = ((s / 2) + (barIn8 >= 4 ? 2 : 0)) % arpScale.length;
    // Leave breathing room on step 6 & 14 of even bars so the reverb tails shimmer
    if (!(barIn4 % 2 === 0 && (s === 6 || s === 14))) {
      arpNote = arpScale[arpIdx];
    }
  }

  return {
    kick,
    snare,
    snarePitch,
    snareSubdivisions,
    hat,
    openHat,
    bassFreq,
    bassSlideTo,
    padChord,
    rhodesChord,
    arpNote,
    bitcrushMix: 0.08,
    softBreaks: true,
  };
}

/**
 * Unified track event router for all 3 soundtrack tracks (pure & unit-testable).
 */
export function getTrackStepEvents(
  trackId: MusicTrackId,
  bar: number,
  step16: number,
  intensity = 0.75
): BreakcoreStepEvent {
  if (trackId === 'concrete-static') {
    return getConcreteStaticStepEvents(bar, step16, intensity);
  }
  if (trackId === 'liminal-overpass') {
    return getLiminalOverpassStepEvents(bar, step16, intensity);
  }
  return getBreakcoreStepEvents(bar, step16, intensity);
}

/**
 * Choose next track in Auto-Shuffle mode without repeating the current track.
 */
export function pickNextAutoShuffleTrack(
  current: MusicTrackId,
  preferDreamcore = false
): MusicTrackId {
  if (preferDreamcore && current !== 'liminal-overpass') {
    return 'liminal-overpass';
  }
  const order: MusicTrackId[] = ['concrete-static', 'liminal-overpass', 'kineta-protocol'];
  const idx = order.indexOf(current);
  return order[(idx + 1) % order.length];
}

export const REVERB_FEEDBACK_L = 0.28;
export const REVERB_FEEDBACK_R = 0.28;
export const REVERB_WET_GAIN = 0.36;
export const MAX_MUSIC_GAIN = 0.82;

/**
 * Computes the dominant spectral radius (max eigenvalue magnitude) of a 2-channel stereo delay
 * feedback network. Must stay strictly < 1.0 (target <= 0.45) to guarantee exponential decay
 * and mathematically prevent positive-feedback runaway amplification.
 */
export function computeReverbSpectralRadius(
  feedbackL: number,
  feedbackR: number,
  sharedSummingFilter: boolean
): number {
  const gL = Math.abs(feedbackL);
  const gR = Math.abs(feedbackR);
  if (sharedSummingFilter) {
    // Summing both delays into one shared filter that feeds both delays yields matrix [[gL, gR], [gL, gR]],
    // whose dominant eigenvalue is gL + gR (unstable whenever gL + gR >= 1.0!).
    return gL + gR;
  }
  // Independent ping-pong matrix [[0, gR], [gL, 0]] has eigenvalues +/- sqrt(gL * gR).
  return Math.sqrt(gL * gR);
}

/**
 * Lookahead Web Audio Multi-Track Breakcore & Dreamcore Synthesizer.
 * Supports seamless switching between CONCRETE STATIC (184 BPM), LIMINAL OVERPASS (146 BPM),
 * KINETA PROTOCOL (178 BPM), and Auto-Shuffle, with VHS tape-wobble & bounded ping-pong reverb
 * plus brickwall safety limiting and automatic low-pass muffle while paused / in lobby / between rounds.
 */
export class BreakcoreMusicEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private musicGain: GainNode | null = null;
  private safetyLimiter: DynamicsCompressorNode | null = null;
  private safetyClipper: WaveShaperNode | null = null;
  private moodFilter: BiquadFilterNode | null = null;
  private drumCrunch: WaveShaperNode | null = null;
  private bitcrushShaper: WaveShaperNode | null = null;
  private softDrumFilter: BiquadFilterNode | null = null;
  private bassCrunch: WaveShaperNode | null = null;
  private reverbInput: GainNode | null = null;
  private reverbDcBlock: BiquadFilterNode | null = null;
  private reverbWetGain: GainNode | null = null;
  private delayL: DelayNode | null = null;
  private delayR: DelayNode | null = null;
  private feedbackL: GainNode | null = null;
  private feedbackR: GainNode | null = null;
  private reverbFilterL: BiquadFilterNode | null = null;
  private reverbFilterR: BiquadFilterNode | null = null;

  private enabled = true;
  private volume = 0.42;
  private trackSelection: MusicTrackSelection = 'auto-shuffle';
  private activeTrack: MusicTrackId = 'concrete-static';
  private activeGameplay = false;
  private preferDreamcoreContext = false;
  private speedIntensity = 0.65;
  private barsOnCurrentTrack = 0;
  private onTrackChange?: (trackId: MusicTrackId) => void;

  private timerId: number | null = null;
  private nextStepTime = 0;
  private currentStep = 0;
  private currentBar = 0;
  private disposed = false;

  public attach(ctx: AudioContext, masterGain: GainNode, noiseBuffer: AudioBuffer): void {
    if (this.disposed || this.ctx === ctx) return;
    this.ctx = ctx;
    this.noiseBuffer = noiseBuffer;

    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = this.enabled ? Math.min(this.volume, MAX_MUSIC_GAIN) : 0;

    // Dual-stage ear-protection limiter: brickwall DynamicsCompressor + smooth tanh safety ceiling
    this.safetyLimiter = ctx.createDynamicsCompressor();
    this.safetyLimiter.threshold.value = -8;
    this.safetyLimiter.knee.value = 4;
    this.safetyLimiter.ratio.value = 20;
    this.safetyLimiter.attack.value = 0.002;
    this.safetyLimiter.release.value = 0.1;

    this.safetyClipper = this.createSafetyCeilingCurve(ctx, 0.86);

    // Master mood filter: subtle low-pass muffle on menus/pause/between-rounds, wide open in active play
    this.moodFilter = ctx.createBiquadFilter();
    this.moodFilter.type = 'lowpass';
    this.moodFilter.frequency.value = this.activeGameplay ? 16500 : 1450;
    this.moodFilter.Q.value = this.activeGameplay ? 0.8 : 1.5;

    this.drumCrunch = this.createDistortionCurve(ctx, 28);
    this.bitcrushShaper = this.createBitcrushCurve(ctx, 10);
    this.bassCrunch = this.createDistortionCurve(ctx, 42);

    // Softer liquid-break drum bus for Liminal Overpass
    this.softDrumFilter = ctx.createBiquadFilter();
    this.softDrumFilter.type = 'lowpass';
    this.softDrumFilter.frequency.value = 3400;
    this.softDrumFilter.Q.value = 0.7;

    // Strictly stable independent ping-pong stereo delay/reverb (spectral radius = 0.28 << 1.0)
    // Never sums L+R into a shared node feeding both lines, eliminating any possibility of runaway feedback.
    this.reverbInput = ctx.createGain();
    this.reverbInput.gain.value = 0.26;
    this.reverbDcBlock = ctx.createBiquadFilter();
    this.reverbDcBlock.type = 'highpass';
    this.reverbDcBlock.frequency.value = 120;
    this.reverbDcBlock.Q.value = 0.7;

    this.delayL = ctx.createDelay(1.0);
    this.delayR = ctx.createDelay(1.0);
    this.delayL.delayTime.value = 0.31;
    this.delayR.delayTime.value = 0.47;

    this.feedbackL = ctx.createGain();
    this.feedbackR = ctx.createGain();
    this.feedbackL.gain.value = REVERB_FEEDBACK_L;
    this.feedbackR.gain.value = REVERB_FEEDBACK_R;

    this.reverbFilterL = ctx.createBiquadFilter();
    this.reverbFilterL.type = 'lowpass';
    this.reverbFilterL.frequency.value = 2200;

    this.reverbFilterR = ctx.createBiquadFilter();
    this.reverbFilterR.type = 'lowpass';
    this.reverbFilterR.frequency.value = 2000;

    this.reverbWetGain = ctx.createGain();
    this.reverbWetGain.gain.value = REVERB_WET_GAIN;

    // Ping-pong topology: Input -> DC block -> delayL -> feedbackL -> filterL -> delayR -> feedbackR -> filterR -> delayL
    this.reverbInput.connect(this.reverbDcBlock);
    this.reverbDcBlock.connect(this.delayL);

    this.delayL.connect(this.feedbackL);
    this.feedbackL.connect(this.reverbFilterL);
    this.reverbFilterL.connect(this.delayR);

    this.delayR.connect(this.feedbackR);
    this.feedbackR.connect(this.reverbFilterR);
    this.reverbFilterR.connect(this.delayL);

    this.delayL.connect(this.reverbWetGain);
    this.delayR.connect(this.reverbWetGain);
    this.reverbWetGain.connect(this.moodFilter);

    this.drumCrunch.connect(this.moodFilter);
    this.bitcrushShaper.connect(this.moodFilter);
    this.softDrumFilter.connect(this.moodFilter);
    this.bassCrunch.connect(this.moodFilter);

    this.moodFilter.connect(this.safetyLimiter);
    this.safetyLimiter.connect(this.safetyClipper);
    this.safetyClipper.connect(this.musicGain);
    this.musicGain.connect(masterGain);

    this.startLoopIfNeeded();
  }

  public setOnTrackChange(cb: (trackId: MusicTrackId) => void): void {
    this.onTrackChange = cb;
  }

  public getActiveTrack(): MusicTrackId {
    return this.activeTrack;
  }

  public setTrackSelection(selection: MusicTrackSelection): void {
    const changed = this.trackSelection !== selection;
    this.trackSelection = selection;
    if (selection !== 'auto-shuffle' && this.activeTrack !== selection) {
      this.switchActiveTrack(selection);
    } else if (changed && selection === 'auto-shuffle') {
      const target: MusicTrackId = this.preferDreamcoreContext ? 'liminal-overpass' : 'concrete-static';
      if (this.activeTrack !== target) {
        this.switchActiveTrack(target);
      }
    }
  }

  public setContextHint(preferDreamcore: boolean): void {
    if (this.preferDreamcoreContext === preferDreamcore) return;
    this.preferDreamcoreContext = preferDreamcore;
    if (this.trackSelection === 'auto-shuffle') {
      const desired: MusicTrackId = preferDreamcore ? 'liminal-overpass' : 'concrete-static';
      if (this.activeTrack !== desired) {
        this.switchActiveTrack(desired);
      }
    }
  }

  private switchActiveTrack(next: MusicTrackId): void {
    this.activeTrack = next;
    this.barsOnCurrentTrack = 0;
    this.currentStep = 0;
    // Brief smooth volume crossfade dip on track change
    if (this.ctx && this.musicGain && this.enabled) {
      const now = this.ctx.currentTime;
      const safeVol = Math.min(this.volume, MAX_MUSIC_GAIN);
      this.musicGain.gain.cancelScheduledValues(now);
      this.musicGain.gain.setTargetAtTime(safeVol * 0.25, now, 0.04);
      this.musicGain.gain.setTargetAtTime(safeVol, now + 0.12, 0.09);
    }
    this.onTrackChange?.(next);
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.syncGain();
    if (enabled) {
      this.startLoopIfNeeded();
    } else {
      this.stopTimer();
    }
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(MAX_MUSIC_GAIN, vol));
    this.syncGain();
  }

  public setGameplayState(isPlaying: boolean, speedRatio: number): void {
    this.activeGameplay = isPlaying;
    this.speedIntensity = isPlaying ? Math.max(0.45, Math.min(1, 0.55 + speedRatio * 0.45)) : 0.28;
    if (this.ctx && this.moodFilter) {
      const now = this.ctx.currentTime;
      const isDream = this.activeTrack === 'liminal-overpass';
      const openFreq = isDream ? 11500 : 15500 + Math.min(1, speedRatio) * 3500;
      const muffledFreq = isDream ? 1950 : 1350;
      const targetFreq = isPlaying ? openFreq : muffledFreq;
      const targetQ = isPlaying ? 0.75 : 1.45;
      this.moodFilter.frequency.setTargetAtTime(targetFreq, now, 0.12);
      this.moodFilter.Q.setTargetAtTime(targetQ, now, 0.12);
    }
  }

  private syncGain(): void {
    if (!this.ctx || !this.musicGain) return;
    const target = this.enabled ? Math.min(this.volume, MAX_MUSIC_GAIN) : 0;
    this.musicGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.04);
  }

  private startLoopIfNeeded(): void {
    if (this.disposed || !this.enabled || !this.ctx || this.timerId !== null) return;
    this.nextStepTime = Math.max(this.ctx.currentTime + 0.05, this.nextStepTime);
    this.timerId = window.setInterval(() => this.schedulerTick(), 25);
  }

  private stopTimer(): void {
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  private schedulerTick(): void {
    if (this.disposed || !this.enabled || !this.ctx) return;
    if (this.ctx.state !== 'running') {
      this.nextStepTime = this.ctx.currentTime + 0.05;
      return;
    }

    const bpm = MUSIC_TRACK_MAP[this.activeTrack].bpm;
    const stepSec = stepDurationSec(bpm);
    const lookahead = 0.11;
    if (this.nextStepTime < this.ctx.currentTime - 0.15) {
      this.nextStepTime = this.ctx.currentTime + 0.04;
    }

    while (this.nextStepTime < this.ctx.currentTime + lookahead) {
      this.scheduleStep(this.activeTrack, this.currentBar, this.currentStep, this.nextStepTime, stepSec);
      this.nextStepTime += stepSec;
      this.currentStep += 1;
      if (this.currentStep >= 16) {
        this.currentStep = 0;
        this.currentBar = (this.currentBar + 1) % 64;
        this.barsOnCurrentTrack += 1;
        // In Auto-Shuffle mode, smoothly rotate track every 32 bars (~42-52s)
        if (this.trackSelection === 'auto-shuffle' && this.barsOnCurrentTrack >= 32) {
          const next = pickNextAutoShuffleTrack(this.activeTrack, this.preferDreamcoreContext);
          this.switchActiveTrack(next);
        }
      }
    }
  }

  private scheduleStep(
    trackId: MusicTrackId,
    bar: number,
    step: number,
    time: number,
    stepSec: number
  ): void {
    const ev = getTrackStepEvents(trackId, bar, step, this.speedIntensity);
    const soft = Boolean(ev.softBreaks);
    const crush = ev.bitcrushMix ?? 0.2;

    if (ev.kick > 0) {
      this.triggerKick(time, ev.kick, soft);
    }
    if (ev.snare > 0) {
      const subs = Math.max(1, ev.snareSubdivisions);
      const subDur = stepSec / subs;
      for (let i = 0; i < subs; i++) {
        const pitch = ev.snarePitch * (1 + i * 0.075);
        const vel = ev.snare * (i === 0 ? 1.0 : 0.84);
        this.triggerSnare(time + i * subDur, vel, pitch, subs > 1 ? subDur * 0.92 : 0.11, soft, crush);
      }
    }
    if (ev.hat > 0) {
      this.triggerHat(time, ev.hat, false, soft);
    }
    if (ev.openHat > 0) {
      this.triggerHat(time, ev.openHat, true, soft);
    }
    if (ev.bassFreq !== null) {
      this.triggerReeseBass(time, ev.bassFreq, ev.bassSlideTo, stepSec * (soft ? 6.5 : 4.5), soft);
    }
    if (ev.rhodesChord && ev.rhodesChord.length > 0) {
      this.triggerVhsRhodesChord(time, ev.rhodesChord, stepSec * 8.5);
    }
    if (ev.padChord !== null) {
      this.triggerPadChord(time, ev.padChord, stepSec * 16.5, trackId === 'concrete-static', soft);
    }
    if (ev.arpNote && ev.arpNote > 0) {
      this.triggerDreamArp(time, ev.arpNote, stepSec * (soft ? 3.2 : 1.6), soft);
    }
  }

  private triggerKick(time: number, velocity: number, soft: boolean): void {
    if (!this.ctx || !this.drumCrunch || !this.softDrumFilter) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(soft ? 128 : 168, time);
    osc.frequency.exponentialRampToValueAtTime(soft ? 44 : 46, time + 0.052);
    osc.frequency.exponentialRampToValueAtTime(34, time + 0.15);

    gain.gain.setValueAtTime((soft ? 0.44 : 0.56) * velocity, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.16);

    osc.connect(gain);
    gain.connect(soft ? this.softDrumFilter : this.drumCrunch);
    osc.start(time);
    osc.stop(time + 0.17);
  }

  private triggerSnare(
    time: number,
    velocity: number,
    pitch: number,
    dur: number,
    soft: boolean,
    crushMix: number
  ): void {
    if (!this.ctx || !this.drumCrunch || !this.bitcrushShaper || !this.softDrumFilter || !this.noiseBuffer) return;

    const targetBus = soft
      ? this.softDrumFilter
      : crushMix > 0.5
        ? this.bitcrushShaper
        : this.drumCrunch;

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime((soft ? 1650 : 2250) * pitch, time);
    bp.Q.value = soft ? 0.85 : 1.25;

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime((soft ? 0.28 : 0.42) * velocity, time);
    nGain.gain.exponentialRampToValueAtTime(0.001, time + dur);

    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(targetBus);
    noise.start(time, Math.random() * 0.4, dur + 0.01);

    const body = this.ctx.createOscillator();
    const bGain = this.ctx.createGain();
    body.type = soft ? 'sine' : 'triangle';
    body.frequency.setValueAtTime((soft ? 200 : 240) * pitch, time);
    body.frequency.exponentialRampToValueAtTime(132 * pitch, time + Math.min(dur, 0.065));

    bGain.gain.setValueAtTime((soft ? 0.22 : 0.32) * velocity, time);
    bGain.gain.exponentialRampToValueAtTime(0.001, time + Math.min(dur, 0.075));

    body.connect(bGain);
    bGain.connect(targetBus);
    body.start(time);
    body.stop(time + Math.min(dur, 0.085));
  }

  private triggerHat(time: number, velocity: number, isOpen: boolean, soft: boolean): void {
    if (!this.ctx || !this.moodFilter || !this.softDrumFilter || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(isOpen ? (soft ? 5400 : 6800) : soft ? 6800 : 8600, time);

    const dur = isOpen ? 0.13 : 0.036;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime((isOpen ? (soft ? 0.11 : 0.16) : soft ? 0.09 : 0.13) * velocity, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur);

    src.connect(hp);
    hp.connect(gain);
    gain.connect(soft ? this.softDrumFilter : this.moodFilter);
    src.start(time, Math.random() * 0.5, dur + 0.01);
  }

  private triggerReeseBass(
    time: number,
    freq: number,
    slideTo: number | null,
    dur: number,
    soft: boolean
  ): void {
    if (!this.ctx || !this.bassCrunch || !this.moodFilter) return;
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const lpf = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc1.type = soft ? 'sine' : 'sawtooth';
    osc2.type = soft ? 'triangle' : 'sawtooth';
    const detuneRatio = soft ? 1.003 : 1.011;
    osc1.frequency.setValueAtTime(freq, time);
    osc2.frequency.setValueAtTime(freq * detuneRatio, time);
    if (slideTo !== null) {
      osc1.frequency.exponentialRampToValueAtTime(slideTo, time + dur * 0.55);
      osc2.frequency.exponentialRampToValueAtTime(slideTo * detuneRatio, time + dur * 0.55);
    }

    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(soft ? 280 : 540 + this.speedIntensity * 620, time);
    lpf.frequency.exponentialRampToValueAtTime(soft ? 140 : 210, time + dur);
    lpf.Q.value = soft ? 1.1 : 3.4;

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(soft ? 0.28 : 0.24, time + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur);

    osc1.connect(lpf);
    osc2.connect(lpf);
    lpf.connect(gain);
    gain.connect(soft ? this.moodFilter : this.bassCrunch);

    osc1.start(time);
    osc2.start(time);
    osc1.stop(time + dur + 0.02);
    osc2.stop(time + dur + 0.02);
  }

  /**
   * Tape-warped VHS Rhodes / FM Bell Chord Synthesizer (for LIMINAL OVERPASS)
   * Includes slow analog cassette wow/flutter pitch wobble routed into cavernous feedback delay.
   */
  private triggerVhsRhodesChord(time: number, chord: number[], dur: number): void {
    if (!this.ctx || !this.moodFilter || !this.reverbInput) return;
    const chordGain = this.ctx.createGain();
    const lpf = this.ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(2400, time);
    lpf.frequency.exponentialRampToValueAtTime(860, time + dur);

    chordGain.gain.setValueAtTime(0.001, time);
    chordGain.gain.linearRampToValueAtTime(0.085, time + 0.022);
    chordGain.gain.exponentialRampToValueAtTime(0.028, time + dur * 0.45);
    chordGain.gain.exponentialRampToValueAtTime(0.001, time + dur);

    chordGain.connect(lpf);
    lpf.connect(this.moodFilter);
    lpf.connect(this.reverbInput);

    // Subtle VHS tape pitch-wobble LFO (±10 cents)
    const wowLfo = this.ctx.createOscillator();
    const wowGain = this.ctx.createGain();
    wowLfo.type = 'sine';
    wowLfo.frequency.setValueAtTime(0.65, time);
    wowGain.gain.setValueAtTime(11, time); // cents
    wowLfo.connect(wowGain);
    wowLfo.start(time);
    wowLfo.stop(time + dur + 0.05);

    for (let i = 0; i < chord.length; i++) {
      const freq = chord[i];
      const tine = this.ctx.createOscillator();
      tine.type = 'sine';
      tine.frequency.setValueAtTime(freq, time);
      wowGain.connect(tine.detune);
      tine.connect(chordGain);
      tine.start(time);
      tine.stop(time + dur + 0.04);

      // Soft glassy bell harmonic overtone (3x harmonic, decays quickly)
      if (i >= 1) {
        const bell = this.ctx.createOscillator();
        const bellGain = this.ctx.createGain();
        bell.type = 'triangle';
        bell.frequency.setValueAtTime(freq * 2.0, time);
        bellGain.gain.setValueAtTime(0.022, time);
        bellGain.gain.exponentialRampToValueAtTime(0.0005, time + 0.32);
        bell.connect(bellGain);
        bellGain.connect(chordGain);
        bell.start(time);
        bell.stop(time + 0.35);
      }
    }
  }

  private triggerDreamArp(time: number, freq: number, dur: number, soft: boolean): void {
    if (!this.ctx || !this.moodFilter || !this.reverbInput) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = soft ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(freq, time);
    // Slight nostalgic tape drift on dreamcore arps
    if (soft) {
      osc.detune.setValueAtTime(-6, time);
      osc.detune.linearRampToValueAtTime(7, time + dur);
    }

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(soft ? 0.068 : 0.045, time + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0008, time + dur);

    osc.connect(gain);
    gain.connect(this.moodFilter);
    gain.connect(this.reverbInput);
    osc.start(time);
    osc.stop(time + dur + 0.03);
  }

  private triggerPadChord(
    time: number,
    chord: number[],
    dur: number,
    eerieDetune: boolean,
    dreamReverb: boolean
  ): void {
    if (!this.ctx || !this.moodFilter || !this.reverbInput) return;
    const padBus = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(dreamReverb ? 1950 : 1650, time);
    filter.frequency.linearRampToValueAtTime(dreamReverb ? 1050 : 920, time + dur);

    const peak = dreamReverb ? 0.082 : 0.068;
    padBus.gain.setValueAtTime(0.001, time);
    padBus.gain.linearRampToValueAtTime(peak, time + 0.34);
    padBus.gain.setValueAtTime(peak * 0.9, time + dur * 0.72);
    padBus.gain.exponentialRampToValueAtTime(0.001, time + dur);

    padBus.connect(filter);
    filter.connect(this.moodFilter);
    if (dreamReverb || eerieDetune) {
      filter.connect(this.reverbInput);
    }

    for (let i = 0; i < chord.length; i++) {
      const osc = this.ctx.createOscillator();
      osc.type = dreamReverb ? 'sine' : i % 2 === 0 ? 'triangle' : 'sawtooth';
      const detuneMult = eerieDetune
        ? i % 2 === 0
          ? 0.994
          : 1.008
        : i % 2 === 0
          ? 1.0
          : 1.004;
      osc.frequency.setValueAtTime(chord[i] * detuneMult, time);
      osc.connect(padBus);
      osc.start(time);
      osc.stop(time + dur + 0.03);
    }
  }

  private createDistortionCurve(ctx: AudioContext, amount: number): WaveShaperNode {
    const shaper = ctx.createWaveShaper();
    const n = 256;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x));
    }
    shaper.curve = curve;
    shaper.oversample = 'none';
    return shaper;
  }

  private createBitcrushCurve(ctx: AudioContext, levels: number): WaveShaperNode {
    const shaper = ctx.createWaveShaper();
    const n = 256;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      const crushed = Math.round(x * levels) / levels;
      // Blend crisp stair-step bitcrush with warm saturation
      curve[i] = Math.tanh(crushed * 1.45);
    }
    shaper.curve = curve;
    shaper.oversample = 'none';
    return shaper;
  }

  private createSafetyCeilingCurve(ctx: AudioContext, ceiling: number): WaveShaperNode {
    const shaper = ctx.createWaveShaper();
    const n = 512;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / (n - 1) - 1;
      curve[i] = Math.tanh(x * 1.15) * ceiling;
    }
    shaper.curve = curve;
    shaper.oversample = 'none';
    return shaper;
  }

  public dispose(): void {
    this.disposed = true;
    this.stopTimer();
    try {
      this.musicGain?.disconnect();
      this.safetyLimiter?.disconnect();
      this.safetyClipper?.disconnect();
      this.moodFilter?.disconnect();
      this.drumCrunch?.disconnect();
      this.bitcrushShaper?.disconnect();
      this.softDrumFilter?.disconnect();
      this.bassCrunch?.disconnect();
      this.reverbInput?.disconnect();
      this.reverbDcBlock?.disconnect();
      this.reverbWetGain?.disconnect();
      this.delayL?.disconnect();
      this.delayR?.disconnect();
      this.feedbackL?.disconnect();
      this.feedbackR?.disconnect();
      this.reverbFilterL?.disconnect();
      this.reverbFilterR?.disconnect();
    } catch {
      // Ignore already disconnected nodes
    }
  }
}
