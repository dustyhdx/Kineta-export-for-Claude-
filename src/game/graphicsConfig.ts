export type GraphicsPreset = 'ultra' | 'high' | 'low';
export type ToneMappingMode = 'ACES' | 'AgX';
export type LightingPresetId = 'golden-sun' | 'overcast-day' | 'lunar-dusk';

export interface GraphicsConfig {
  preset: GraphicsPreset;
  toneMapping: ToneMappingMode;
  lightingMode: LightingPresetId;
  volumetricFog: boolean;
  bloom: boolean;
  motionBlur: boolean;
  ambientOcclusion: boolean;
  wetReflections: boolean;
  gpuParticles: boolean;
  // Add-on 1: VHS Camcorder Pipeline
  vhsEnabled: boolean;
  vhsIntensity: number; // 0.0 - 1.0
  vhsOsdEnabled: boolean;
  vhsDownsample: boolean; // 480p/540p viewport downsampling toggle
  vhsAudioFilter: boolean; // Lo-fi bandpass & tape-hiss bed on movement/world audio
}

export interface PhysicalLightPreset {
  id: LightingPresetId;
  label: string;
  sunKelvin: number;
  sunLux: number;
  skyKelvin: number;
  skyLux: number;
  groundHex: number;
  skyZenithHex: number;
  skyHorizonHex: number;
  fogHex: number;
  fogDensity: number;
  sunElevationDeg: number;
  sunAzimuthDeg: number;
  godRayIntensity: number;
  exposureACES: number;
  exposureAgX: number;
}

export const LIGHTING_PRESETS: Record<LightingPresetId, PhysicalLightPreset> = {
  'golden-sun': {
    id: 'golden-sun',
    label: 'Golden Sun · 5200K',
    sunKelvin: 5200,
    sunLux: 82000,
    skyKelvin: 9200,
    skyLux: 19000,
    groundHex: 0x4a4542,
    skyZenithHex: 0x6b8fb3,
    skyHorizonHex: 0xd9cbb8,
    fogHex: 0xd4c9bc,
    fogDensity: 0.0085,
    sunElevationDeg: 32,
    sunAzimuthDeg: 36,
    godRayIntensity: 0.72,
    exposureACES: 1.04,
    exposureAgX: 1.02,
  },
  'overcast-day': {
    id: 'overcast-day',
    label: 'Overcast · 6500K',
    sunKelvin: 6500,
    sunLux: 58000,
    skyKelvin: 7400,
    skyLux: 26000,
    groundHex: 0x464b53,
    skyZenithHex: 0x9aa9b8,
    skyHorizonHex: 0xcbd5df,
    fogHex: 0xcbd5df,
    fogDensity: 0.0075,
    sunElevationDeg: 46,
    sunAzimuthDeg: 28,
    godRayIntensity: 0.48,
    exposureACES: 1.06,
    exposureAgX: 1.04,
  },
  'lunar-dusk': {
    id: 'lunar-dusk',
    label: 'Lunar Dusk · 8800K',
    sunKelvin: 8800,
    sunLux: 22000,
    skyKelvin: 11500,
    skyLux: 10500,
    groundHex: 0x1d2330,
    skyZenithHex: 0x151e2e,
    skyHorizonHex: 0x3b4d66,
    fogHex: 0x2c394d,
    fogDensity: 0.0095,
    sunElevationDeg: 27,
    sunAzimuthDeg: -38,
    godRayIntensity: 0.85,
    exposureACES: 1.12,
    exposureAgX: 1.1,
  },
};

export const GRAPHICS_PRESETS: Record<
  GraphicsPreset,
  Omit<
    GraphicsConfig,
    'lightingMode' | 'toneMapping' | 'vhsEnabled' | 'vhsIntensity' | 'vhsOsdEnabled' | 'vhsDownsample' | 'vhsAudioFilter'
  >
