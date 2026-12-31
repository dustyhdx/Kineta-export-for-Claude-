import * as THREE from 'three';
import { kelvinToRgb, type PhysicalLightPreset } from './graphicsConfig';

/**
 * Volumetric Lighting & Atmosphere Rig:
 * - Physical Rayleigh/Mie scattering sky dome aligned to directional Sun/Moon.
 * - Froxel-style raymarched volumetric light shafts (distance-clamped god rays +
 *   Henyey-Greenstein Mie forward scattering) streaming through the brutalist sky-arch
 *   and monolith corridors, with near-camera density clamped low to protect silhouettes.
 */
export class VolumetricAtmosphere {
  public readonly group = new THREE.Group();
  public readonly sunDirection = new THREE.Vector3(0.45, 0.55, 0.65).normalize();

  private skyMesh: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private shaftsGroup = new THREE.Group();
  private shaftMat: THREE.ShaderMaterial;
  private froxelFogPlanes: THREE.Mesh[] = [];
  private froxelMat: THREE.ShaderMaterial;
  private enabled = true;

  private _sunColor = new THREE.Color();
  private _zenithColor = new THREE.Color();
  private _horizonColor = new THREE.Color();

  constructor(preset: PhysicalLightPreset) {
    // 1. Physical Sky Dome with Rayleigh gradient & Mie sun/moon aureole
    const skyGeo = new THREE.SphereGeometry(210, 28, 18);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: this.sunDirection.clone() },
        uSunColor: { value: new THREE.Color(0xfff1dc) },
        uZenithColor: { value: new THREE.Color(preset.skyZenithHex) },
        uHorizonColor: { value: new THREE.Color(preset.skyHorizonHex) },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uZenithColor;
        uniform vec3 uHorizonColor;
        varying vec3 vWorldDir;

