import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import type { ArenaBox, ArenaRamp, LaunchPad, SpeedPole, WeaponId } from './types';
import type { ArenaGeometry } from './physics';
import { kelvinToRgb, lumensToPointIntensity } from './graphicsConfig';
import { createStrafatTextureSet, type StrafatTextureSet } from './strafatTextures';

export interface BuiltArena {
  group: THREE.Group;
  geometry: ArenaGeometry;
  textures: StrafatTextureSet;
  poleRotors: THREE.Object3D[];
  padRings: THREE.Object3D[];
  brazierPositions: THREE.Vector3[];
  brazierLights: THREE.PointLight[];
  puddleGroup: THREE.Group;
  aoGroup: THREE.Group;
  rippleUniforms: { uTime: { value: number } };
  floorMaterial: THREE.MeshPhysicalMaterial;
  concreteMaterials: THREE.MeshStandardMaterial[];
  setWetReflections: (enabled: boolean) => void;
  setAmbientOcclusion: (enabled: boolean) => void;
  disposables: { geometries: THREE.BufferGeometry[]; materials: THREE.Material[]; textures: THREE.Texture[] };
}

function addUv2ForAo(geo: THREE.BufferGeometry): void {
  if (geo.attributes.uv && !geo.attributes.uv2) {
    geo.setAttribute('uv2', geo.attributes.uv);
  }
}

/**
 * Creates a BoxGeometry whose UVs are scaled to exact world-space meters per tile
 * so tall monoliths, long perimeter walls, and diagonal concrete beams NEVER stretch textures.
 */
function createMetricBoxGeometry(
  w: number,
  h: number,
  d: number,
  metersPerTile = 5.2
): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  // BoxGeometry face order: +X (0..3), -X (4..7), +Y (8..11), -Y (12..15), +Z (16..19), -Z (20..23)
  const faceScales: [number, number][] = [
    [d / metersPerTile, h / metersPerTile],
    [d / metersPerTile, h / metersPerTile],
    [w / metersPerTile, d / metersPerTile],
    [w / metersPerTile, d / metersPerTile],
    [w / metersPerTile, h / metersPerTile],
    [w / metersPerTile, h / metersPerTile],
  ];
  for (let face = 0; face < 6; face++) {
    const [su, sv] = faceScales[face];
    const base = face * 4;
    for (let i = 0; i < 4; i++) {
      uv.setXY(base + i, uv.getX(base + i) * su, uv.getY(base + i) * sv);
    }
  }
  uv.needsUpdate = true;
  addUv2ForAo(geo);
  return geo;
}

