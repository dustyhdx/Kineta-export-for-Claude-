import * as THREE from 'three';

/**
 * Generates a procedural 4x4 (16-frame) soft smoke flipbook CanvasTexture (zero 404s).
 */
function createFlipbookSmokeTexture(): THREE.CanvasTexture {
  const size = 512;
  const cells = 4;
  const cellSize = size / cells;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  for (let frame = 0; frame < 16; frame++) {
    const col = frame % cells;
    const row = Math.floor(frame / cells);
    const cx = col * cellSize + cellSize * 0.5;
    const cy = row * cellSize + cellSize * 0.5;
    const life = frame / 15;
    const radiusBase = cellSize * (0.18 + life * 0.24);
    const puffAlpha = Math.sin(life * Math.PI) * 0.34;

    // Compose 6 billowing overlapping smoke lobes per frame
    for (let lobe = 0; lobe < 6; lobe++) {
      const ang = (lobe / 6) * Math.PI * 2 + life * 1.4;
      const spread = radiusBase * (0.32 + 0.25 * Math.sin(lobe * 2.1 + life * 3.0));
      const lx = cx + Math.cos(ang) * spread;
      const ly = cy + Math.sin(ang) * spread;
      const r = radiusBase * (0.55 + (lobe % 3) * 0.16);
      const grad = ctx.createRadialGradient(lx, ly, r * 0.08, lx, ly, r);
      grad.addColorStop(0, `rgba(215, 220, 228, ${puffAlpha.toFixed(3)})`);
      grad.addColorStop(0.55, `rgba(150, 158, 170, ${(puffAlpha * 0.45).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(90, 96, 108, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(lx, ly, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  return tex;
}

/**
 * GPU-driven atmospheric & fire VFX suite:
 * - GPU Rain streaks (vertex-shader simulated, angled wind, soft ground/near fade)
 * - GPU Drifting sunlit Dust motes (Mie-brightened, near-camera clamped clear)
 * - GPU Rising Fire Embers swirling above industrial burn braziers (2400K glow)
 * - 4x4 Flipbook Smoke sprites rising smoothly above braziers with soft fade
 * - Subtle Heat Shimmer distortion plumes hovering directly above each fire brazier
 */
export class GpuVfxSystem {
  public readonly group = new THREE.Group();
  private rainMat: THREE.ShaderMaterial;
  private dustMat: THREE.ShaderMaterial;
  private emberMat: THREE.ShaderMaterial;
  private smokeMat: THREE.ShaderMaterial;
  private heatMat: THREE.ShaderMaterial;
  private smokeTex: THREE.CanvasTexture;
  private smokePlanes: THREE.Mesh[] = [];
  private heatPlanes: THREE.Mesh[] = [];
  private disposables: THREE.BufferGeometry[] = [];
  private enabled = true;

  constructor(brazierPositions: THREE.Vector3[]) {
    // 1. GPU Rain System (1,350 vertex-simulated falling streaks)
    const rainCount = 1350;
    const rainGeo = new THREE.BufferGeometry();
    const rainPos = new Float32Array(rainCount * 3);
    const rainSeeds = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount; i++) {
      rainPos[i * 3] = (Math.random() * 2 - 1) * 34;
      rainPos[i * 3 + 1] = Math.random() * 26;
      rainPos[i * 3 + 2] = (Math.random() * 2 - 1) * 34;
      rainSeeds[i * 3] = 16.0 + Math.random() * 8.0; // fall speed
      rainSeeds[i * 3 + 1] = Math.random(); // phase
      rainSeeds[i * 3 + 2] = 0.5 + Math.random() * 0.7; // opacity scale
    }
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    rainGeo.setAttribute('aSeed', new THREE.BufferAttribute(rainSeeds, 3));
    this.disposables.push(rainGeo);

    this.rainMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(0xcde2f7) },
        uPixelRatio: { value: 1 },
      },
      vertexShader: `
        attribute vec3 aSeed;
        uniform float uTime;
        uniform float uPixelRatio;
        varying float vAlpha;
        void main() {
          vec3 p = position;
          float h = 26.0;
          p.y = mod(p.y - uTime * aSeed.x, h);
          p.x += sin(uTime * 0.5 + aSeed.y * 6.28) * 0.35 - (h - p.y) * 0.045;
          vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
          float dist = -mvPos.z;
          // Soft-particle ground fade + near-camera clear zone
          float groundFade = smoothstep(0.0, 1.4, p.y);
          float nearFade = smoothstep(2.5, 6.5, dist);
          float farFade = 1.0 - smoothstep(26.0, 48.0, dist);
          vAlpha = groundFade * nearFade * farFade * aSeed.z * 0.32;
          gl_PointSize = clamp((28.0 * uPixelRatio) / max(dist, 1.0), 1.5, 9.0);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          // Elongated vertical raindrop streak inside point sprite
          vec2 uv = gl_PointCoord - 0.5;
          float streak = exp(-uv.x * uv.x * 42.0) * exp(-uv.y * uv.y * 4.5);
          float a = streak * vAlpha;
          if (a < 0.005) discard;
          gl_FragColor = vec4(uColor, a);
        }
      `,
    });
    const rainPoints = new THREE.Points(rainGeo, this.rainMat);
    rainPoints.frustumCulled = false;
    this.group.add(rainPoints);

    // 2. GPU Drifting Dust Motes (420 floating backlit atmospheric particles)
    const dustCount = 420;
    const dustGeo = new THREE.BufferGeometry();
    const dustPos = new Float32Array(dustCount * 3);
    const dustSeeds = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = (Math.random() * 2 - 1) * 30;
      dustPos[i * 3 + 1] = 0.8 + Math.random() * 14;
      dustPos[i * 3 + 2] = (Math.random() * 2 - 1) * 30;
      dustSeeds[i * 3] = Math.random() * Math.PI * 2;
      dustSeeds[i * 3 + 1] = 0.35 + Math.random() * 0.85;
      dustSeeds[i * 3 + 2] = 0.7 + Math.random() * 1.1;
    }
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(dustSeeds, 3));
    this.disposables.push(dustGeo);

    this.dustMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(0xfff0d6) },
        uPixelRatio: { value: 1 },
      },
      vertexShader: `
        attribute vec3 aSeed;
        uniform float uTime;
        uniform float uPixelRatio;
        varying float vAlpha;
        void main() {
          vec3 p = position;
          float t = uTime * aSeed.y + aSeed.x;
          p.x += sin(t * 0.45) * 1.3;
          p.y += cos(t * 0.35) * 0.65;
          p.z += sin(t * 0.38 + 1.7) * 1.1;
          vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
          float dist = -mvPos.z;
          float nearFade = smoothstep(3.5, 9.5, dist);
          float farFade = 1.0 - smoothstep(28.0, 48.0, dist);
          float twinkle = 0.55 + 0.45 * sin(t * 2.1);
          vAlpha = nearFade * farFade * twinkle * 0.34;
          gl_PointSize = clamp((24.0 * aSeed.z * uPixelRatio) / max(dist, 1.0), 1.5, 6.5);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float soft = smoothstep(0.5, 0.08, d);
          float a = soft * vAlpha;
          if (a < 0.005) discard;
          gl_FragColor = vec4(uColor, a);
        }
      `,
    });
    const dustPoints = new THREE.Points(dustGeo, this.dustMat);
    dustPoints.frustumCulled = false;
    this.group.add(dustPoints);

    // 3. GPU Fire Embers swirling above industrial braziers
    const embersPerBrazier = 90;
    const totalEmbers = Math.max(1, brazierPositions.length) * embersPerBrazier;
    const emberGeo = new THREE.BufferGeometry();
    const emberOrigins = new Float32Array(totalEmbers * 3);
    const emberSeeds = new Float32Array(totalEmbers * 3);
    for (let b = 0; b < brazierPositions.length; b++) {
      const origin = brazierPositions[b];
      for (let i = 0; i < embersPerBrazier; i++) {
        const idx = b * embersPerBrazier + i;
        emberOrigins[idx * 3] = origin.x + (Math.random() * 2 - 1) * 0.55;
        emberOrigins[idx * 3 + 1] = origin.y + 0.9;
        emberOrigins[idx * 3 + 2] = origin.z + (Math.random() * 2 - 1) * 0.55;
        emberSeeds[idx * 3] = Math.random(); // phase offset
        emberSeeds[idx * 3 + 1] = 1.6 + Math.random() * 2.4; // rise speed
        emberSeeds[idx * 3 + 2] = 0.5 + Math.random() * 1.1; // swirl radius
      }
    }
    emberGeo.setAttribute('position', new THREE.BufferAttribute(emberOrigins, 3));
    emberGeo.setAttribute('aSeed', new THREE.BufferAttribute(emberSeeds, 3));
    this.disposables.push(emberGeo);

    this.emberMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: 1 },
      },
      vertexShader: `
        attribute vec3 aSeed;
        uniform float uTime;
        uniform float uPixelRatio;
        varying float vLife;
        void main() {
          float life = fract(aSeed.x + uTime * 0.24 * aSeed.y * 0.5);
          vLife = life;
          vec3 p = position;
          float angle = life * 7.5 + aSeed.x * 12.56;
          p.y += life * (3.2 + aSeed.y * 1.1);
          p.x += cos(angle) * aSeed.z * (0.35 + life * 0.9);
          p.z += sin(angle) * aSeed.z * (0.35 + life * 0.9);
          vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
          float dist = -mvPos.z;
          gl_PointSize = clamp((34.0 * (1.1 - life * 0.65) * uPixelRatio) / max(dist, 1.0), 2.0, 10.0);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        varying float vLife;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float glow = smoothstep(0.5, 0.04, d);
          float fade = smoothstep(0.0, 0.12, vLife) * smoothstep(1.0, 0.35, vLife);
          // 2800K white-gold core cooling to deep vermilion ember
          vec3 hot = vec3(2.2, 1.45, 0.55);
          vec3 cool = vec3(1.5, 0.28, 0.06);
          vec3 col = mix(hot, cool, vLife);
          float a = glow * fade;
          if (a < 0.01) discard;
          gl_FragColor = vec4(col, a);
        }
      `,
    });
    const emberPoints = new THREE.Points(emberGeo, this.emberMat);
    emberPoints.frustumCulled = false;
    this.group.add(emberPoints);

    // 4. 4x4 Flipbook Smoke Sprites above each brazier (soft ground/edge fade)
    this.smokeTex = createFlipbookSmokeTexture();
    this.smokeMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uAtlas: { value: this.smokeTex },
      },
      vertexShader: `
        varying vec2 vUv;
        varying float vWorldY;
        varying float vSeed;
        attribute float aPhase;
        void main() {
          vUv = uv;
          vSeed = aPhase;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldY = wp.y;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform sampler2D uAtlas;
        varying vec2 vUv;
        varying float vWorldY;
        varying float vSeed;

        vec4 sampleFrame(float frameIdx, vec2 uv) {
          float f = mod(floor(frameIdx), 16.0);
          float col = mod(f, 4.0);
          float row = floor(f / 4.0);
          vec2 cellUv = (vec2(col, row) + uv) / 4.0;
          return texture2D(uAtlas, cellUv);
        }

        void main() {
          float anim = fract(uTime * 0.22 + vSeed) * 16.0;
          float f0 = floor(anim);
          float blend = fract(anim);
          vec4 c0 = sampleFrame(f0, vUv);
          vec4 c1 = sampleFrame(f0 + 1.0, vUv);
          vec4 smoke = mix(c0, c1, blend);

          // Soft-particle vertical fade near brazier rim & sky dissipation
          float softFade = smoothstep(0.6, 2.2, vWorldY);
          float a = smoke.a * softFade * 0.65;
          if (a < 0.008) discard;
          gl_FragColor = vec4(smoke.rgb * 0.78, a);
        }
      `,
    });

    const smokeGeo = new THREE.PlaneGeometry(2.6, 3.8);
    const smokePhases = new Float32Array(smokeGeo.attributes.position.count).fill(0);
    smokeGeo.setAttribute('aPhase', new THREE.BufferAttribute(smokePhases, 1));
    this.disposables.push(smokeGeo);

    // 5. Subtle Heat Shimmer Plumes hovering directly above fire braziers
    this.heatMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec3 p = position;
          p.x += sin(uv.y * 10.0 - uTime * 9.5) * 0.08 * uv.y;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float wave1 = sin(vUv.y * 26.0 - uTime * 14.0 + sin(vUv.x * 12.0)) * 0.5 + 0.5;
          float wave2 = sin(vUv.y * 42.0 - uTime * 21.0 - vUv.x * 9.0) * 0.5 + 0.5;
          float radial = smoothstep(0.0, 0.45, vUv.x) * smoothstep(1.0, 0.55, vUv.x);
          float vert = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.1, vUv.y);
          float shimmer = (wave1 * 0.6 + wave2 * 0.4) * radial * vert;
          vec3 col = mix(vec3(1.2, 0.48, 0.12), vec3(1.0, 0.85, 0.65), vUv.y);
          float a = shimmer * 0.18;
          if (a < 0.005) discard;
          gl_FragColor = vec4(col, a);
        }
      `,
    });
    const heatGeo = new THREE.PlaneGeometry(1.7, 2.5, 4, 12);
    this.disposables.push(heatGeo);

    for (let i = 0; i < brazierPositions.length; i++) {
      const bp = brazierPositions[i];

      // 2 billboarded smoke sprites per brazier (staggered height & phase)
      for (let s = 0; s < 2; s++) {
        const sMesh = new THREE.Mesh(smokeGeo, this.smokeMat);
        sMesh.position.set(bp.x, bp.y + 2.3 + s * 1.4, bp.z);
        sMesh.userData.brazierIdx = i * 2 + s;
        this.smokePlanes.push(sMesh);
        this.group.add(sMesh);
      }

      // Heat shimmer plume hovering just over the fire bowl
      const hMesh = new THREE.Mesh(heatGeo, this.heatMat);
      hMesh.position.set(bp.x, bp.y + 1.85, bp.z);
      this.heatPlanes.push(hMesh);
      this.group.add(hMesh);
    }
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.group.visible = enabled;
  }

  public setPixelRatio(pr: number): void {
    this.rainMat.uniforms.uPixelRatio.value = pr;
    this.dustMat.uniforms.uPixelRatio.value = pr;
    this.emberMat.uniforms.uPixelRatio.value = pr;
  }

  public setSunTint(color: THREE.Color): void {
    this.dustMat.uniforms.uColor.value.copy(color).lerp(new THREE.Color(0xffffff), 0.35);
  }

  public update(elapsedSec: number, cameraPos: THREE.Vector3): void {
    if (!this.enabled) return;
    this.rainMat.uniforms.uTime.value = elapsedSec;
    this.dustMat.uniforms.uTime.value = elapsedSec;
    this.emberMat.uniforms.uTime.value = elapsedSec;
    this.smokeMat.uniforms.uTime.value = elapsedSec;
    this.heatMat.uniforms.uTime.value = elapsedSec;

    // Y-axis billboard smoke & heat shimmer toward camera
    for (let i = 0; i < this.smokePlanes.length; i++) {
      const m = this.smokePlanes[i];
      m.lookAt(cameraPos.x, m.position.y, cameraPos.z);
    }
    for (let i = 0; i < this.heatPlanes.length; i++) {
      const m = this.heatPlanes[i];
      m.lookAt(cameraPos.x, m.position.y, cameraPos.z);
    }
  }

  public dispose(): void {
    for (const g of this.disposables) g.dispose();
    this.rainMat.dispose();
    this.dustMat.dispose();
    this.emberMat.dispose();
    this.smokeMat.dispose();
    this.heatMat.dispose();
    this.smokeTex.dispose();
  }
}
