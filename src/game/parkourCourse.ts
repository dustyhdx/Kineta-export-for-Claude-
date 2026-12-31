import * as THREE from 'three';
import type { ArenaBox, ArenaRamp, LaunchPad, SpeedPole } from './types';
import type { ArenaGeometry } from './physics';
import type { StrafatTextureSet } from './strafatTextures';
import { PARKOUR_FINISH_GATE_Z, PARKOUR_START_GATE_Z } from './parkour';

export interface BuiltParkourCourse {
  group: THREE.Group;
  geometry: ArenaGeometry;
  poleRotors: THREE.Object3D[];
  padRings: THREE.Object3D[];
  ghostGroup: THREE.Group;
  startLaserMat: THREE.MeshBasicMaterial;
  finishLaserMat: THREE.MeshBasicMaterial;
  concreteMaterials: THREE.MeshStandardMaterial[];
  disposables: {
    geometries: THREE.BufferGeometry[];
    materials: THREE.Material[];
    textures: THREE.Texture[];
  };
}

function addUv2(geo: THREE.BufferGeometry): void {
  if (geo.attributes.uv && !geo.attributes.uv2) {
    geo.setAttribute('uv2', geo.attributes.uv);
  }
}

function createMetricBox(w: number, h: number, d: number, metersPerTile = 5.0): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const scales: [number, number][] = [
    [d / metersPerTile, h / metersPerTile],
    [d / metersPerTile, h / metersPerTile],
    [w / metersPerTile, d / metersPerTile],
    [w / metersPerTile, d / metersPerTile],
    [w / metersPerTile, h / metersPerTile],
    [w / metersPerTile, h / metersPerTile],
  ];
  for (let f = 0; f < 6; f++) {
    const [su, sv] = scales[f];
    const base = f * 4;
    for (let i = 0; i < 4; i++) {
      uv.setXY(base + i, uv.getX(base + i) * su, uv.getY(base + i) * sv);
    }
  }
  uv.needsUpdate = true;
  addUv2(geo);
  return geo;
}

