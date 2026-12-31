import * as THREE from 'three';

/**
 * Pure helper computing optional 480p/540p VHS camcorder render buffer resolution
 * while preserving exact viewport aspect ratio.
 */
export function computeVhsRenderResolution(
  viewportWidth: number,
  viewportHeight: number,
  downsampleEnabled: boolean
): { width: number; height: number } {
  const safeW = Math.max(320, Math.round(viewportWidth));
  const safeH = Math.max(240, Math.round(viewportHeight));
  if (!downsampleEnabled || safeH <= 540) {
    return { width: safeW, height: safeH };
  }
  const targetH = 540;
  const targetW = Math.max(320, Math.round((safeW / safeH) * targetH));
  return { width: targetW, height: targetH };
}

/**
 * Authentic 1990s Handheld VHS Camcorder Post-Processing Shader
 * Applied strictly to the 3D world WebGL layer; UI/HUD renders crisply above it.
 *
 * Features scaled smoothly by uIntensity (0..1) + movement-triggered uJitterPulse (0..1):
 * - Minimal barrel distortion (< 5% curvature)
 * - Radial horizontal RGB chromatic aberration + analog chroma bleed smear
 * - Fine horizontal scanlines + odd/even interlaced field jitter
 * - Monochrome analog tape grain + periodic horizontal tracking tear bands + 100ms impact jitter pulse
 * - Slightly crushed blacks, muted analog midtones, restrained emissive highlight glow, light vignette
 */