> = {
  ultra: {
    preset: 'ultra',
    volumetricFog: true,
    bloom: true,
    motionBlur: true,
    ambientOcclusion: true,
    wetReflections: true,
    gpuParticles: true,
  },
  high: {
    preset: 'high',
    volumetricFog: true,
    bloom: true,
    motionBlur: false,
    ambientOcclusion: true,
    wetReflections: true,
    gpuParticles: true,
  },
  low: {
    preset: 'low',
    volumetricFog: false,
    bloom: false,
    motionBlur: false,
    ambientOcclusion: false,
    wetReflections: false,
    gpuParticles: false,
  },
};

export const DEFAULT_GRAPHICS: GraphicsConfig = {
  ...GRAPHICS_PRESETS.ultra,
  toneMapping: 'AgX',
  lightingMode: 'golden-sun',
  vhsEnabled: true,
  vhsIntensity: 0.78,
  vhsOsdEnabled: true,
  vhsDownsample: false,
  vhsAudioFilter: true,
};

/**
 * Physically-based Kelvin blackbody color temperature to linear-ish RGB (0..1)
 * Based on Tanner Helland's blackbody approximation (1000K - 20000K).
 */
export function kelvinToRgb(kelvin: number): { r: number; g: number; b: number } {
  const temp = Math.min(20000, Math.max(1000, kelvin)) / 100;
  let r: number;
  let g: number;
  let b: number;

  if (temp <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(temp) - 161.1195681661;
    b = temp <= 19 ? 0 : 138.5177312231 * Math.log(temp - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(temp - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(temp - 60, -0.0755148492);
    b = 255;
  }

  return {
    r: Math.min(1, Math.max(0, r / 255)),
    g: Math.min(1, Math.max(0, g / 255)),
    b: Math.min(1, Math.max(0, b / 255)),
  };
}

/**
 * Convert physical illuminance (lux) to Three.js calibrated directional intensity.
 * Calibrated around 100,000 lux = 2.4 EV-normalized scene intensity so ACES/AgX
 * preserves highlights without clipping concrete surfaces.
 */
export function luxToThreeIntensity(lux: number): number {
  const safeLux = Math.max(0, lux);
  return (safeLux / 100000) * 2.45;
}

/**
 * Convert luminous flux (lumens) of an omnidirectional emitter (e.g. fire brazier)
 * to candelas (lm / 4pi) and calibrated Three.js PointLight intensity.
 */
export function lumensToPointIntensity(lumens: number): number {
  const safeLumens = Math.max(0, lumens);
  return (safeLumens / (4 * Math.PI)) * 0.14;
}

/**
 * Henyey-Greenstein Mie scattering phase function.
 * cosTheta = dot(viewDir, lightDir), g in (-1, 1) anisotropy (0.65-0.8 for misty air).
 */
export function henyeyGreensteinMie(cosTheta: number, g = 0.72): number {
  const clampedCos = Math.max(-1, Math.min(1, cosTheta));
  const clampedG = Math.max(-0.95, Math.min(0.95, g));
  const g2 = clampedG * clampedG;
  const denom = Math.pow(1 + g2 - 2 * clampedG * clampedCos, 1.5);
  return (1 - g2) / (4 * Math.PI * Math.max(denom, 1e-4));
}

/**
 * Distance-clamped froxel fog density profile:
 * Keeps density near zero close to the camera (< nearClearDist) to protect
 * target/bot silhouette readability, ramps smoothly, and clamps at farClampDist.
 */
export function computeNearClampedFogDensity(
  distance: number,
  baseDensity: number,
  nearClearDist = 8.0,
  farClampDist = 68.0
): number {
  if (distance <= nearClearDist) return 0;
  const ramp = Math.min(1, (distance - nearClearDist) / 14.0);
  const smoothRamp = ramp * ramp * (3 - 2 * ramp);
  const clampedDist = Math.min(distance, farClampDist) - nearClearDist;
  return (1 - Math.exp(-baseDensity * clampedDist * smoothRamp));
}

export function applyGraphicsPreset(current: GraphicsConfig, preset: GraphicsPreset): GraphicsConfig {
  return {
    ...current,
    ...GRAPHICS_PRESETS[preset],
  };
}
