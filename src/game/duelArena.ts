import * as THREE from 'three';
import type { ArenaGeometry } from './physics';
import type { StrafatTextureSet } from './strafatTextures';
import { DUEL_ARENA_HALF_SIZE, buildMegastructureComplexGeometry } from './duelArenaData';

export interface BuiltDuelArena {
  group: THREE.Group;
  geometry: ArenaGeometry;
  concreteMaterials: THREE.MeshStandardMaterial[];
  collidableMeshes: THREE.Object3D[];
  dispose: () => void;
}

/**
 * Exclusive 3D Builder for "MEGASTRUCTURE COMPLEX" (Online 1v1 Duel Arena).
 * Strictly isolated from solo arenas (`levelBuilder.ts`) and parkour (`parkourCourse.ts`).
 *
 * Visual identity:
 * - Massive 124m x 124m brutalist complex rising 42m+ vertically with overhead steel truss rings
 * - Sector color-coding for instant VHS readability:
 *   North / West = Industrial Amber (#ff6a1f)
 *   South / East = Electric Cyan (#00e5ff)
 * - Perforated peek walls, fluted megapillars, glowing upward Speed Pole beacons, hazard slide lintels
 */
export function buildDuelArenaScene(
  tex: StrafatTextureSet,
  enableShadows: boolean
): BuiltDuelArena {
  const group = new THREE.Group();
  group.name = 'MegastructureComplex1v1';

  const geometry = buildMegastructureComplexGeometry();
  const collidableMeshes: THREE.Object3D[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Dedicated tiled concrete & steel materials (preserving color: 0xffffff when map is bound!)
  const concreteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.concreteMap,
      normalMap: tex.concreteNormal,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: tex.concreteRoughness,
      roughness: 0.88,
      metalness: 0.06,
    })
  );

  const floorConcreteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.floorMap,
      normalMap: tex.floorNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: tex.floorRoughness,
      roughness: 0.82,
      metalness: 0.08,
    })
  );

  const steelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.corrodedMetalMap,
      normalMap: tex.corrodedMetalNormal,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: tex.corrodedMetalRoughness,
      roughness: 0.52,
      metalness: 0.72,
    })
  );

  const hazardMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.hazardMap,
      roughness: 0.58,
      metalness: 0.14,
    })
  );

  const amberGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xff8c2b,
      emissive: 0xff5a1f,
      emissiveIntensity: 1.9,
      roughness: 0.2,
      metalness: 0.1,
      toneMapped: false,
    })
  );

  const cyanGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3bf0ff,
      emissive: 0x00d9ff,
      emissiveIntensity: 1.9,
      roughness: 0.2,
      metalness: 0.1,
      toneMapped: false,
    })
  );

  const padGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x52ffa8,
      emissive: 0x22ff7a,
      emissiveIntensity: 1.8,
      roughness: 0.22,
      metalness: 0.15,
      toneMapped: false,
    })
  );

  const concreteMaterials = [concreteMat, floorConcreteMat];

  // Helper: scale box UVs cleanly in world meters so giant 124m concrete blocks never stretch
  const makeBoxMesh = (
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
    minZ: number,
    maxZ: number,
    mat: THREE.Material,
    castShadow = true,
    tileMeters = 5.5
  ): THREE.Mesh => {
    const sx = Math.max(0.05, maxX - minX);
    const sy = Math.max(0.05, maxY - minY);
    const sz = Math.max(0.05, maxZ - minZ);
    const geo = trackGeo(new THREE.BoxGeometry(sx, sy, sz));

    // Scale UVs per face for clean world-space tiling
    const uv = geo.attributes.uv;
    const faceDims: [number, number][] = [
      [sz, sy], // +X
      [sz, sy], // -X
      [sx, sz], // +Y
      [sx, sz], // -Y
      [sx, sy], // +Z
      [sx, sy], // -Z
    ];
    for (let f = 0; f < 6; f++) {
      const [uSpan, vSpan] = faceDims[f];
      const uScale = Math.max(1, uSpan / tileMeters);
      const vScale = Math.max(1, vSpan / tileMeters);
      for (let v = 0; v < 4; v++) {
        const idx = f * 4 + v;
        uv.setXY(idx, uv.getX(idx) * uScale, uv.getY(idx) * vScale);
      }
    }
    uv.needsUpdate = true;

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5);
    mesh.castShadow = enableShadows && castShadow;
    mesh.receiveShadow = enableShadows;
    return mesh;
  };

  // 1. Build all solid boxes from ArenaGeometry (1:1 visual-to-physics parity!)
  for (const b of geometry.boxes) {
    const isFloor = b.id.startsWith('mc-deck') || b.id === 'mc-subfloor' || b.id === 'mc-atrium-deck';
    const isLintel = b.id.startsWith('mc-lintel');
    const isSteelCatwalk =
      b.id.startsWith('mc-catwalk') || b.id.startsWith('mc-skybridge') || b.id.startsWith('mc-bridge');
    const mat = isLintel ? hazardMat : isSteelCatwalk ? steelMat : isFloor ? floorConcreteMat : concreteMat;
    const mesh = makeBoxMesh(
      b.minX,
      b.maxX,
      b.minY,
      b.maxY,
      b.minZ,
      b.maxZ,
      mat,
      !isFloor,
      isLintel ? 2.4 : 6.0
    );
    group.add(mesh);
    collidableMeshes.push(mesh);

    // Emissive sector guide rails on wall-runnable highways & central megapillars for VHS readability
    if (b.wallRunnable && !b.id.startsWith('mc-tower-core')) {
      const cx = (b.minX + b.maxX) * 0.5;
      const cz = (b.minZ + b.maxZ) * 0.5;
      const isAmberSector = cx + cz < 0;
      const stripMat = isAmberSector ? amberGlowMat : cyanGlowMat;
      const sx = b.maxX - b.minX;
      const sz = b.maxZ - b.minZ;
      const stripGeo = trackGeo(new THREE.BoxGeometry(sx + 0.14, 0.28, sz + 0.14));
      for (const sy of [3.2, 7.6]) {
        if (sy < b.maxY - 0.8) {
          const strip = new THREE.Mesh(stripGeo, stripMat);
          strip.position.set(cx, sy, cz);
          group.add(strip);
        }
      }
    }
  }

  // 2. Build all ramps (exact wedge meshes matching ArenaRamp physics!)
  for (const r of geometry.ramps) {
    const sx = r.maxX - r.minX;
    const sz = r.maxZ - r.minZ;
    const sy = r.topY - r.baseY;
    const shape = new THREE.Shape();
    let geo: THREE.ExtrudeGeometry;

    if (r.riseDir === '+z' || r.riseDir === '-z') {
      shape.moveTo(0, 0);
      shape.lineTo(sz, 0);
      if (r.riseDir === '+z') {
        shape.lineTo(sz, sy);
      } else {
        shape.lineTo(0, sy);
      }
      shape.closePath();
      geo = trackGeo(new THREE.ExtrudeGeometry(shape, { depth: sx, bevelEnabled: false }));
      // Extrude runs along +Z; rotate so local X -> world Z, extrusion -> world X
      geo.rotateY(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, r.id.startsWith('mc-under') ? floorConcreteMat : steelMat);
      mesh.position.set(r.maxX, r.baseY, r.minZ);
      mesh.castShadow = enableShadows;
      mesh.receiveShadow = enableShadows;
      group.add(mesh);
      collidableMeshes.push(mesh);
    } else {
      shape.moveTo(0, 0);
      shape.lineTo(sx, 0);
      if (r.riseDir === '+x') {
        shape.lineTo(sx, sy);
      } else {
        shape.lineTo(0, sy);
      }
      shape.closePath();
      geo = trackGeo(new THREE.ExtrudeGeometry(shape, { depth: sz, bevelEnabled: false }));
      const mesh = new THREE.Mesh(geo, r.id.startsWith('mc-under') ? floorConcreteMat : steelMat);
      mesh.position.set(r.minX, r.baseY, r.minZ);
      mesh.castShadow = enableShadows;
      mesh.receiveShadow = enableShadows;
      group.add(mesh);
      collidableMeshes.push(mesh);
    }
  }

  // 3. Outer Monumental Brutalist Perimeter Walls (124m x 124m, rising 38m high!)
  const H = DUEL_ARENA_HALF_SIZE;
  const wallH = 38;
  const wallT = 2.6;
  const perimeterSpecs: [number, number, number, number, THREE.Material][] = [
    [-H - wallT, H + wallT, -H - wallT, -H, amberGlowMat], // North wall (Amber Sector)
    [-H - wallT, H + wallT, H, H + wallT, cyanGlowMat], // South wall (Cyan Sector)
    [-H - wallT, -H, -H, H, amberGlowMat], // West wall (Amber Sector)
    [H, H + wallT, -H, H, cyanGlowMat], // East wall (Cyan Sector)
  ];
  for (const [x0, x1, z0, z1, sectorMat] of perimeterSpecs) {
    const wall = makeBoxMesh(x0, x1, -4.5, wallH, z0, z1, concreteMat, false, 8.0);
    group.add(wall);
    collidableMeshes.push(wall);

    // High-altitude luminous sector band along the perimeter wall
    const band = makeBoxMesh(
      x0 === -H - wallT && x1 === -H ? -H + 0.05 : x0 === H ? H - 0.15 : x0 + 2,
      x0 === -H - wallT && x1 === -H ? -H + 0.18 : x0 === H ? H - 0.02 : x1 - 2,
      16.0,
      16.9,
      z0 === -H - wallT && z1 === -H ? -H + 0.05 : z0 === H ? H - 0.15 : z0 + 2,
      z0 === -H - wallT && z1 === -H ? -H + 0.18 : z0 === H ? H - 0.02 : z1 - 2,
      sectorMat,
      false
    );
    group.add(band);
  }

  // 4. Soaring Overhead Megastructure Steel Sky-Trusses (y = 36m..42m) framing the atrium sky
  const trussSpecs: [number, number, number, number, number, number][] = [
    [-62, 62, 35.5, 38.2, -15.0, -10.0],
    [-62, 62, 35.5, 38.2, 10.0, 15.0],
    [-15.0, -10.0, 38.2, 41.0, -62, 62],
    [10.0, 15.0, 38.2, 41.0, -62, 62],
  ];
  for (const [x0, x1, y0, y1, z0, z1] of trussSpecs) {
    const truss = makeBoxMesh(x0, x1, y0, y1, z0, z1, steelMat, false, 6.0);
    group.add(truss);
  }

  // 5. Kinetic Speed Poles with upward luminous rings & climb chevrons
  const poleRingGeo = trackGeo(new THREE.TorusGeometry(0.68, 0.09, 8, 16));
  const poleConeGeo = trackGeo(new THREE.ConeGeometry(0.54, 0.95, 8));
  for (const p of geometry.poles) {
    const isAmber = p.x + p.z < 0;
    const glowMat = isAmber ? amberGlowMat : cyanGlowMat;

    const shaft = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(p.radius, p.radius * 1.08, p.height, 10)),
      steelMat
    );
    shaft.position.set(p.x, p.y + p.height * 0.5, p.z);
    shaft.castShadow = enableShadows;
    group.add(shaft);

    for (const frac of [0.28, 0.62, 0.92]) {
      const ring = new THREE.Mesh(poleRingGeo, glowMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(p.x, p.y + p.height * frac, p.z);
      group.add(ring);
    }

    const cone = new THREE.Mesh(poleConeGeo, glowMat);
    cone.position.set(p.x, p.y + p.height + 0.75, p.z);
    group.add(cone);
  }

  // 6. Launch Pads with glowing neon emerald boost rings
  const padBaseGeo = trackGeo(new THREE.CylinderGeometry(2.0, 2.25, 0.24, 16));
  const padRingGeo = trackGeo(new THREE.TorusGeometry(1.75, 0.12, 8, 24));
  for (const pad of geometry.launchPads) {
    const scale = pad.radius / 2.1;
    const base = new THREE.Mesh(padBaseGeo, steelMat);
    base.scale.set(scale, 1, scale);
    base.position.set(pad.x, pad.y + 0.12, pad.z);
    group.add(base);

    const ring = new THREE.Mesh(padRingGeo, padGlowMat);
    ring.scale.set(scale, scale, 1);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(pad.x, pad.y + 0.28, pad.z);
    group.add(ring);
  }

  // 7. Distinct Sector Accent Point Lights (Amber NW vs Cyan SE + Underpass glow)
  const amberLight = new THREE.PointLight(0xff7728, 95, 78, 1.4);
  amberLight.position.set(-34, 18, -34);
  group.add(amberLight);

  const cyanLight = new THREE.PointLight(0x00e5ff, 95, 78, 1.4);
  cyanLight.position.set(34, 18, 34);
  group.add(cyanLight);

  const underLight = new THREE.PointLight(0xff5a1f, 36, 34, 1.5);
  underLight.position.set(0, -1.8, 0);
  group.add(underLight);

  return {
    group,
    geometry,
    concreteMaterials,
    collidableMeshes,
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