export const VHS_CAMCORDER_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0.0 },
    uIntensity: { value: 0.78 },
    uJitterPulse: { value: 0.0 },
    uResolution: { value: new THREE.Vector2(1440, 900) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uIntensity;
    uniform float uJitterPulse;
    uniform vec2 uResolution;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    float hash11(float p) {
      p = fract(p * 0.1031);
      p *= p + 33.33;
      p *= p + p;
      return fract(p);
    }

    vec3 rgbToYiq(vec3 c) {
      return vec3(
        dot(c, vec3(0.299, 0.587, 0.114)),
        dot(c, vec3(0.596, -0.274, -0.322)),
        dot(c, vec3(0.211, -0.523, 0.312))
      );
    }

    vec3 yiqToRgb(vec3 yiq) {
      return vec3(
        dot(yiq, vec3(1.0, 0.956, 0.621)),
        dot(yiq, vec3(1.0, -0.272, -0.647)),
        dot(yiq, vec3(1.0, -1.106, 1.703))
      );
    }

    void main() {
      float intensity = clamp(uIntensity, 0.0, 1.0);
      if (intensity <= 0.001 && uJitterPulse <= 0.001) {
        gl_FragColor = texture2D(tDiffuse, vUv);
        return;
      }

      // Smooth perceptual curve so 60%-80% already hits hard with deep-fried grit while 0% stays clean
      float fry = pow(intensity, 0.82);

      // 1. Barrel Distortion (kept under 4.8% max curvature to protect crosshair aim accuracy)
      vec2 centered = vUv - 0.5;
      float r2 = dot(centered, centered);
      float distort = 0.046 * fry;
      vec2 uv = centered * (1.0 + distort * r2) + 0.5;

      // Dark CRT overscan frame if barrel pushes outside [0,1]
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
        gl_FragColor = vec4(0.015, 0.015, 0.02, 1.0);
        return;
      }

      // 2. Aggressive Interlaced Jitter + Drifting Tracking Tear + 100ms Movement Glitch Pulse
      float lineIdx = floor(uv.y * min(uResolution.y, 480.0));
      float oddField = mod(lineIdx + floor(uTime * 30.0), 2.0);
      float interlaceShift = (oddField - 0.5) * 0.0015 * fry;

      // Periodic horizontal VHS tracking tear band (more noticeable & crunchy)
      float tearPhase = fract(uTime * 0.21);
      float tearActive = step(0.76, tearPhase);
      float tearY = fract(uTime * 0.49);
      float tearMask = smoothstep(0.06, 0.0, abs(uv.y - tearY)) * tearActive;
      float tearNoise = (hash11(lineIdx + floor(uTime * 60.0)) - 0.5) * 2.0;
      float tearOffset = tearMask * tearNoise * 0.026 * fry;

      // Movement-triggered 100ms tracking-jitter pulse (dash, wall-kick, hard landing, slingshot)
      float pulseBand = smoothstep(0.32, 0.0, abs(uv.y - fract(uTime * 4.3 + 0.3))) + 0.45;
      float pulseOffset = uJitterPulse * pulseBand * tearNoise * 0.028 * max(fry, 0.55);

      uv.x = clamp(uv.x + interlaceShift + tearOffset + pulseOffset, 0.001, 0.999);

      // 3. Heavy Radial Horizontal Chromatic Aberration + Wide YIQ Chroma Bleed
      float edgeFactor = 0.42 + 1.85 * smoothstep(0.04, 0.62, length(centered));
      float caShift = (0.0044 * fry + 0.0068 * uJitterPulse) * edgeFactor;

      float rChan = texture2D(tDiffuse, vec2(clamp(uv.x + caShift, 0.001, 0.999), uv.y)).r;
      float gChan = texture2D(tDiffuse, uv).g;
      float bChan = texture2D(tDiffuse, vec2(clamp(uv.x - caShift, 0.001, 0.999), uv.y)).b;
      vec3 baseCol = vec3(rChan, gChan, bChan);

      // Wide horizontal analog chroma bleed (low-bandwidth VHS I/Q smear)
      float bleedStep = 0.0072 * fry;
      vec3 leftSample = texture2D(tDiffuse, vec2(clamp(uv.x - bleedStep, 0.001, 0.999), uv.y)).rgb;
      vec3 rightSample = texture2D(tDiffuse, vec2(clamp(uv.x + bleedStep, 0.001, 0.999), uv.y)).rgb;
      vec3 yiqCenter = rgbToYiq(baseCol);
      vec3 yiqBlur = rgbToYiq((leftSample + rightSample) * 0.5);
      // Keep luma sharp while heavily smearing & boosting chroma channels
      vec3 col = yiqToRgb(vec3(
        yiqCenter.x,
        mix(yiqCenter.y, yiqBlur.y, 0.80 * fry) * (1.0 + 0.25 * fry),
        mix(yiqCenter.z, yiqBlur.z, 0.80 * fry) * (1.0 + 0.25 * fry)
      ));

      // 4. Deep-Fried Unsharp Mask / Over-Sharpened Re-Encode Edge Ringing
      vec2 texel = vec2(1.75) / max(uResolution, vec2(320.0, 240.0));
      vec3 nUp = texture2D(tDiffuse, clamp(uv + vec2(0.0, texel.y), 0.001, 0.999)).rgb;
      vec3 nDn = texture2D(tDiffuse, clamp(uv - vec2(0.0, texel.y), 0.001, 0.999)).rgb;
      vec3 nLt = texture2D(tDiffuse, clamp(uv - vec2(texel.x, 0.0), 0.001, 0.999)).rgb;
      vec3 nRt = texture2D(tDiffuse, clamp(uv + vec2(texel.x, 0.0), 0.001, 0.999)).rgb;
      vec3 blur4 = (nUp + nDn + nLt + nRt) * 0.25;
      vec3 edgeDetail = baseCol - blur4;
      col += edgeDetail * (1.55 * fry);

      // Hot horizontal highlight bloom / overdriven tape smear on neon & sunlit edges
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      float brightHalo = smoothstep(0.66, 0.98, luma);
      col += ((leftSample + rightSample) * 0.5) * brightHalo * 0.28 * fry;

      // 5. Deep-Fried Color Grading: Crushed Blacks, Punchy Contrast S-Curve, Overdriven Saturation & Bit-Crush
      vec3 graded = max(col, 0.0);
      // Crush shadows & push highlights hot
      float crush = 0.068 * fry;
      graded = max(graded - vec3(crush), 0.0) / max(1.0 - crush, 0.01);
      // High-contrast gamma punch + subtle hot-orange/acid-green brutalist split
      graded = pow(clamp(graded, 0.0, 1.0), vec3(1.0 + 0.30 * fry)) * (1.0 + 0.26 * fry);
      // Crank saturation up for deep-fried crunch
      float gLuma = dot(graded, vec3(0.299, 0.587, 0.114));
      graded = mix(vec3(gLuma), graded, 1.0 + 0.68 * fry);
      // Slight warm overdriven highlights + gritty greenish-slate shadows
      graded += vec3(0.032, 0.014, -0.022) * smoothstep(0.45, 1.0, gLuma) * fry;
      graded += vec3(-0.018, 0.012, 0.016) * (1.0 - gLuma) * fry;

      // Subtle posterization / 4-bit color quantization crunch (hallmark deep-fried artifact)
      float quantLevels = mix(36.0, 11.0, fry);
      vec3 posterized = floor(clamp(graded, 0.0, 1.0) * quantLevels + 0.5) / quantLevels;
      graded = mix(graded, posterized, 0.44 * fry);
      col = mix(col, graded, fry);

      // 6. Bolder Scanlines + Subtle 8x8 Macroblock Compression Grit
      float scan = sin(uv.y * min(uResolution.y, 440.0) * 3.14159265) * 0.5 + 0.5;
      col *= 1.0 - (1.0 - scan) * 0.23 * fry;

      vec2 blockCell = floor(uv * vec2(120.0, 72.0));
      float blockArtifact = (hash12(blockCell + floor(uTime * 12.0)) - 0.5) * 0.048 * fry;
      col += vec3(blockArtifact);

      // 7. Coarse Gritty Analog Film/VHS Grain + Chroma Speckle + Tracking Snow
      vec2 grainCoord = floor(uv * vec2(480.0, 270.0));
      float tSeed = fract(uTime * 27.3) * 100.0;
      float grainLuma = hash12(grainCoord + tSeed) - 0.5;
      vec3 chromaGrain = vec3(
        hash12(grainCoord + tSeed + 17.1) - 0.5,
        grainLuma,
        hash12(grainCoord + tSeed + 41.7) - 0.5
      );
      col += mix(vec3(grainLuma), chromaGrain, 0.45) * (0.125 * fry + 0.08 * uJitterPulse);
      col += vec3(0.36) * tearMask * max(0.0, tearNoise) * fry;

      // 8. Heavy Camcorder Lens Vignette
      float vig = 1.0 - smoothstep(0.32, 0.84, length(centered)) * 0.46 * fry;
      col *= vig;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};