function createRampGeometry(ramp: ArenaRamp): THREE.BufferGeometry {
  const { minX, maxX, minZ, maxZ, baseY, topY, riseDir } = ramp;
  const h = (x: number, z: number) => {
    if (riseDir === '+x') return x === maxX ? topY : baseY;
    if (riseDir === '-x') return x === minX ? topY : baseY;
    if (riseDir === '+z') return z === maxZ ? topY : baseY;
    return z === minZ ? topY : baseY;
  };
  const pts: [number, number, number][] = [
    [minX, baseY, minZ],
    [maxX, baseY, minZ],
    [maxX, baseY, maxZ],
    [minX, baseY, maxZ],
    [minX, h(minX, minZ), minZ],
    [maxX, h(maxX, minZ), minZ],
    [maxX, h(maxX, maxZ), maxZ],
    [minX, h(minX, maxZ), maxZ],
  ];
  const indices = [
    4, 7, 6, 4, 6, 5,
    0, 1, 2, 0, 2, 3,
    0, 4, 5, 0, 5, 1,
    2, 6, 7, 2, 7, 3,
    3, 7, 4, 3, 4, 0,
    1, 5, 6, 1, 6, 2,
  ];
  const positions: number[] = [];
  const uvs: number[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = pts[indices[i]];
    const b = pts[indices[i + 1]];
    const c = pts[indices[i + 2]];
    positions.push(...a, ...b, ...c);
    uvs.push(a[0] * 0.22, a[2] * 0.22, b[0] * 0.22, b[2] * 0.22, c[0] * 0.22, c[2] * 0.22);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  addUv2ForAo(geo);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the STRAFTAT-textured Brutalist Megastructure Arena:
 * - World-metric board-formed mossy/rust-streaked concrete with Sobel normal, roughness & crevice AO maps
 * - Diagonal cantilevered sky-beams, recessed wall buttresses & weathered conduit pipes
 * - Fractured limestone slabs with wet-surface puddle planar reflections & rain ripples
 * - Corroded oxidized iron props, 2300K burn braziers, speed poles & launch pads
 */
export function buildBrutalistArena(
  maxAnisotropy: number,
  castShadows: boolean,
  isSoftwareGl: boolean
): BuiltArena {
  const group = new THREE.Group();
  const puddleGroup = new THREE.Group();
  const aoGroup = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const poleRotors: THREE.Object3D[] = [];
  const padRings: THREE.Object3D[] = [];
  const brazierPositions: THREE.Vector3[] = [];
  const brazierLights: THREE.PointLight[] = [];
  const rippleUniforms = { uTime: { value: 0 } };

  const textureSet = createStrafatTextureSet(maxAnisotropy);
  const {
    concreteMap,
    concreteNormal,
    concreteRoughness,
    concreteAo,
    floorMap,
    floorRoughness,
    floorNormal,
    corrodedMetalMap,
    corrodedMetalNormal,
    corrodedMetalRoughness,
    chippedArmorMap,
    chippedArmorNormal,
    chippedArmorRoughness,
    hazardMap,
    textures,
  } = textureSet;

  // 1. Fractured Weathered Limestone Floor with Wet-Surface Puddle Roughness & Clearcoat
  const floorMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: floorMap,
    normalMap: floorNormal,
    normalScale: new THREE.Vector2(0.82, 0.82),
    roughnessMap: floorRoughness,
    roughness: 1.0,
    metalness: 0.08,
    clearcoat: 0.42,
    clearcoatRoughness: 0.14,
    aoMap: concreteAo,
    aoMapIntensity: 0.72,
  });

  // 2. Weathered Board-Formed STRAFTAT Concrete (Primary Monoliths, Walls, Diagonal Beams)
  const concreteLightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: concreteMap,
    normalMap: concreteNormal,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughnessMap: concreteRoughness,
    roughness: 0.92,
    aoMap: concreteAo,
    aoMapIntensity: 0.92,
    metalness: 0.05,
  });

  // 3. Damp Moss-Stained Dark Concrete (Recessed Piers, Bunkers, Plinths, Outer Towers)
  const concreteDarkMat = new THREE.MeshStandardMaterial({
    color: 0x6f7468,
    map: concreteMap,
    normalMap: concreteNormal,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: concreteRoughness,
    roughness: 0.88,
    aoMap: concreteAo,
    aoMapIntensity: 0.96,
    metalness: 0.1,
  });

  // 4. Deep Recessed Dark Stone Backdrop (preserves high-contrast KovaaK target readability while still textured)
  const targetBackdropMat = new THREE.MeshStandardMaterial({
    color: 0x2a2f2d,
    map: concreteMap,
    normalMap: concreteNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.92,
    metalness: 0.06,
  });

  // 5. Corroded Pitted Industrial Iron (Pipes, Frames, Braziers, Speed Pole Shafts, Launch Pad Rings)
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xbcb6b4,
    map: corrodedMetalMap,
    normalMap: corrodedMetalNormal,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: corrodedMetalRoughness,
    roughness: 0.78,
    metalness: 0.78,
  });

  // 6. Chipped Weathered Industrial Enamel Plating (Accent Fins & Trim)
  const weatheredTrimMat = new THREE.MeshStandardMaterial({
    color: 0xdad5c7,
    map: chippedArmorMap,
    normalMap: chippedArmorNormal,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughnessMap: chippedArmorRoughness,
    roughness: 0.72,
    metalness: 0.25,
  });

  const hazardMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: hazardMap,
    normalMap: concreteNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.68,
    metalness: 0.15,
  });

  // High-dynamic-range emissive neon strips (>1.0 triggers restrained HDR bloom cleanly)
  const orangeAccentMat = new THREE.MeshStandardMaterial({
    color: 0xff5a1f,
    emissive: 0xff4c12,
    emissiveIntensity: 1.65,
    roughness: 0.22,
    metalness: 0.2,
    toneMapped: false,
  });

  const cyanAccentMat = new THREE.MeshStandardMaterial({
    color: 0x00e5ff,
    emissive: 0x00d8ff,
    emissiveIntensity: 1.7,
    roughness: 0.18,
    metalness: 0.2,
    toneMapped: false,
  });

  const fireCoreRgb = kelvinToRgb(2300);
  const fireEmberMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(fireCoreRgb.r, fireCoreRgb.g, fireCoreRgb.b),
    emissive: new THREE.Color(fireCoreRgb.r, fireCoreRgb.g * 0.72, fireCoreRgb.b * 0.35),
    emissiveIntensity: 2.4,
    roughness: 0.35,
    toneMapped: false,
  });

  materials.push(
    floorMat,
    concreteLightMat,
    concreteDarkMat,
    targetBackdropMat,
    steelMat,
    weatheredTrimMat,
    hazardMat,
    orangeAccentMat,
    cyanAccentMat,
    fireEmberMat
  );

  const boundsHalfSize = 34;

  // 1. Main Floor Deck + Extended Horizon Megastructure Slab
  const floorGeo = new THREE.PlaneGeometry(boundsHalfSize * 2, boundsHalfSize * 2);
  addUv2ForAo(floorGeo);
  geometries.push(floorGeo);
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.receiveShadow = true;
  group.add(floorMesh);

  const outerSlabGeo = new THREE.PlaneGeometry(420, 420);
  const outerUv = outerSlabGeo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < outerUv.count; i++) {
    outerUv.setXY(i, outerUv.getX(i) * 42, outerUv.getY(i) * 42);
  }
  outerUv.needsUpdate = true;
  addUv2ForAo(outerSlabGeo);
  geometries.push(outerSlabGeo);
  const outerSlab = new THREE.Mesh(outerSlabGeo, concreteDarkMat);
  outerSlab.rotation.x = -Math.PI / 2;
  outerSlab.position.y = -0.15;
  group.add(outerSlab);

  // Floor Lane Guides (offset +0.025 on Y)
  const laneGeo = new THREE.PlaneGeometry(0.24, 36);
  geometries.push(laneGeo);
  for (const lx of [-8.5, 8.5]) {
    const lane = new THREE.Mesh(laneGeo, orangeAccentMat);
    lane.rotation.x = -Math.PI / 2;
    lane.position.set(lx, 0.025, 2);
    group.add(lane);
  }

  // 2. Wet-Surface Reflective Puddles (Planar Reflector on GPU, glossy ripple surface on software WebGL)
  const puddleCoords: [number, number, number, number][] = [
    [-3.6, -7.5, 3.8, 2.7],
    [4.4, -10.8, 4.1, 2.9],
    [-1.8, 6.2, 3.5, 2.5],
    [6.2, 7.8, 3.1, 2.3],
    [-11.5, -2.5, 2.8, 4.2],
    [11.5, -2.5, 2.8, 4.2],
  ];

  const rippleMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    uniforms: {
      uTime: rippleUniforms.uTime,
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;

      float ring(vec2 uv, vec2 center, float phase) {
        float t = fract(uTime * 0.55 + phase);
        float d = length(uv - center);
        float r = t * 0.42;
        return smoothstep(0.025, 0.0, abs(d - r)) * (1.0 - t);
      }

      void main() {
        float edge = 1.0 - smoothstep(0.32, 0.5, length(vUv - 0.5));
        float r = ring(vUv, vec2(0.36, 0.42), 0.11)
                + ring(vUv, vec2(0.64, 0.58), 0.47)
                + ring(vUv, vec2(0.48, 0.31), 0.79);
        vec3 col = vec3(0.75, 0.84, 0.88);
        float alpha = edge * (0.07 + r * 0.28);
        if (alpha < 0.005) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  materials.push(rippleMat);

  const fallbackPuddleMat = new THREE.MeshPhysicalMaterial({
    color: 0x54626c,
    roughness: 0.05,
    metalness: 0.48,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.54,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  materials.push(fallbackPuddleMat);

  for (let i = 0; i < puddleCoords.length; i++) {
    const [px, pz, sx, sz] = puddleCoords[i];
    const discGeo = new THREE.CircleGeometry(1, 24);
    geometries.push(discGeo);

    if (!isSoftwareGl && i < 3) {
      const mirror = new Reflector(discGeo, {
        clipBias: 0.003,
        textureWidth: 512,
        textureHeight: 512,
        color: 0x828e88,
      });
      mirror.rotation.x = -Math.PI / 2;
      mirror.scale.set(sx, sz, 1);
      mirror.position.set(px, 0.016, pz);
      puddleGroup.add(mirror);
    } else {
      const sheen = new THREE.Mesh(discGeo, fallbackPuddleMat);
      sheen.rotation.x = -Math.PI / 2;
      sheen.scale.set(sx, sz, 1);
      sheen.position.set(px, 0.016, pz);
      puddleGroup.add(sheen);
    }

    const ripple = new THREE.Mesh(discGeo, rippleMat);
    ripple.rotation.x = -Math.PI / 2;
    ripple.scale.set(sx, sz, 1);
    ripple.position.set(px, 0.022, pz);
    puddleGroup.add(ripple);
  }
  group.add(puddleGroup);

  // 3. Collision Boxes & World-Metric Textured Brutalist Geometry + Grounded Crevice Contact AO Skirts
  const boxes: ArenaBox[] = [
    { id: 'monolith-wall', minX: -12, maxX: 12, minY: 0, maxY: 11.5, minZ: -21.5, maxZ: -19.5, wallRunnable: true },
    { id: 'wallrun-left', minX: -16.5, maxX: -14.5, minY: 0, maxY: 8.5, minZ: -13, maxZ: 15, wallRunnable: true },
    { id: 'wallrun-right', minX: 14.5, maxX: 16.5, minY: 0, maxY: 8.5, minZ: -13, maxZ: 15, wallRunnable: true },
    { id: 'deck-left', minX: -32, maxX: -20, minY: 0, maxY: 4.2, minZ: -14, maxZ: 4 },
    { id: 'deck-right', minX: 20, maxX: 32, minY: 0, maxY: 4.2, minZ: -14, maxZ: 4 },
    { id: 'deck-rear', minX: -14, maxX: 14, minY: 0, maxY: 3.6, minZ: 24, maxZ: 32 },

    // Low Crouch-Slide / Q-E Lean Concrete Barriers
    { id: 'slide-barrier-left', minX: -11.5, maxX: -5.5, minY: 1.28, maxY: 2.8, minZ: 1.0, maxZ: 2.4 },
    { id: 'slide-barrier-right', minX: 5.5, maxX: 11.5, minY: 1.28, maxY: 2.8, minZ: 1.0, maxZ: 2.4 },
    { id: 'slide-jamb-l1', minX: -12.3, maxX: -11.5, minY: 0, maxY: 2.8, minZ: 0.9, maxZ: 2.5 },
    { id: 'slide-jamb-l2', minX: -5.5, maxX: -4.7, minY: 0, maxY: 2.8, minZ: 0.9, maxZ: 2.5 },
    { id: 'slide-jamb-r1', minX: 4.7, maxX: 5.5, minY: 0, maxY: 2.8, minZ: 0.9, maxZ: 2.5 },
    { id: 'slide-jamb-r2', minX: 11.5, maxX: 12.3, minY: 0, maxY: 2.8, minZ: 0.9, maxZ: 2.5 },

    // Flanking Tactical Cover Bunkers (central avenue clear)
    { id: 'cover-flank-l', minX: -10.5, maxX: -7.5, minY: 0, maxY: 2.2, minZ: -10.5, maxZ: -8.5 },
    { id: 'cover-flank-r', minX: 7.5, maxX: 10.5, minY: 0, maxY: 2.2, minZ: -10.5, maxZ: -8.5 },
  ];

  const aoSkirtMat = new THREE.MeshBasicMaterial({
    color: 0x0b0d0a,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  materials.push(aoSkirtMat);

  for (const b of boxes) {
    const w = b.maxX - b.minX;
    const h = b.maxY - b.minY;
    const d = b.maxZ - b.minZ;
    const geo = createMetricBoxGeometry(w, h, d, 5.2);
    geometries.push(geo);

    const mat =
      b.id.startsWith('slide-jamb') || b.id.startsWith('cover-') ? concreteDarkMat : concreteLightMat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
    mesh.castShadow = castShadows;
    mesh.receiveShadow = true;
    group.add(mesh);

    if (b.minY <= 0.05) {
      const skirtGeo = new THREE.PlaneGeometry(w + 1.15, d + 1.15);
      geometries.push(skirtGeo);
      const skirt = new THREE.Mesh(skirtGeo, aoSkirtMat);
      skirt.rotation.x = -Math.PI / 2;
      skirt.position.set((b.minX + b.maxX) / 2, 0.012, (b.minZ + b.maxZ) / 2);
      aoGroup.add(skirt);
    }

    if (b.id === 'wallrun-left' || b.id === 'wallrun-right') {
      const stripGeo = new THREE.BoxGeometry(0.14, 0.22, d - 1.5);
      geometries.push(stripGeo);
      const faceX = b.id === 'wallrun-left' ? b.maxX + 0.05 : b.minX - 0.05;
      const strip1 = new THREE.Mesh(stripGeo, orangeAccentMat);
      strip1.position.set(faceX, 3.2, (b.minZ + b.maxZ) / 2);
      group.add(strip1);

      const strip2 = new THREE.Mesh(stripGeo, cyanAccentMat);
      strip2.position.set(faceX, 4.6, (b.minZ + b.maxZ) / 2);
      group.add(strip2);

      // STRAFTAT architectural top cornice & corroded steel structural tie brackets
      const capGeo = createMetricBoxGeometry(w + 0.65, 0.65, d + 0.65, 4.5);
      geometries.push(capGeo);
      const cap = new THREE.Mesh(capGeo, concreteDarkMat);
      cap.position.set((b.minX + b.maxX) / 2, b.maxY + 0.32, (b.minZ + b.maxZ) / 2);
      cap.castShadow = castShadows;
      cap.receiveShadow = true;
      group.add(cap);
    }

    if (b.id.startsWith('slide-barrier-')) {
      const trimGeo = new THREE.BoxGeometry(w + 0.06, 0.32, d + 0.06);
      geometries.push(trimGeo);
      const trim = new THREE.Mesh(trimGeo, hazardMat);
      trim.position.set((b.minX + b.maxX) / 2, b.minY + 0.18, (b.minZ + b.maxZ) / 2);
      group.add(trim);
    }
  }
  group.add(aoGroup);

  // Recessed High-Contrast KovaaK Target Backdrop Panel (framed in corroded steel beams)
  const backdropGeo = createMetricBoxGeometry(20.6, 8.6, 0.18, 5.5);
  geometries.push(backdropGeo);
  const backdropMesh = new THREE.Mesh(backdropGeo, targetBackdropMat);
  backdropMesh.position.set(0, 5.4, -19.44);
  backdropMesh.receiveShadow = true;
  group.add(backdropMesh);

  const frameTopGeo = createMetricBoxGeometry(21.4, 0.52, 0.62, 4.0);
  geometries.push(frameTopGeo);
  const frameTop = new THREE.Mesh(frameTopGeo, steelMat);
  frameTop.position.set(0, 9.85, -19.28);
  group.add(frameTop);

  const frameBot = new THREE.Mesh(frameTopGeo, steelMat);
  frameBot.position.set(0, 1.0, -19.28);
  group.add(frameBot);

  // Side vertical oxidized steel stanchions & weathered concrete buttress pilasters flanking the monolith
  const sideFrameGeo = createMetricBoxGeometry(0.55, 9.4, 0.62, 4.0);
  const conduitGeo = new THREE.CylinderGeometry(0.24, 0.24, 11.4, 10);
  geometries.push(sideFrameGeo, conduitGeo);
  for (const sx of [-10.45, 10.45]) {
    const sf = new THREE.Mesh(sideFrameGeo, steelMat);
    sf.position.set(sx, 5.4, -19.28);
    group.add(sf);

    const pipe = new THREE.Mesh(conduitGeo, steelMat);
    pipe.position.set(sx * 1.13, 5.7, -19.35);
    group.add(pipe);
  }

  // Soaring STRAFTAT Megastructure Sky-Arch & Diagonal Cantilevered Concrete Cross-Beams
  const landmarkGroup = new THREE.Group();
  const pylonGeo = createMetricBoxGeometry(4.5, 32, 4.5, 5.2);
  const beamGeo = createMetricBoxGeometry(36, 3.2, 5.2, 5.2);
  const beaconGeo = new THREE.BoxGeometry(32, 0.32, 0.4);
  geometries.push(pylonGeo, beamGeo, beaconGeo);

  for (const px of [-15, 15]) {
    const pylon = new THREE.Mesh(pylonGeo, concreteDarkMat);
    pylon.position.set(px, 16, -28);
    pylon.castShadow = castShadows;
    pylon.receiveShadow = true;
    landmarkGroup.add(pylon);
  }
  const skyBeam = new THREE.Mesh(beamGeo, concreteLightMat);
  skyBeam.position.set(0, 26, -28);
  skyBeam.castShadow = castShadows;
  skyBeam.receiveShadow = true;
  landmarkGroup.add(skyBeam);

  const skyBeacon = new THREE.Mesh(beaconGeo, orangeAccentMat);
  skyBeacon.position.set(0, 24.4, -25.25);
  landmarkGroup.add(skyBeacon);

  // STRAFTAT-style diagonal concrete cross-beams & overhead structural rafters framing the sky (high Y >= 13.5m, zero gameplay obstruction)
  const diagBeamGeo = createMetricBoxGeometry(35.5, 1.45, 1.55, 5.0);
  const buttressPierGeo = createMetricBoxGeometry(2.6, 17.5, 3.2, 5.0);
  geometries.push(diagBeamGeo, buttressPierGeo);

  const diagConfigs: [number, number, number, number][] = [
    [0, 15.8, -11.5, 0.22],
    [0, 17.6, -2.5, -0.18],
    [0, 14.5, 7.5, 0.14],
  ];
  for (const [bx, by, bz, tiltZ] of diagConfigs) {
    const diag = new THREE.Mesh(diagBeamGeo, concreteLightMat);
    diag.position.set(bx, by, bz);
    diag.rotation.z = tiltZ;
    diag.castShadow = castShadows;
    diag.receiveShadow = true;
    landmarkGroup.add(diag);
  }

  // Tall weathered concrete buttresses along the upper side monoliths supporting the overhead diagonal beams
  const pierCoords: [number, number][] = [
    [-16.2, -11.5], [16.2, -11.5],
    [-16.2, -2.5], [16.2, -2.5],
    [-16.2, 7.5], [16.2, 7.5],
  ];
  for (const [px, pz] of pierCoords) {
    const pier = new THREE.Mesh(buttressPierGeo, concreteDarkMat);
    pier.position.set(px, 8.75, pz);
    pier.castShadow = castShadows;
    pier.receiveShadow = true;
    landmarkGroup.add(pier);
  }

  group.add(landmarkGroup);

  // 4. Industrial 2300K Brutalist Burn Braziers (corroded iron bowls + warm firelight)
  const brazierCoords: [number, number][] = [
    [-13.4, -18.2],
    [13.4, -18.2],
  ];
  const brazierBaseGeo = new THREE.CylinderGeometry(0.92, 1.15, 0.55, 8);
  const brazierBowlGeo = new THREE.CylinderGeometry(1.05, 0.72, 0.65, 8);
  const brazierCoreGeo = new THREE.DodecahedronGeometry(0.56, 0);
  const brazierStrutGeo = new THREE.BoxGeometry(0.14, 1.05, 0.14);
  geometries.push(brazierBaseGeo, brazierBowlGeo, brazierCoreGeo, brazierStrutGeo);

  const fireLightColor = new THREE.Color(fireCoreRgb.r, fireCoreRgb.g, fireCoreRgb.b);
  const brazierIntensity = lumensToPointIntensity(1850);

  for (const [bx, bz] of brazierCoords) {
    const bGroup = new THREE.Group();
    bGroup.position.set(bx, 0, bz);

    const plinth = new THREE.Mesh(brazierBaseGeo, concreteDarkMat);
    plinth.position.y = 0.275;
    plinth.castShadow = castShadows;
    bGroup.add(plinth);

    const bowl = new THREE.Mesh(brazierBowlGeo, steelMat);
    bowl.position.y = 0.85;
    bowl.castShadow = castShadows;
    bGroup.add(bowl);

    const coals = new THREE.Mesh(brazierCoreGeo, fireEmberMat);
    coals.scale.set(1.25, 0.55, 1.25);
    coals.position.y = 1.15;
    bGroup.add(coals);

    for (let s = 0; s < 4; s++) {
      const a = (s / 4) * Math.PI * 2 + Math.PI / 4;
      const strut = new THREE.Mesh(brazierStrutGeo, steelMat);
      strut.position.set(Math.cos(a) * 0.88, 0.82, Math.sin(a) * 0.88);
      bGroup.add(strut);
    }

    const pt = new THREE.PointLight(fireLightColor, brazierIntensity, 18, 2);
    pt.position.set(0, 1.85, 0);
    bGroup.add(pt);
    brazierLights.push(pt);
    brazierPositions.push(new THREE.Vector3(bx, 0, bz));

    group.add(bGroup);
  }

  // 5. Perimeter Monoliths with STRAFTAT Recessed Window Bays & Distant Horizon Towers
  const perimHeight = 14;
  const perimWallLong = createMetricBoxGeometry(boundsHalfSize * 2 + 4, perimHeight, 2, 5.4);
  const perimWallSide = createMetricBoxGeometry(2, perimHeight, boundsHalfSize * 2 + 4, 5.4);
  geometries.push(perimWallLong, perimWallSide);

  const northWall = new THREE.Mesh(perimWallLong, concreteLightMat);
  northWall.position.set(0, perimHeight / 2, -boundsHalfSize - 1);
  northWall.receiveShadow = true;
  group.add(northWall);

  const southWall = new THREE.Mesh(perimWallLong, concreteLightMat);
  southWall.position.set(0, perimHeight / 2, boundsHalfSize + 1);
  southWall.receiveShadow = true;
  group.add(southWall);

  const westWall = new THREE.Mesh(perimWallSide, concreteLightMat);
  westWall.position.set(-boundsHalfSize - 1, perimHeight / 2, 0);
  westWall.receiveShadow = true;
  group.add(westWall);

  const eastWall = new THREE.Mesh(perimWallSide, concreteLightMat);
  eastWall.position.set(boundsHalfSize + 1, perimHeight / 2, 0);
  eastWall.receiveShadow = true;
  group.add(eastWall);

  // Recessed brutalist concrete ribs & window bays lining perimeter walls (visual relief, flush with wall face)
  const ribVertGeo = createMetricBoxGeometry(1.1, perimHeight + 0.8, 1.4, 5.0);
  const ribLintGeo = createMetricBoxGeometry(1.1, 1.1, boundsHalfSize * 2, 5.0);
  geometries.push(ribVertGeo, ribLintGeo);

  for (const sideX of [-boundsHalfSize + 0.2, boundsHalfSize - 0.2]) {
    const lintel = new THREE.Mesh(ribLintGeo, concreteDarkMat);
    lintel.position.set(sideX, 11.4, 0);
    group.add(lintel);

    for (let z = -26; z <= 26; z += 13) {
      const rib = new THREE.Mesh(ribVertGeo, concreteDarkMat);
      rib.position.set(sideX, perimHeight / 2, z);
      group.add(rib);
    }
  }

  // Distant Megastructure Horizon Towers (each with true metric UV tiling)
  const towerSpecs: [number, number, number, number, number][] = [
    [-55, -55, 16, 48, 16],
    [55, -52, 18, 56, 18],
    [-62, 12, 14, 38, 22],
    [64, 18, 16, 42, 20],
    [-46, 62, 20, 34, 14],
    [48, 60, 18, 44, 16],
    [0, -74, 28, 66, 14],
  ];
  for (const [tx, tz, tw, th, td] of towerSpecs) {
    const tGeo = createMetricBoxGeometry(tw, th, td, 7.5);
    geometries.push(tGeo);
    const tower = new THREE.Mesh(tGeo, concreteDarkMat);
    tower.position.set(tx, th / 2 - 0.1, tz);
    group.add(tower);
  }

  // 6. Downhill Slide Ramps
  const ramps: ArenaRamp[] = [
    { id: 'ramp-left-south', minX: -29, maxX: -21, minZ: 4, maxZ: 17, baseY: 0, topY: 4.2, riseDir: '-z' },
    { id: 'ramp-right-south', minX: 21, maxX: 29, minZ: 4, maxZ: 17, baseY: 0, topY: 4.2, riseDir: '-z' },
    { id: 'ramp-rear-west', minX: -22, maxX: -14, minZ: 24.5, maxZ: 31.5, baseY: 0, topY: 3.6, riseDir: '+x' },
    { id: 'ramp-rear-east', minX: 14, maxX: 22, minZ: 24.5, maxZ: 31.5, baseY: 0, topY: 3.6, riseDir: '-x' },
  ];
  for (const r of ramps) {
    const rGeo = createRampGeometry(r);
    geometries.push(rGeo);
    const rMesh = new THREE.Mesh(rGeo, concreteLightMat);
    rMesh.castShadow = castShadows;
    rMesh.receiveShadow = true;
    group.add(rMesh);
  }

  // 7. Spinning Kinetic Speed Poles (corroded steel + chipped enamel fins + emissive rings)
  const poles: SpeedPole[] = [
    { id: 'pole-nw', x: -11, y: 0, z: -15, height: 6.4, radius: 0.32 },
    { id: 'pole-ne', x: 11, y: 0, z: -15, height: 6.4, radius: 0.32 },
    { id: 'pole-sw', x: -18, y: 0, z: 18, height: 6.4, radius: 0.32 },
    { id: 'pole-se', x: 18, y: 0, z: 18, height: 6.4, radius: 0.32 },
  ];

  const poleBaseGeo = new THREE.CylinderGeometry(0.9, 1.15, 0.45, 8);
  const poleShaftGeo = new THREE.CylinderGeometry(0.22, 0.26, 6.2, 12);
  const poleCapGeo = new THREE.CylinderGeometry(0.45, 0.24, 0.55, 8);
  const poleRotorGeo = new THREE.TorusGeometry(0.95, 0.08, 8, 24);
  const poleFinGeo = new THREE.BoxGeometry(0.1, 1.6, 0.65);
  geometries.push(poleBaseGeo, poleShaftGeo, poleCapGeo, poleRotorGeo, poleFinGeo);

  for (const p of poles) {
    const poleGroup = new THREE.Group();
    poleGroup.position.set(p.x, p.y, p.z);

    const base = new THREE.Mesh(poleBaseGeo, concreteDarkMat);
    base.position.y = 0.225;
    base.castShadow = castShadows;
    poleGroup.add(base);

    const shaft = new THREE.Mesh(poleShaftGeo, steelMat);
    shaft.position.y = 3.1;
    shaft.castShadow = castShadows;
    poleGroup.add(shaft);

    const cap = new THREE.Mesh(poleCapGeo, orangeAccentMat);
    cap.position.y = 6.35;
    poleGroup.add(cap);

    const rotor = new THREE.Group();
    rotor.position.y = 3.2;

    const ring1 = new THREE.Mesh(poleRotorGeo, cyanAccentMat);
    ring1.rotation.x = Math.PI / 2;
    ring1.position.y = 0.6;
    rotor.add(ring1);

    const ring2 = new THREE.Mesh(poleRotorGeo, orangeAccentMat);
    ring2.rotation.x = Math.PI / 2;
    ring2.position.y = -0.6;
    rotor.add(ring2);

    for (let f = 0; f < 3; f++) {
      const angle = (f / 3) * Math.PI * 2;
      const fin = new THREE.Mesh(poleFinGeo, weatheredTrimMat);
      fin.position.set(Math.cos(angle) * 0.72, 0, Math.sin(angle) * 0.72);
      fin.rotation.y = -angle;
      rotor.add(fin);
    }

    poleGroup.add(rotor);
    poleRotors.push(rotor);
    group.add(poleGroup);
  }

  // 8. Kinetic Launch Pads (corroded frame + chipped hazard core + glowing torus)
  const launchPads: LaunchPad[] = [
    { id: 'pad-west', x: -24, y: 0, z: -18, radius: 1.75, impulseY: 14.5, impulseX: 3.5, impulseZ: 4.5 },
    { id: 'pad-east', x: 24, y: 0, z: -18, radius: 1.75, impulseY: 14.5, impulseX: -3.5, impulseZ: 4.5 },
  ];

  const padFrameGeo = new THREE.CylinderGeometry(1.85, 2.05, 0.22, 8);
  const padCoreGeo = new THREE.CylinderGeometry(1.35, 1.35, 0.26, 8);
  const padRingGeo = new THREE.TorusGeometry(1.5, 0.09, 8, 24);
  geometries.push(padFrameGeo, padCoreGeo, padRingGeo);

  for (const pad of launchPads) {
    const padGroup = new THREE.Group();
    padGroup.position.set(pad.x, pad.y, pad.z);

    const frame = new THREE.Mesh(padFrameGeo, steelMat);
    frame.position.y = 0.11;
    padGroup.add(frame);

    const core = new THREE.Mesh(padCoreGeo, hazardMat);
    core.position.y = 0.14;
    padGroup.add(core);

    const ring = new THREE.Mesh(padRingGeo, cyanAccentMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.34;
    padGroup.add(ring);
    padRings.push(ring);

    group.add(padGroup);
  }

  const concreteMaterials = [concreteLightMat, concreteDarkMat];

  const setWetReflections = (enabled: boolean) => {
    puddleGroup.visible = enabled;
    floorMat.clearcoat = enabled ? 0.44 : 0.0;
    floorMat.roughnessMap = enabled ? floorRoughness : null;
    floorMat.roughness = enabled ? 1.0 : 0.86;
    floorMat.needsUpdate = true;
  };

  const setAmbientOcclusion = (enabled: boolean) => {
    aoGroup.visible = enabled;
    floorMat.aoMapIntensity = enabled ? 0.72 : 0;
    concreteLightMat.aoMapIntensity = enabled ? 0.92 : 0;
    concreteDarkMat.aoMapIntensity = enabled ? 0.96 : 0;
  };

  return {
    group,
    geometry: { boundsHalfSize, boxes, ramps, poles, launchPads },
    textures: textureSet,
    poleRotors,
    padRings,
    brazierPositions,
    brazierLights,
    puddleGroup,
    aoGroup,
    rippleUniforms,
    floorMaterial: floorMat,
    concreteMaterials,
    setWetReflections,
    setAmbientOcclusion,
    disposables: { geometries, materials, textures },
  };
}

/**
 * Builds composite STRAFTAT-textured 3D weapon viewmodels with corroded pitted oxidized iron,
 * chipped enamel shrouds, and cross-hatched industrial grip wraps (independent of camera FOV).
 */
export function buildWeaponViewmodel(weapon: WeaponId, textures?: StrafatTextureSet): THREE.Group {
  const root = new THREE.Group();

  const gunmetal = new THREE.MeshStandardMaterial({
    color: textures ? 0xbdb3b3 : 0x3b3335,
    map: textures?.corrodedMetalMap ?? null,
    normalMap: textures?.corrodedMetalNormal ?? null,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: textures?.corrodedMetalRoughness ?? null,
    roughness: 0.72,
    metalness: 0.74,
  });

  const chippedShroud = new THREE.MeshStandardMaterial({
    color: textures ? 0xd8d3c4 : 0xaba696,
    map: textures?.chippedArmorMap ?? null,
    normalMap: textures?.chippedArmorNormal ?? null,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: textures?.chippedArmorRoughness ?? null,
    roughness: 0.78,
    metalness: 0.24,
  });

  const gripMat = new THREE.MeshStandardMaterial({
    color: textures ? 0xa8a09a : 0x22201f,
    map: textures?.gripMap ?? null,
    normalMap: textures?.gripNormal ?? null,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughness: 0.9,
    metalness: 0.12,
  });

  const accentOrange = new THREE.MeshStandardMaterial({
    color: 0xff5a1f,
    emissive: 0xff4500,
    emissiveIntensity: 1.5,
    roughness: 0.25,
    metalness: 0.2,
    toneMapped: false,
  });

  const accentCyan = new THREE.MeshStandardMaterial({
    color: 0x00f0ff,
    emissive: 0x00d9ff,
    emissiveIntensity: 1.65,
    roughness: 0.2,
    metalness: 0.2,
    toneMapped: false,
  });

  if (weapon === 'revolver') {
    const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.068, 0.34), gunmetal);
    barrel.position.set(0, 0.03, -0.14);
    root.add(barrel);

    // Brutalist vented top rib & bolted barrel clamps
    const shroud = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.026, 0.28), chippedShroud);
    shroud.position.set(0, 0.065, -0.12);
    root.add(shroud);

    for (const cz of [-0.06, -0.16, -0.25]) {
      const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.066, 0.074, 0.018), gunmetal);
      clamp.position.set(0, 0.03, cz);
      root.add(clamp);
    }

    const cylinder = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.095, 8), gunmetal);
    cylinder.rotation.x = Math.PI / 2;
    cylinder.position.set(0, 0.012, 0.04);
    root.add(cylinder);

    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.09, 0.16), chippedShroud);
    receiver.position.set(0, -0.01, 0.06);
    root.add(receiver);

    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.15, 0.075), gripMat);
    grip.position.set(0, -0.1, 0.11);
    grip.rotation.x = 0.28;
    root.add(grip);

    const frontSight = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.022, 0.022), accentOrange);
    frontSight.position.set(0, 0.088, -0.28);
    root.add(frontSight);
  } else if (weapon === 'railgun') {
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.095, 0.32), chippedShroud);
    chassis.position.set(0, 0, 0.05);
    root.add(chassis);

    const railLeft = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.052, 0.56), gunmetal);
    railLeft.position.set(-0.036, 0.018, -0.28);
    root.add(railLeft);

    const railRight = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.052, 0.56), gunmetal);
    railRight.position.set(0.036, 0.018, -0.28);
    root.add(railRight);

    // Corroded magnetic coil bridges across rail tines
    for (const bz of [-0.14, -0.3, -0.46]) {
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.098, 0.066, 0.024), gunmetal);
      bridge.position.set(0, 0.018, bz);
      root.add(bridge);
    }

    const plasmaCore = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.026, 0.48), accentCyan);
    plasmaCore.position.set(0, 0.018, -0.26);
    root.add(plasmaCore);

    const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.022, 0.26), gunmetal);
    topRail.position.set(0, 0.064, -0.02);
    root.add(topRail);

    const opticFrame = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.042, 0.05), gunmetal);
    opticFrame.position.set(0, 0.09, -0.04);
    root.add(opticFrame);

    const opticDot = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.014, 0.01), accentCyan);
    opticDot.position.set(0, 0.092, -0.066);
    root.add(opticDot);

    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.08), gripMat);
    grip.position.set(0, -0.1, 0.1);
    grip.rotation.x = 0.24;
    root.add(grip);
  } else {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.092, 0.34), gunmetal);
    body.position.set(0, 0.01, -0.02);
    root.add(body);

    const shroud = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.044, 0.22), chippedShroud);
    shroud.position.set(0, 0.036, -0.08);
    root.add(shroud);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.18, 10), gunmetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.018, -0.25);
    root.add(barrel);

    const heatCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.06, 8), gunmetal);
    heatCollar.rotation.x = Math.PI / 2;
    heatCollar.position.set(0, 0.018, -0.22);
    root.add(heatCollar);

    const energyCell = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.022, 0.15), accentOrange);
    energyCell.position.set(0, -0.012, -0.05);
    root.add(energyCell);

    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.14, 0.052), gripMat);
    mag.position.set(0, -0.1, -0.08);
    mag.rotation.x = -0.15;
    root.add(mag);

    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.13, 0.068), gripMat);
    grip.position.set(0, -0.095, 0.09);
    grip.rotation.x = 0.22;
    root.add(grip);

    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.028, 0.036), accentOrange);
    sight.position.set(0, 0.072, -0.04);
    root.add(sight);
  }

  return root;
}