        float hgMie(float cosTheta, float g) {
          float g2 = g * g;
          return (1.0 - g2) / (4.0 * 3.14159265 * pow(max(1.0 + g2 - 2.0 * g * cosTheta, 0.001), 1.5));
        }

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 4; i++) {
            v += a * noise2(p);
            p = rot * p * 2.05 + vec2(17.1, 31.7);
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 sky = mix(uHorizonColor, uZenithColor, pow(h, 0.54));

          // Brooding STRAFTAT overcast cloud deck projected on upper hemisphere
          if (dir.y > 0.01) {
            vec2 cloudUv = dir.xz / (dir.y + 0.24) * 1.15 + vec2(uTime * 0.009, uTime * 0.004);
            float n1 = fbm(cloudUv);
            float n2 = fbm(cloudUv * 2.3 - vec2(uTime * 0.012, 0.0));
            float cloudMask = smoothstep(0.36, 0.78, n1 * 0.72 + n2 * 0.28);
            float horizonFade = smoothstep(0.02, 0.24, dir.y);
            vec3 cloudDark = mix(uZenithColor, vec3(0.28, 0.30, 0.24), 0.42);
            vec3 cloudBright = mix(uHorizonColor, uSunColor, 0.45);
            vec3 cloudCol = mix(cloudBright, cloudDark, smoothstep(0.42, 0.82, n1));
            sky = mix(sky, cloudCol, cloudMask * horizonFade * 0.68);
          }

          // Mie atmospheric aureole + crisp solar/lunar disc breaking through overcast clouds
          float cosTheta = dot(dir, normalize(uSunDir));
          float mie = hgMie(cosTheta, 0.76) * 0.28;
          float disc = smoothstep(0.9982, 0.9994, cosTheta) * 2.1;
          sky += uSunColor * (mie + disc);

          // Subtle lower horizon haze band
          float band = exp(-abs(dir.y) * 9.0) * 0.14;
          sky += uSunColor * band;

          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, this.skyMat);
    this.skyMesh.frustumCulled = false;
    this.group.add(this.skyMesh);

    // 2. Volumetric God-Ray Shafts (distance-clamped, low near-camera density, 3D froxel noise)
    this.shaftMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: this.sunDirection.clone() },
        uLightColor: { value: new THREE.Color(0xffe8c4) },
        uIntensity: { value: preset.godRayIntensity },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uLightColor;
        uniform float uIntensity;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;

        float hash31(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }

        float noise3(vec3 p) {
          vec3 i = floor(p);
          vec3 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x),
                mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
            mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
                mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y),
            f.z
          );
        }

        float hgMie(float cosTheta, float g) {
          float g2 = g * g;
          return (1.0 - g2) / (4.0 * 3.14159265 * pow(max(1.0 + g2 - 2.0 * g * cosTheta, 0.002), 1.5));
        }

        void main() {
          vec3 viewVec = vWorldPos - cameraPosition;
          float viewDist = length(viewVec);
          vec3 viewDir = viewVec / max(viewDist, 0.001);

          // Near-camera density clamp (protects silhouette readability) + far clamp
          float nearFade = smoothstep(7.5, 19.0, viewDist);
          float farFade = 1.0 - smoothstep(46.0, 82.0, viewDist);

          // Soft shaft edge & height falloff
          float radial = smoothstep(0.0, 0.45, vUv.x) * smoothstep(1.0, 0.55, vUv.x);
          float vertical = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
          float edgeFresnel = pow(abs(dot(normalize(vWorldNormal), -viewDir)), 0.75);

          // 3D froxel-cell drifting volumetric mist modulation
          vec3 froxelCoord = vWorldPos * 0.11 + vec3(uTime * 0.06, -uTime * 0.03, uTime * 0.04);
          float fbm = noise3(froxelCoord) * 0.65 + noise3(froxelCoord * 2.1) * 0.35;

          // Henyey-Greenstein Mie forward scatter toward sun/moon
          float cosTheta = dot(viewDir, normalize(uSunDir));
          float mieBoost = 0.55 + clamp(hgMie(cosTheta, 0.68) * 1.1, 0.0, 1.35);

          float alpha = radial * vertical * edgeFresnel * nearFade * farFade * (0.45 + fbm * 0.75) * mieBoost * uIntensity * 0.16;
          if (alpha < 0.002) discard;

          gl_FragColor = vec4(uLightColor * alpha, alpha);
        }
      `,
    });

    // Place 7 architectural volumetric shafts streaming past the brutalist sky-arch & side corridors
    const shaftSpecs: [number, number, number, number, number][] = [
      [-10.5, 13.5, -22.5, 6.2, 26],
      [0.0, 14.5, -23.5, 7.6, 28],
      [10.5, 13.5, -22.5, 6.2, 26],
      [-19.5, 11.5, -5.0, 5.4, 22],
      [19.5, 11.5, -5.0, 5.4, 22],
      [-13.5, 12.0, 11.0, 5.8, 22],
      [13.5, 12.0, 11.0, 5.8, 22],
    ];
    for (const [sx, sy, sz, width, height] of shaftSpecs) {
      const pair = new THREE.Group();
      pair.position.set(sx, sy, sz);
      const planeGeo = new THREE.PlaneGeometry(width, height);
      const p1 = new THREE.Mesh(planeGeo, this.shaftMat);
      const p2 = new THREE.Mesh(planeGeo, this.shaftMat);
      p2.rotation.y = Math.PI / 2;
      pair.add(p1, p2);
      this.shaftsGroup.add(pair);
    }
    this.group.add(this.shaftsGroup);

    // 3. Low-lying Volumetric Froxel Mist Slices (distant horizon & courtyard depth, clamped clear near camera)
    this.froxelMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uFogColor: { value: new THREE.Color(preset.fogHex) },
        uSunColor: { value: new THREE.Color(0xffe8c4) },
        uSunDir: { value: this.sunDirection.clone() },
        uDensity: { value: 1.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uFogColor;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        uniform float uDensity;
        varying vec2 vUv;
        varying vec3 vWorldPos;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }

        void main() {
          vec3 viewVec = vWorldPos - cameraPosition;
          float dist = length(viewVec);
          vec3 viewDir = viewVec / max(dist, 0.001);

          // Strict near-camera clear zone (0 density under 11m!) so silhouettes stay razor sharp
          float nearClear = smoothstep(11.0, 26.0, dist);
          float radial = 1.0 - smoothstep(0.25, 0.5, length(vUv - 0.5));
          float n = noise2(vWorldPos.xz * 0.065 + vec2(uTime * 0.05, uTime * 0.03));

          float mie = pow(max(dot(viewDir, normalize(uSunDir)), 0.0), 4.0) * 0.45;
          vec3 col = mix(uFogColor, uSunColor, mie);
          float alpha = nearClear * radial * (0.35 + n * 0.65) * 0.14 * uDensity;
          if (alpha < 0.002) discard;

          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    const mistGeo = new THREE.PlaneGeometry(76, 76);
    const heights = [1.4, 4.2, 8.5];
    for (const hy of heights) {
      const slice = new THREE.Mesh(mistGeo, this.froxelMat);
      slice.rotation.x = -Math.PI / 2;
      slice.position.set(0, hy, -4);
      this.froxelFogPlanes.push(slice);
      this.group.add(slice);
    }

    this.applyPreset(preset, true);
  }

  public applyPreset(preset: PhysicalLightPreset, volumetricEnabled: boolean): void {
    this.enabled = volumetricEnabled;

    const elev = THREE.MathUtils.degToRad(preset.sunElevationDeg);
    const azim = THREE.MathUtils.degToRad(preset.sunAzimuthDeg);
    this.sunDirection
      .set(
        Math.cos(elev) * Math.sin(azim),
        Math.sin(elev),
        -Math.cos(elev) * Math.cos(azim)
      )
      .normalize();

    const rgb = kelvinToRgb(preset.sunKelvin);
    this._sunColor.setRGB(rgb.r, rgb.g, rgb.b);
    this._zenithColor.setHex(preset.skyZenithHex);
    this._horizonColor.setHex(preset.skyHorizonHex);

    this.skyMat.uniforms.uSunDir.value.copy(this.sunDirection);
    this.skyMat.uniforms.uSunColor.value.copy(this._sunColor);
    this.skyMat.uniforms.uZenithColor.value.copy(this._zenithColor);
    this.skyMat.uniforms.uHorizonColor.value.copy(this._horizonColor);

    this.shaftMat.uniforms.uSunDir.value.copy(this.sunDirection);
    this.shaftMat.uniforms.uLightColor.value.copy(this._sunColor);
    this.shaftMat.uniforms.uIntensity.value = preset.godRayIntensity;

    // Align volumetric light shafts along the directional sun/moon vector
    const up = new THREE.Vector3(0, 1, 0);
    const quat = new THREE.Quaternion().setFromUnitVectors(up, this.sunDirection);
    for (const child of this.shaftsGroup.children) {
      child.quaternion.copy(quat);
    }

    this.froxelMat.uniforms.uFogColor.value.setHex(preset.fogHex);
    this.froxelMat.uniforms.uSunColor.value.copy(this._sunColor);
    this.froxelMat.uniforms.uSunDir.value.copy(this.sunDirection);

    this.shaftsGroup.visible = volumetricEnabled;
    for (const slice of this.froxelFogPlanes) {
      slice.visible = volumetricEnabled;
    }
  }

  public update(elapsedSec: number, cameraPos: THREE.Vector3): void {
    this.skyMesh.position.copy(cameraPos);
    this.skyMat.uniforms.uTime.value = elapsedSec;
    if (!this.enabled) return;
    this.shaftMat.uniforms.uTime.value = elapsedSec;
    this.froxelMat.uniforms.uTime.value = elapsedSec;
  }

  public dispose(): void {
    this.skyMesh.geometry.dispose();
    this.skyMat.dispose();
    this.shaftMat.dispose();
    this.froxelMat.dispose();
    this.shaftsGroup.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).geometry.dispose();
      }
    });
    if (this.froxelFogPlanes[0]) {
      this.froxelFogPlanes[0].geometry.dispose();
    }
  }
}