function createRampMeshGeo(ramp: ArenaRamp): THREE.BufferGeometry {
  const { minX, maxX, minZ, maxZ, baseY, topY, riseDir } = ramp;
  const h = (x: number, z: number) => {
    if (riseDir === '+x') return x === maxX ? topY : baseY;
    if (riseDir === '-x') return x === minX ? topY : baseY;
    if (riseDir === '+z') return z === maxZ ? topY : baseY;
    return z === minZ ? topY : baseY;
  };
  const floorBase = baseY - 1.8;
  const pts: [number, number, number][] = [
    [minX, floorBase, minZ],
    [maxX, floorBase, minZ],
    [maxX, floorBase, maxZ],
    [minX, floorBase, maxZ],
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
  addUv2(geo);
  geo.computeVertexNormals();
  return geo;
}

/** High-contrast directional industrial chevron canvas texture (readable even through VHS filter) */
function createChevronSignTexture(colorHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#141614';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = colorHex;
  for (let x = 20; x < 236; x += 68) {
    ctx.beginPath();
    ctx.moveTo(x, 16);
    ctx.lineTo(x + 28, 16);
    ctx.lineTo(x + 56, 64);
    ctx.lineTo(x + 28, 112);
    ctx.lineTo(x, 112);
    ctx.lineTo(x + 28, 64);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/** Builds the wireframe "VHS Ghost" 3D runner silhouette */
function buildWireframeGhost(geometries: THREE.BufferGeometry[], materials: THREE.Material[]): THREE.Group {
  const ghost = new THREE.Group();
  const wireMat = new THREE.MeshBasicMaterial({
    color: 0x00ffe5,
    wireframe: true,
    transparent: true,
    opacity: 0.72,
    toneMapped: false,
  });
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0x00ffe5,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    toneMapped: false,
  });
  materials.push(wireMat, coreMat);

  const torsoGeo = new THREE.OctahedronGeometry(0.42, 0);
  const headGeo = new THREE.OctahedronGeometry(0.24, 0);
  const ringGeo = new THREE.TorusGeometry(0.52, 0.03, 6, 18);
  geometries.push(torsoGeo, headGeo, ringGeo);

  const torso = new THREE.Mesh(torsoGeo, wireMat);
  torso.scale.set(0.85, 1.45, 0.65);
  torso.position.y = 0.92;
  ghost.add(torso);

  const torsoCore = new THREE.Mesh(torsoGeo, coreMat);
  torsoCore.scale.set(0.76, 1.32, 0.56);
  torsoCore.position.y = 0.92;
  ghost.add(torsoCore);

  const head = new THREE.Mesh(headGeo, wireMat);
  head.position.y = 1.66;
  ghost.add(head);

  const ring = new THREE.Mesh(ringGeo, wireMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.12;
  ghost.add(ring);

  ghost.visible = false;
  return ghost;
}

/**
 * Builds the 4-Section Brutalist Megastructure Parkour Course ("BRUTALIST RUN") suspended over a void:
 *  - Start Gate (green laser threshold at Z = +6)
 *  - Section 1: Steep downhill slide ramp -> 1.25m clearance beam + Q/E crouch-lean weave
 *  - Section 2: Alternating wall-run concrete slabs over open void
 *  - Section 3: Kinetic launch pad + 3 suspended spinning Speed Poles ascending to high catwalk
 *  - Section 4: Narrow b-hop brutalist pillars + angled boost ramp -> Glowing Finish Gate (Z = -152.5)
 */
export function buildParkourCourse(
  textures: StrafatTextureSet,
  castShadows: boolean
): BuiltParkourCourse {
  const group = new THREE.Group();
  group.visible = false; // Toggled visible only when scenario === 'brutalist-run'

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const ownedTextures: THREE.Texture[] = [];
  const poleRotors: THREE.Object3D[] = [];
  const padRings: THREE.Object3D[] = [];

  // STRAFTAT Weathered Brutalist Concrete & Industrial Steel Materials
  const concreteLight = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.concreteMap,
    normalMap: textures.concreteNormal,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughnessMap: textures.concreteRoughness,
    roughness: 0.92,
    aoMap: textures.concreteAo,
    aoMapIntensity: 0.9,
    metalness: 0.05,
  });

  const concreteDark = new THREE.MeshStandardMaterial({
    color: 0x676d62,
    map: textures.concreteMap,
    normalMap: textures.concreteNormal,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: textures.concreteRoughness,
    roughness: 0.88,
    aoMap: textures.concreteAo,
    aoMapIntensity: 0.95,
    metalness: 0.1,
  });

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xbcb6b4,
    map: textures.corrodedMetalMap,
    normalMap: textures.corrodedMetalNormal,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: textures.corrodedMetalRoughness,
    roughness: 0.78,
    metalness: 0.78,
  });

  const armorTrimMat = new THREE.MeshStandardMaterial({
    color: 0xdad5c7,
    map: textures.chippedArmorMap,
    normalMap: textures.chippedArmorNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: textures.chippedArmorRoughness,
    roughness: 0.74,
    metalness: 0.24,
  });

  const hazardMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.hazardMap,
    roughness: 0.65,
    metalness: 0.15,
  });

  // High-contrast emissive signposting (crisp through VHS chroma bleed & scanlines)
  const greenEmissive = new THREE.MeshStandardMaterial({
    color: 0x22ff7a,
    emissive: 0x16f26d,
    emissiveIntensity: 1.9,
    roughness: 0.2,
    toneMapped: false,
  });

  const orangeEmissive = new THREE.MeshStandardMaterial({
    color: 0xff5a1f,
    emissive: 0xff4c12,
    emissiveIntensity: 1.75,
    roughness: 0.2,
    toneMapped: false,
  });

  const cyanEmissive = new THREE.MeshStandardMaterial({
    color: 0x00e8ff,
    emissive: 0x00d9ff,
    emissiveIntensity: 1.85,
    roughness: 0.18,
    toneMapped: false,
  });

  const goldEmissive = new THREE.MeshStandardMaterial({
    color: 0xffd02e,
    emissive: 0xffb800,
    emissiveIntensity: 1.9,
    roughness: 0.2,
    toneMapped: false,
  });

  const startLaserMat = new THREE.MeshBasicMaterial({
    color: 0x25ff7e,
    transparent: true,
    opacity: 0.13,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });

  const finishLaserMat = new THREE.MeshBasicMaterial({
    color: 0x00f5ff,
    transparent: true,
    opacity: 0.18,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });

  const chevronOrangeTex = createChevronSignTexture('#ff5a1f');
  const chevronCyanTex = createChevronSignTexture('#00e8ff');
  ownedTextures.push(chevronOrangeTex, chevronCyanTex);

  const chevronOrangeMat = new THREE.MeshStandardMaterial({
    map: chevronOrangeTex,
    emissive: 0xff4c12,
    emissiveMap: chevronOrangeTex,
    emissiveIntensity: 0.9,
    roughness: 0.45,
  });
  const chevronCyanMat = new THREE.MeshStandardMaterial({
    map: chevronCyanTex,
    emissive: 0x00d9ff,
    emissiveMap: chevronCyanTex,
    emissiveIntensity: 0.9,
    roughness: 0.45,
  });

  materials.push(
    concreteLight,
    concreteDark,
    steelMat,
    armorTrimMat,
    hazardMat,
    greenEmissive,
    orangeEmissive,
    cyanEmissive,
    goldEmissive,
    startLaserMat,
    finishLaserMat,
    chevronOrangeMat,
    chevronCyanMat
  );

  // =========================================================================
  // 1. COLLISION BOXES (10-Section ~714m Brutalist Megastructure Course ~1 Min)
  // =========================================================================
  const boxes: ArenaBox[] = [
    // START GATE LAUNCH PAD (y = 8.0)
    { id: 'pk-start-pad', minX: -6.0, maxX: 6.0, minY: 5.5, maxY: 8.0, minZ: 6.0, maxZ: 16.5 },
    { id: 'pk-start-rail-l', minX: -6.4, maxX: -5.6, minY: 8.0, maxY: 9.2, minZ: 6.0, maxZ: 16.5 },
    { id: 'pk-start-rail-r', minX: 5.6, maxX: 6.4, minY: 8.0, maxY: 9.2, minZ: 6.0, maxZ: 16.5 },

    // SECTION 1: RUNWAY AFTER DOWNHILL RAMP (y = 2.0) + OVERHEAD SLIDE BEAM + CROUCH-LEAN WEAVE
    { id: 'pk-s1-runway', minX: -5.5, maxX: 5.5, minY: 0.0, maxY: 2.0, minZ: -36.0, maxZ: -14.0 },
    { id: 'pk-s1-beam', minX: -5.5, maxX: 5.5, minY: 3.25, maxY: 5.8, minZ: -21.5, maxZ: -18.5 },
    { id: 'pk-s1-jamb-l', minX: -6.6, maxX: -5.4, minY: 0.0, maxY: 5.8, minZ: -21.8, maxZ: -18.2 },
    { id: 'pk-s1-jamb-r', minX: 5.4, maxX: 6.6, minY: 0.0, maxY: 5.8, minZ: -21.8, maxZ: -18.2 },
    { id: 'pk-s1-weave-ceil', minX: -5.5, maxX: 5.5, minY: 3.28, maxY: 4.8, minZ: -29.8, maxZ: -24.0 },
    { id: 'pk-s1-weave-l', minX: -5.5, maxX: -0.5, minY: 2.0, maxY: 3.28, minZ: -25.6, maxZ: -24.2 },
    { id: 'pk-s1-weave-r', minX: 0.5, maxX: 5.5, minY: 2.0, maxY: 3.28, minZ: -29.6, maxZ: -28.2 },

    // SECTION 2: ALTERNATING WALL-RUN CONCRETE SLABS OVER VOID
    { id: 'pk-s2-wall-1', minX: 3.8, maxX: 5.4, minY: 0.2, maxY: 8.8, minZ: -51.5, maxZ: -37.0, wallRunnable: true },
    { id: 'pk-s2-wall-2', minX: -5.4, maxX: -3.8, minY: 0.8, maxY: 9.4, minZ: -66.5, maxZ: -49.0, wallRunnable: true },
    { id: 'pk-s2-wall-3', minX: 3.8, maxX: 5.4, minY: 1.4, maxY: 10.0, minZ: -80.0, maxZ: -63.0, wallRunnable: true },
    { id: 'pk-s2-landing', minX: -6.0, maxX: 6.0, minY: 0.0, maxY: 2.5, minZ: -88.0, maxZ: -79.0 },

    // SECTION 3: HIGH CATWALK LANDING AFTER KINETIC SLINGSHOT (y = 12.0)
    { id: 'pk-s3-catwalk', minX: -5.5, maxX: 5.5, minY: 9.8, maxY: 12.0, minZ: -124.5, maxZ: -113.0 },
    { id: 'pk-s3-rail-l', minX: -5.9, maxX: -5.3, minY: 12.0, maxY: 13.0, minZ: -124.5, maxZ: -113.0 },
    { id: 'pk-s3-rail-r', minX: 5.3, maxX: 5.9, minY: 12.0, maxY: 13.0, minZ: -124.5, maxZ: -113.0 },

    // SECTION 4: STAGGERED B-HOP PILLARS -> DROP CHUTE STAGE (y = 12.0 -> 6.0)
    { id: 'pk-s4-pillar-1', minX: -3.6, maxX: 0.2, minY: 5.5, maxY: 12.0, minZ: -130.5, maxZ: -126.5 },
    { id: 'pk-s4-pillar-2', minX: -0.2, maxX: 3.8, minY: 5.5, maxY: 12.2, minZ: -136.5, maxZ: -132.5 },
    { id: 'pk-s4-pillar-3', minX: -3.4, maxX: 0.6, minY: 5.5, maxY: 12.3, minZ: -142.8, maxZ: -138.6 },
    { id: 'pk-s4-pillar-4', minX: -1.8, maxX: 2.6, minY: 5.5, maxY: 12.4, minZ: -149.2, maxZ: -145.0 },
    { id: 'pk-s4-drop-deck', minX: -5.5, maxX: 5.5, minY: 9.8, maxY: 12.4, minZ: -159.0, maxZ: -151.0 },

    // SECTION 5: DOUBLE SLIDE TUNNEL & VOID BRIDGES (y = 6.0 -> 3.4)
    { id: 'pk-s5-runway', minX: -5.5, maxX: 5.5, minY: 3.6, maxY: 6.0, minZ: -218.0, maxZ: -181.0 },
    { id: 'pk-s5-beam-1', minX: -5.5, maxX: 5.5, minY: 7.28, maxY: 9.6, minZ: -197.0, maxZ: -194.0 },
    { id: 'pk-s5-jamb-1l', minX: -6.5, maxX: -5.4, minY: 3.6, maxY: 9.6, minZ: -197.2, maxZ: -193.8 },
    { id: 'pk-s5-jamb-1r', minX: 5.4, maxX: 6.5, minY: 3.6, maxY: 9.6, minZ: -197.2, maxZ: -193.8 },
    { id: 'pk-s5-weave-l', minX: -5.5, maxX: -0.6, minY: 6.0, maxY: 8.6, minZ: -203.8, maxZ: -201.5 },
    { id: 'pk-s5-beam-2', minX: -5.5, maxX: 5.5, minY: 7.28, maxY: 9.6, minZ: -211.0, maxZ: -208.0 },
    { id: 'pk-s5-bridge-1', minX: -4.4, maxX: 4.4, minY: 0.8, maxY: 3.0, minZ: -250.0, maxZ: -238.5 },
    { id: 'pk-s5-bridge-2', minX: -5.5, maxX: 5.5, minY: 1.0, maxY: 3.2, minZ: -268.0, maxZ: -254.0 },
    { id: 'pk-s5-beam-3', minX: -5.5, maxX: 5.5, minY: 4.48, maxY: 6.8, minZ: -260.5, maxZ: -258.0 },

    // SECTION 6: TWIN CANYON WALL-RUN CORRIDOR (y = 3.4 -> 5.0)
    { id: 'pk-s6-wall-1', minX: -5.4, maxX: -3.8, minY: 1.6, maxY: 10.6, minZ: -285.0, maxZ: -270.0, wallRunnable: true },
    { id: 'pk-s6-wall-2', minX: 3.8, maxX: 5.4, minY: 2.0, maxY: 11.0, minZ: -299.5, maxZ: -283.0, wallRunnable: true },
    { id: 'pk-s6-mid-island', minX: -3.4, maxX: 3.4, minY: 1.6, maxY: 4.0, minZ: -308.5, maxZ: -300.5 },
    { id: 'pk-s6-wall-3', minX: -5.4, maxX: -3.8, minY: 2.6, maxY: 11.8, minZ: -327.0, maxZ: -311.0, wallRunnable: true },
    { id: 'pk-s6-wall-4', minX: 3.8, maxX: 5.4, minY: 3.2, maxY: 12.2, minZ: -341.0, maxZ: -325.0, wallRunnable: true },
    { id: 'pk-s6-landing', minX: -6.0, maxX: 6.0, minY: 2.5, maxY: 5.0, minZ: -350.0, maxZ: -339.0 },

    // SECTION 7: SKYLINE SLINGSHOT CHAIN (y = 5.0 -> 11.5 -> 16.0)
    { id: 'pk-s7-mid-catwalk', minX: -4.8, maxX: 4.8, minY: 9.2, maxY: 11.5, minZ: -389.0, maxZ: -375.0 },
    { id: 'pk-s7-beam', minX: -4.8, maxX: 4.8, minY: 12.78, maxY: 14.8, minZ: -382.6, maxZ: -380.0 },
    { id: 'pk-s7-sky-deck', minX: -6.0, maxX: 6.0, minY: 13.6, maxY: 16.0, minZ: -434.0, maxZ: -419.0 },
    { id: 'pk-s7-rail-l', minX: -6.4, maxX: -5.8, minY: 16.0, maxY: 17.0, minZ: -434.0, maxZ: -419.0 },
    { id: 'pk-s7-rail-r', minX: 5.8, maxX: 6.4, minY: 16.0, maxY: 17.0, minZ: -434.0, maxZ: -419.0 },

    // SECTION 8: MEGASTRUCTURE 2-STAGE DESCENT & CROUCH-LEAN WEAVE (y = 16.0 -> 9.0 -> 4.0)
    { id: 'pk-s8-mid-deck', minX: -5.5, maxX: 5.5, minY: 6.6, maxY: 9.0, minZ: -484.0, maxZ: -462.0 },
    { id: 'pk-s8-weave-ceil', minX: -5.5, maxX: 5.5, minY: 10.28, maxY: 12.0, minZ: -478.0, maxZ: -467.5 },
    { id: 'pk-s8-weave-r', minX: 0.6, maxX: 5.5, minY: 9.0, maxY: 10.28, minZ: -470.5, maxZ: -468.8 },
    { id: 'pk-s8-weave-l', minX: -5.5, maxX: -0.6, minY: 9.0, maxY: 10.28, minZ: -477.2, maxZ: -475.5 },
    { id: 'pk-s8-lower-runway', minX: -5.5, maxX: 5.5, minY: 1.8, maxY: 4.0, minZ: -528.0, maxZ: -508.0 },
    { id: 'pk-s8-beam', minX: -5.5, maxX: 5.5, minY: 5.26, maxY: 7.4, minZ: -518.0, maxZ: -515.0 },

    // SECTION 9: ABYSS B-HOP & WALL-KICK CLIMB (y = 4.0 -> 10.6)
    { id: 'pk-s9-pillar-1', minX: -3.8, maxX: 0.4, minY: -1.0, maxY: 4.6, minZ: -535.0, maxZ: -530.5 },
    { id: 'pk-s9-pillar-2', minX: -0.2, maxX: 4.0, minY: -1.0, maxY: 5.4, minZ: -543.0, maxZ: -538.0 },
    { id: 'pk-s9-wall-1', minX: 4.0, maxX: 5.6, minY: 3.5, maxY: 12.5, minZ: -560.5, maxZ: -544.0, wallRunnable: true },
    { id: 'pk-s9-mid-bridge', minX: -4.4, maxX: 4.4, minY: 4.2, maxY: 6.5, minZ: -569.0, maxZ: -559.0 },
    { id: 'pk-s9-wall-2', minX: -5.6, maxX: -4.0, minY: 6.0, maxY: 15.0, minZ: -586.5, maxZ: -570.0, wallRunnable: true },
    { id: 'pk-s9-pillar-3', minX: -2.8, maxX: 2.8, minY: 3.0, maxY: 8.4, minZ: -595.0, maxZ: -588.0 },
    { id: 'pk-s9-apex-stage', minX: -5.8, maxX: 5.8, minY: 8.2, maxY: 10.6, minZ: -622.0, maxZ: -608.0 },

    // SECTION 10: FINAL APEX GAUNTLET -> TWIN WALLS -> B-HOP PILLARS -> FINISH DECK (y = 10.6 -> 14.2)
    { id: 'pk-s10-wall-l', minX: -5.0, maxX: -3.6, minY: 9.2, maxY: 18.6, minZ: -654.0, maxZ: -636.0, wallRunnable: true },
    { id: 'pk-s10-wall-r', minX: 3.6, maxX: 5.0, minY: 9.2, maxY: 18.6, minZ: -654.0, maxZ: -636.0, wallRunnable: true },
    { id: 'pk-s10-catwalk', minX: -5.2, maxX: 5.2, minY: 9.8, maxY: 12.2, minZ: -666.0, maxZ: -653.0 },
    { id: 'pk-s10-pillar-1', minX: -3.4, maxX: 0.4, minY: 6.0, maxY: 12.4, minZ: -673.0, maxZ: -669.0 },
    { id: 'pk-s10-pillar-2', minX: -0.2, maxX: 3.6, minY: 6.0, maxY: 12.6, minZ: -681.0, maxZ: -677.0 },
    { id: 'pk-s10-pillar-3', minX: -2.6, maxX: 2.6, minY: 6.0, maxY: 12.8, minZ: -689.0, maxZ: -684.5 },
    { id: 'pk-finish-deck', minX: -7.5, maxX: 7.5, minY: 11.6, maxY: 14.2, minZ: -718.0, maxZ: -700.0 },
    { id: 'pk-finish-backstop', minX: -7.5, maxX: 7.5, minY: 14.2, maxY: 21.5, minZ: -719.0, maxZ: -717.5 },
  ];

  for (const b of boxes) {
    const w = b.maxX - b.minX;
    const h = b.maxY - b.minY;
    const d = b.maxZ - b.minZ;
    const geo = createMetricBox(w, h, d, 5.0);
    geometries.push(geo);

    const isDark =
      b.id.includes('rail') ||
      b.id.includes('jamb') ||
      b.id.includes('weave-l') ||
      b.id.includes('weave-r') ||
      b.id.includes('backstop');
    const mesh = new THREE.Mesh(geo, isDark ? concreteDark : concreteLight);
    mesh.position.set((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
    mesh.castShadow = castShadows;
    mesh.receiveShadow = true;
    group.add(mesh);

    // Bold industrial wall-run guide rails + chevron signs on wall-runnable slabs
    if (b.wallRunnable) {
      const innerFaceX = b.minX > 0 ? b.minX - 0.06 : b.maxX + 0.06;
      const stripGeo = new THREE.BoxGeometry(0.12, 0.24, d - 1.2);
      geometries.push(stripGeo);
      const s1 = new THREE.Mesh(stripGeo, orangeEmissive);
      s1.position.set(innerFaceX, b.minY + 3.4, (b.minZ + b.maxZ) / 2);
      group.add(s1);

      const s2 = new THREE.Mesh(stripGeo, cyanEmissive);
      s2.position.set(innerFaceX, b.minY + 5.0, (b.minZ + b.maxZ) / 2);
      group.add(s2);

      const chevGeo = new THREE.PlaneGeometry(d * 0.52, 1.35);
      geometries.push(chevGeo);
      const chev = new THREE.Mesh(chevGeo, chevronOrangeMat);
      chev.position.set(innerFaceX + (b.minX > 0 ? -0.05 : 0.05), b.minY + 6.4, (b.minZ + b.maxZ) / 2);
      chev.rotation.y = b.minX > 0 ? -Math.PI / 2 : Math.PI / 2;
      group.add(chev);

      const strutGeo = createMetricBox(w * 0.75, 24, 2.2, 6.0);
      geometries.push(strutGeo);
      const strut = new THREE.Mesh(strutGeo, concreteDark);
      strut.position.set((b.minX + b.maxX) / 2, b.minY - 12, (b.minZ + b.maxZ) / 2);
      group.add(strut);
    }

    // Hazard stripe underside on all low overhead slide beams & weave ceilings
    if (b.id.includes('-beam') || b.id.includes('weave-ceil')) {
      const hazGeo = new THREE.BoxGeometry(w + 0.08, 0.36, d + 0.08);
      geometries.push(hazGeo);
      const haz = new THREE.Mesh(hazGeo, hazardMat);
      haz.position.set((b.minX + b.maxX) / 2, b.minY + 0.2, (b.minZ + b.maxZ) / 2);
      group.add(haz);
    }

    // Glowing orange trim + abyss support column on all b-hop stepping pillars
    if (b.id.includes('-pillar-')) {
      const trimGeo = new THREE.BoxGeometry(w + 0.14, 0.18, d + 0.14);
      geometries.push(trimGeo);
      const trim = new THREE.Mesh(trimGeo, orangeEmissive);
      trim.position.set((b.minX + b.maxX) / 2, b.maxY - 0.1, (b.minZ + b.maxZ) / 2);
      group.add(trim);

      const colGeo = createMetricBox(w * 0.65, 28, d * 0.65, 6.0);
      geometries.push(colGeo);
      const col = new THREE.Mesh(colGeo, concreteDark);
      col.position.set((b.minX + b.maxX) / 2, b.minY - 14, (b.minZ + b.maxZ) / 2);
      group.add(col);
    }
  }

  // =========================================================================
  // 2. RAMPS (Downhill Slide Chutes + Uphill Kinetic Boost Ramps)
  // =========================================================================
  const ramps: ArenaRamp[] = [
    { id: 'pk-s1-downhill', minX: -5.5, maxX: 5.5, minZ: -14.0, maxZ: 6.0, baseY: 2.0, topY: 8.0, riseDir: '+z' },
    { id: 'pk-s4-drop-chute', minX: -5.5, maxX: 5.5, minZ: -181.0, maxZ: -159.0, baseY: 6.0, topY: 12.4, riseDir: '+z' },
    { id: 'pk-s5-downhill', minX: -5.2, maxX: 5.2, minZ: -234.0, maxZ: -218.0, baseY: 3.0, topY: 6.0, riseDir: '+z' },
    { id: 'pk-s8-descent-1', minX: -5.5, maxX: 5.5, minZ: -462.0, maxZ: -434.0, baseY: 9.0, topY: 16.0, riseDir: '+z' },
    { id: 'pk-s8-descent-2', minX: -5.5, maxX: 5.5, minZ: -508.0, maxZ: -484.0, baseY: 4.0, topY: 9.0, riseDir: '+z' },
    { id: 'pk-s9-climb-ramp', minX: -3.5, maxX: 3.5, minZ: -608.0, maxZ: -595.0, baseY: 8.4, topY: 10.6, riseDir: '-z' },
    { id: 'pk-s10-boost-ramp', minX: -2.6, maxX: 2.6, minZ: -696.5, maxZ: -689.0, baseY: 12.8, topY: 14.6, riseDir: '-z' },
  ];

  for (const r of ramps) {
    const rGeo = createRampMeshGeo(r);
    geometries.push(rGeo);
    const rMesh = new THREE.Mesh(rGeo, concreteLight);
    rMesh.castShadow = castShadows;
    rMesh.receiveShadow = true;
    group.add(rMesh);

    const runLen = Math.hypot(r.maxZ - r.minZ, r.topY - r.baseY);
    const slopeAngle = Math.atan2(r.topY - r.baseY, r.maxZ - r.minZ);
    const railGeo = new THREE.BoxGeometry(0.16, 0.16, runLen);
    geometries.push(railGeo);
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(railGeo, r.riseDir === '+z' ? greenEmissive : cyanEmissive);
      rail.position.set(
        side * ((r.maxX - r.minX) * 0.5 - 0.2),
        (r.baseY + r.topY) * 0.5 + 0.12,
        (r.minZ + r.maxZ) * 0.5
      );
      rail.rotation.x = r.riseDir === '+z' ? -slopeAngle : slopeAngle;
      group.add(rail);
    }
  }

  // =========================================================================
  // 3. SUSPENDED SPINNING SPEED POLES (Sections 3, 7 & 10 Slingshot Chains)
  // =========================================================================
  const poles: SpeedPole[] = [
    // Section 3 Ascent (2-pole directional upward climb onto y=12.0 catwalk at z=-113..-124.5)
    { id: 'pk-pole-1', x: -2.2, y: 4.4, z: -96.0, height: 6.8, radius: 0.34 },
    { id: 'pk-pole-2', x: 2.2, y: 8.0, z: -106.0, height: 6.8, radius: 0.34 },
    // Section 7 Skyline Chain (2-pole climb to y=11.5 mid-catwalk & 2-pole climb to y=16.0 sky-deck)
    { id: 'pk-pole-4', x: 2.4, y: 6.2, z: -358.0, height: 6.8, radius: 0.34 },
    { id: 'pk-pole-5', x: -2.4, y: 9.0, z: -368.0, height: 6.8, radius: 0.34 },
    { id: 'pk-pole-6', x: -2.4, y: 12.0, z: -397.5, height: 6.8, radius: 0.34 },
    { id: 'pk-pole-7', x: 2.4, y: 13.8, z: -408.0, height: 6.8, radius: 0.34 },
    // Section 10 Apex Entry Slingshot
    { id: 'pk-pole-9', x: 0.0, y: 11.2, z: -630.5, height: 6.8, radius: 0.34 },
  ];

  const poleShaftGeo = new THREE.CylinderGeometry(0.24, 0.28, 6.8, 12);
  const poleRingGeo = new THREE.TorusGeometry(1.15, 0.09, 8, 24);
  const poleUpConeGeo = new THREE.ConeGeometry(0.55, 0.85, 6);
  const poleFinGeo = new THREE.BoxGeometry(0.12, 1.85, 0.72);
  const poleCableGeo = new THREE.CylinderGeometry(0.08, 0.08, 18, 8);
  geometries.push(poleShaftGeo, poleRingGeo, poleUpConeGeo, poleFinGeo, poleCableGeo);

  for (const p of poles) {
    const poleGroup = new THREE.Group();
    poleGroup.position.set(p.x, p.y, p.z);

    const shaft = new THREE.Mesh(poleShaftGeo, steelMat);
    shaft.position.y = p.height * 0.5;
    shaft.castShadow = castShadows;
    poleGroup.add(shaft);

    const cable = new THREE.Mesh(poleCableGeo, steelMat);
    cable.position.y = p.height + 9;
    poleGroup.add(cable);

    const rotor = new THREE.Group();
    rotor.position.y = p.height * 0.52;

    const ringTop = new THREE.Mesh(poleRingGeo, cyanEmissive);
    ringTop.rotation.x = Math.PI / 2;
    ringTop.position.y = 0.75;
    rotor.add(ringTop);

    const ringBot = new THREE.Mesh(poleRingGeo, orangeEmissive);
    ringBot.rotation.x = Math.PI / 2;
    ringBot.position.y = -0.75;
    rotor.add(ringBot);

    // Upward-pointing glowing beacon cone signaling 3D upward slingshot lift
    const upBeacon = new THREE.Mesh(poleUpConeGeo, cyanEmissive);
    upBeacon.position.y = 1.65;
    rotor.add(upBeacon);

    for (let f = 0; f < 3; f++) {
      const ang = (f / 3) * Math.PI * 2;
      const fin = new THREE.Mesh(poleFinGeo, armorTrimMat);
      fin.position.set(Math.cos(ang) * 0.85, 0, Math.sin(ang) * 0.85);
      fin.rotation.y = -ang;
      rotor.add(fin);
    }

    poleGroup.add(rotor);
    poleRotors.push(rotor);
    group.add(poleGroup);
  }

  // =========================================================================
  // 4. KINETIC LAUNCH PADS
  // =========================================================================
  const launchPads: LaunchPad[] = [
    { id: 'pk-pad-s3', x: 0, y: 2.5, z: -86.2, radius: 1.95, impulseY: 13.5, impulseX: 0, impulseZ: -11.5 },
    { id: 'pk-pad-s6', x: 0, y: 4.0, z: -306.5, radius: 1.9, impulseY: 9.8, impulseX: 0, impulseZ: -12.0 },
    { id: 'pk-pad-s7a', x: 0, y: 5.0, z: -348.0, radius: 1.95, impulseY: 13.5, impulseX: 0, impulseZ: -12.0 },
    { id: 'pk-pad-s7b', x: 0, y: 11.5, z: -387.2, radius: 1.95, impulseY: 12.2, impulseX: 0, impulseZ: -12.0 },
    { id: 'pk-pad-s9', x: 0, y: 6.5, z: -567.2, radius: 1.9, impulseY: 11.5, impulseX: 0, impulseZ: -12.0 },
    { id: 'pk-pad-s10a', x: 0, y: 10.6, z: -620.2, radius: 1.95, impulseY: 11.8, impulseX: 0, impulseZ: -12.5 },
    { id: 'pk-pad-s10b', x: 0, y: 14.3, z: -695.4, radius: 1.65, impulseY: 7.5, impulseX: 0, impulseZ: -8.5 },
  ];

  const padFrameGeo = new THREE.CylinderGeometry(1.9, 2.1, 0.22, 8);
  const padCoreGeo = new THREE.CylinderGeometry(1.4, 1.4, 0.26, 8);
  const padRingGeo = new THREE.TorusGeometry(1.55, 0.1, 8, 24);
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

    const ring = new THREE.Mesh(padRingGeo, cyanEmissive);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.36;
    padGroup.add(ring);
    padRings.push(ring);

    group.add(padGroup);
  }

  // =========================================================================
  // 5. START GATE (Glowing Green Laser Threshold) & FINISH GATE (Gold/Cyan Portal)
  // =========================================================================
  const buildGateArch = (
    zPos: number,
    floorY: number,
    width: number,
    height: number,
    accentMat: THREE.Material,
    laserMat: THREE.MeshBasicMaterial
  ) => {
    const gate = new THREE.Group();
    gate.position.set(0, floorY, zPos);

    const pillarGeo = createMetricBox(1.1, height, 1.3, 4.0);
    const headerGeo = createMetricBox(width + 2.2, 1.15, 1.5, 4.0);
    const stripHGeo = new THREE.BoxGeometry(width + 0.1, 0.16, 0.18);
    const stripVGeo = new THREE.BoxGeometry(0.16, height - 0.2, 0.18);
    const laserBarGeo = new THREE.BoxGeometry(width, 0.045, 0.045);
    const laserGeo = new THREE.PlaneGeometry(width, height - 0.2);
    geometries.push(pillarGeo, headerGeo, stripHGeo, stripVGeo, laserBarGeo, laserGeo);

    for (const side of [-1, 1]) {
      const p = new THREE.Mesh(pillarGeo, concreteDark);
      p.position.set(side * (width * 0.5 + 0.55), height * 0.5, 0);
      p.castShadow = castShadows;
      gate.add(p);

      const sv = new THREE.Mesh(stripVGeo, accentMat);
      sv.position.set(side * (width * 0.5), height * 0.5, 0.45);
      gate.add(sv);
    }

    const header = new THREE.Mesh(headerGeo, steelMat);
    header.position.set(0, height + 0.55, 0);
    gate.add(header);

    const sh = new THREE.Mesh(stripHGeo, accentMat);
    sh.position.set(0, height + 0.02, 0.45);
    gate.add(sh);

    const laser = new THREE.Mesh(laserGeo, laserMat);
    laser.position.set(0, height * 0.5, 0);
    gate.add(laser);

    for (const beamY of [1.15, 2.45]) {
      const bar = new THREE.Mesh(laserBarGeo, accentMat);
      bar.position.set(0, beamY, 0);
      gate.add(bar);
    }

    group.add(gate);
  };

  buildGateArch(PARKOUR_START_GATE_Z, 8.0, 10.6, 5.2, greenEmissive, startLaserMat);
  buildGateArch(PARKOUR_FINISH_GATE_Z, 14.2, 12.6, 6.2, goldEmissive, finishLaserMat);

  // Subtle floor checkpoint threshold strips (all 10 checkpoints)
  const cpSpecs: [number, number, number][] = [
    [-33.0, 2.04, 10.6],
    [-80.5, 2.54, 11.4],
    [-116.5, 12.04, 10.4],
    [-184.0, 6.04, 10.6],
    [-263.0, 3.44, 10.6],
    [-342.0, 5.04, 11.4],
    [-425.0, 16.04, 11.4],
    [-523.0, 4.04, 10.6],
    [-614.0, 10.64, 11.0],
    [-658.0, 12.24, 10.0],
  ];
  for (const [cz, cy, cw] of cpSpecs) {
    const cpStripGeo = new THREE.BoxGeometry(cw, 0.08, 0.34);
    geometries.push(cpStripGeo);
    const cpStrip = new THREE.Mesh(cpStripGeo, cyanEmissive);
    cpStrip.position.set(0, cy, cz);
    group.add(cpStrip);
  }

  // Forward directional chevron signboards at key transitions
  const signGeo = new THREE.PlaneGeometry(5.6, 1.4);
  geometries.push(signGeo);
  const signPositions: [number, number, number, boolean][] = [
    [0, 4.6, -18.42, true],
    [0, 6.2, -88.5, false],
    [0, 8.6, -193.9, true],
    [0, 8.4, -350.5, false],
    [0, 11.2, -467.4, true],
    [0, 14.2, -622.5, false],
  ];
  for (const [sx, sy, sz, isOrange] of signPositions) {
    const sign = new THREE.Mesh(signGeo, isOrange ? chevronOrangeMat : chevronCyanMat);
    sign.position.set(sx, sy, sz);
    group.add(sign);
  }

  // =========================================================================
  // 6. SURROUNDING BRUTALIST MEGASTRUCTURE CANYON MONOLITHS (714m Abyss Scale)
  // =========================================================================
  const monolithGeoA = createMetricBox(16, 92, 26, 8.0);
  const monolithGeoB = createMetricBox(18, 104, 28, 8.0);
  const backMonolithGeo = createMetricBox(48, 120, 18, 8.0);
  geometries.push(monolithGeoA, monolithGeoB, backMonolithGeo);

  for (let i = 0; i < 16; i++) {
    const mz = -14 - i * 46;
    const alt = i % 2 === 0;
    const leftMon = new THREE.Mesh(alt ? monolithGeoA : monolithGeoB, concreteDark);
    leftMon.position.set(-28 - (i % 3) * 2.5, 20 + (i % 2) * 5, mz);
    group.add(leftMon);

    const rightMon = new THREE.Mesh(alt ? monolithGeoB : monolithGeoA, concreteDark);
    rightMon.position.set(28 + ((i + 1) % 3) * 2.5, 22 + ((i + 1) % 2) * 5, mz - 10);
    group.add(rightMon);
  }

  const endMonolith = new THREE.Mesh(backMonolithGeo, concreteDark);
  endMonolith.position.set(0, 32, -748);
  group.add(endMonolith);

  // Diagonal overhead megastructure sky-beams framing the entire 714m parkour canyon
  const skyBeamGeo = createMetricBox(56, 1.8, 2.2, 6.0);
  geometries.push(skyBeamGeo);
  for (let i = 0; i < 17; i++) {
    const bz = -16 - i * 42;
    const by = 22.5 + Math.sin(i * 0.7) * 4.5;
    const tilt = i % 2 === 0 ? 0.14 : -0.15;
    const beam = new THREE.Mesh(skyBeamGeo, concreteLight);
    beam.position.set(0, by, bz);
    beam.rotation.z = tilt;
    group.add(beam);
  }

  // =========================================================================
  // 7. WIREFRAME "VHS GHOST" 3D SILHOUETTE
  // =========================================================================
  const ghostGroup = buildWireframeGhost(geometries, materials);
  group.add(ghostGroup);

  const geometry: ArenaGeometry = {
    boundsHalfSize: 750,
    boundsRect: { minX: -22, maxX: 22, minZ: -724, maxZ: 20 },
    hasFloorPlane: false,
    wallRunnableBounds: false,
    boxes,
    ramps,
    poles,
    launchPads,
  };

  return {
    group,
    geometry,
    poleRotors,
    padRings,
    ghostGroup,
    startLaserMat,
    finishLaserMat,
    concreteMaterials: [concreteLight, concreteDark],
    disposables: { geometries, materials, textures: ownedTextures },
  };
}
