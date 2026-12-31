import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { VHS_CAMCORDER_SHADER, computeVhsRenderResolution } from './vhsShader';

const VELOCITY_BLUR_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uRadialStrength: { value: 0.0 },
    uYawStrength: { value: 0.0 },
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
    uniform float uRadialStrength;
    uniform float uYawStrength;
    varying vec2 vUv;

    void main() {
      vec2 centered = vUv - vec2(0.5);
      float dist = length(centered);
      // Keep center crosshair zone 100% razor-sharp for competitive aim readability
      float edgeMask = smoothstep(0.18, 0.72, dist);

      vec2 blurVec = centered * uRadialStrength * edgeMask + vec2(uYawStrength * edgeMask, 0.0);
      float mag = length(blurVec);

      if (mag < 0.0005) {
        gl_FragColor = texture2D(tDiffuse, vUv);
        return;
      }

      vec4 accum = texture2D(tDiffuse, vUv) * 0.32;
      accum += texture2D(tDiffuse, clamp(vUv - blurVec * 0.35, 0.001, 0.999)) * 0.24;
      accum += texture2D(tDiffuse, clamp(vUv - blurVec * 0.70, 0.001, 0.999)) * 0.18;
      accum += texture2D(tDiffuse, clamp(vUv + blurVec * 0.35, 0.001, 0.999)) * 0.16;
      accum += texture2D(tDiffuse, clamp(vUv + blurVec * 0.70, 0.001, 0.999)) * 0.10;
      gl_FragColor = accum;
    }
  `,
};

export interface PostRenderFlags {
  bloom: boolean;
  motionBlur: boolean;
  vhsEnabled: boolean;
  vhsIntensity: number;
  vhsDownsample: boolean;
}

/**
 * HDR + VHS Camcorder Post-Processing Pipeline (World Layer Only):
 * - HalfFloat HDR render buffer (on GPU) or lightweight single-pass target (on software WebGL when VHS enabled)
 * - Restrained UnrealBloomPass (GPU only, threshold 1.05)
 * - Center-clear peripheral velocity motion blur
 * - OutputPass (ACESFilmic / AgX tone mapping + sRGB)
 * - Authentic 1990s VHS Camcorder ShaderPass (chromatic aberration, chroma bleed, scanlines,
 *   tracking tear, 100ms movement-jitter pulse, minimal <4% barrel distortion, optional 540p downsample)
 * - React HUD / crosshair / speedometer / OSD render crisply ABOVE this canvas layer.
 */
export class PostProcessPipeline {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.Camera;
  private isSoftwareGl: boolean;
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass | null = null;
  private motionBlurPass: ShaderPass | null = null;
  private vhsPass: ShaderPass;
  private renderTarget: THREE.WebGLRenderTarget;
  private radialStrength = 0;
  private yawStrength = 0;
  private baseWidth: number;
  private baseHeight: number;
  private basePixelRatio = 1;
  private currentDownsample = false;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    width: number,
    height: number,
    isSoftwareGl: boolean
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.isSoftwareGl = isSoftwareGl;
    this.baseWidth = width;
    this.baseHeight = height;

    this.renderTarget = new THREE.WebGLRenderTarget(
      width,
      height,
      isSoftwareGl
        ? { type: THREE.UnsignedByteType }
        : { type: THREE.HalfFloatType, samples: 2 }
    );
    this.composer = new EffectComposer(renderer, this.renderTarget);

    const renderPass = new RenderPass(scene, camera);
    this.composer.addPass(renderPass);

    if (!isSoftwareGl) {
      // Restrained lens bloom: threshold > 1.0 guarantees sunlit concrete never blows out
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        0.34,
        0.42,
        1.05
      );
      this.composer.addPass(this.bloomPass);

      this.motionBlurPass = new ShaderPass(VELOCITY_BLUR_SHADER);
      this.composer.addPass(this.motionBlurPass);
    }

    const outputPass = new OutputPass();
    this.composer.addPass(outputPass);

    this.vhsPass = new ShaderPass(VHS_CAMCORDER_SHADER);
    this.vhsPass.uniforms.uResolution.value.set(width, height);
    this.composer.addPass(this.vhsPass);
  }

  public updateMotion(horizontalSpeedMs: number, yawVelocityRadPerSec: number): void {
    const speedExcess = Math.max(0, horizontalSpeedMs - 11.5);
    this.radialStrength = Math.min(0.022, speedExcess * 0.0014);
    this.yawStrength = THREE.MathUtils.clamp(yawVelocityRadPerSec * 0.0018, -0.014, 0.014);
    if (this.motionBlurPass) {
      this.motionBlurPass.uniforms.uRadialStrength.value = this.radialStrength;
      this.motionBlurPass.uniforms.uYawStrength.value = this.yawStrength;
    }
  }

  public updateVhsUniforms(elapsedSec: number, intensity: number, jitterPulse: number): void {
    this.vhsPass.uniforms.uTime.value = elapsedSec;
    this.vhsPass.uniforms.uIntensity.value = intensity;
    this.vhsPass.uniforms.uJitterPulse.value = jitterPulse;
  }

  public setSize(width: number, height: number, pixelRatio: number, downsample = this.currentDownsample): void {
    this.baseWidth = width;
    this.baseHeight = height;
    this.basePixelRatio = pixelRatio;
    this.currentDownsample = downsample;

    const target = computeVhsRenderResolution(width, height, downsample);
    const effectivePr = downsample ? 1 : pixelRatio;
    this.composer.setPixelRatio(effectivePr);
    this.composer.setSize(target.width, target.height);
    if (this.bloomPass) {
      this.bloomPass.setSize(target.width, target.height);
    }
    this.vhsPass.uniforms.uResolution.value.set(target.width, target.height);
  }

  public render(flags: PostRenderFlags): void {
    const vhsActive = flags.vhsEnabled && flags.vhsIntensity > 0.005;
    const downsampleActive = vhsActive && flags.vhsDownsample;

    if (downsampleActive !== this.currentDownsample) {
      this.setSize(this.baseWidth, this.baseHeight, this.basePixelRatio, downsampleActive);
    }

    const gpuHeavyActive = !this.isSoftwareGl && (flags.bloom || flags.motionBlur);
    const useComposer = gpuHeavyActive || vhsActive;

    if (!useComposer) {
      this.renderer.render(this.scene, this.camera);
      return;
    }

    if (this.bloomPass) {
      this.bloomPass.enabled = !this.isSoftwareGl && flags.bloom;
    }
    if (this.motionBlurPass) {
      const hasMotion = this.radialStrength > 0.0008 || Math.abs(this.yawStrength) > 0.0008;
      this.motionBlurPass.enabled = !this.isSoftwareGl && flags.motionBlur && hasMotion;
    }
    this.vhsPass.enabled = vhsActive;
    this.composer.render();
  }

  public dispose(): void {
    this.bloomPass?.dispose();
    this.motionBlurPass?.dispose();
    this.vhsPass.dispose();
    this.renderTarget.dispose();
    this.composer.dispose();
  }
}
