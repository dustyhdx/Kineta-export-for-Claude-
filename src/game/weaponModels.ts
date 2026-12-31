import * as THREE from 'three';
import { buildNormalMapFromHeight } from './strafatTextures';
import type { WeaponId } from './types';

export interface WeaponArsenal {
  models: Record<WeaponId, THREE.Group>;
  dispose: () => void;
}

/** Deterministic seeded PRNG (Mulberry32) for repeatable art-directed weapon finishes */
function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function toTexture(
  canvas: HTMLCanvasElement,
  isSrgb: boolean,
  maxAnisotropy: number,
  repX = 1,
  repY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  if (isSrgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repX, repY);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates dedicated high-detail PBR materials & textures exclusively for each of the 3
 * first-person weapon viewmodels (independent of arena concrete/metal textures):
 *
 * 1. V-01 Revolver: Cold-blued forged gunmetal + fluted tarnished brass + diamond-checkered bakelite grip
 * 2. K-08 Rail Rifle: Stenciled ceramic-white composite + wound copper accelerator coils + twill carbon rails
 * 3. M-14 Pulse SMG: Stamped olive-drab steel + heat-blued perforated shroud + stippled tactical polymer
 */
export function buildWeaponArsenal(maxAnisotropy: number): WeaponArsenal {
  const rng = makeRng(0x9017f3a1);
  const textures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];
  const geometries: THREE.BufferGeometry[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  // =========================================================================
  // WEAPON 1: V-01 REVOLVER — BLUED FORGED STEEL, FLUTED BRASS, CHECKERED GRIP
  // =========================================================================

  // 1A. Cold-Blued Forged Steel (albedo + normal + roughness)
  const [rvSteelC, rvSteelCtx] = makeCanvas(512, 512);
  const [rvSteelHC, rvSteelHCtx] = makeCanvas(256, 256);
  const [rvSteelRC, rvSteelRCtx] = makeCanvas(256, 256);

  const bluedGrad = rvSteelCtx.createLinearGradient(0, 0, 512, 512);
  bluedGrad.addColorStop(0, '#303b48');
  bluedGrad.addColorStop(0.5, '#252e38');
  bluedGrad.addColorStop(1, '#36414f');
  rvSteelCtx.fillStyle = bluedGrad;
  rvSteelCtx.fillRect(0, 0, 512, 512);

  rvSteelHCtx.fillStyle = '#909090';
  rvSteelHCtx.fillRect(0, 0, 256, 256);
  rvSteelRCtx.fillStyle = '#7c7c7c'; // satin blued steel ~0.48
  rvSteelRCtx.fillRect(0, 0, 256, 256);

  // Fine horizontal CNC brushed machining striations
  for (let i = 0; i < 420; i++) {
    const y = rng() * 512;
    const bright = rng() > 0.45;
    rvSteelCtx.fillStyle = bright ? 'rgba(182, 198, 214, 0.14)' : 'rgba(14, 18, 24, 0.22)';
    rvSteelCtx.fillRect(0, y, 512, 1 + rng() * 1.4);
    rvSteelHCtx.fillStyle = bright ? 'rgba(165, 165, 165, 0.24)' : 'rgba(105, 105, 105, 0.24)';
    rvSteelHCtx.fillRect(0, y * 0.5, 256, 1);
  }

  // Machined lightening flutes & bevel edge wear (silver bare steel highlights!)
  rvSteelCtx.strokeStyle = 'rgba(205, 214, 224, 0.52)';
  rvSteelCtx.lineWidth = 6;
  rvSteelCtx.strokeRect(5, 5, 502, 502);
  rvSteelRCtx.strokeStyle = '#383838'; // glossy worn edges
  rvSteelRCtx.lineWidth = 5;
  rvSteelRCtx.strokeRect(3, 3, 250, 250);

  // Recessed machined grooves & hex pin heads
  for (let g = 0; g < 3; g++) {
    const gy = 110 + g * 140;
    rvSteelCtx.fillStyle = 'rgba(15, 20, 26, 0.65)';
    rvSteelCtx.fillRect(32, gy, 448, 12);
    rvSteelCtx.fillStyle = 'rgba(175, 190, 208, 0.35)';
    rvSteelCtx.fillRect(32, gy + 12, 448, 3);
    rvSteelHCtx.fillStyle = '#282828';
    rvSteelHCtx.fillRect(16, gy * 0.5, 224, 6);
  }

  // Crisp laser-etched industrial serial stamping
  rvSteelCtx.fillStyle = 'rgba(216, 224, 232, 0.58)';
  rvSteelCtx.font = 'bold 26px monospace';
  rvSteelCtx.fillText('V-01 // .44 KIN', 44, 78);
  rvSteelCtx.font = 'bold 18px monospace';
  rvSteelCtx.fillText('PRECISION MATCH GRADE', 44, 466);

  // Subtle powder-burn carbon fouling & micro scratches
  for (let i = 0; i < 140; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const len = 10 + rng() * 44;
    const ang = (rng() - 0.5) * 0.3;
    rvSteelCtx.strokeStyle = `rgba(215, 224, 235, ${0.18 + rng() * 0.28})`;
    rvSteelCtx.lineWidth = 1;
    rvSteelCtx.beginPath();
    rvSteelCtx.moveTo(x, y);
    rvSteelCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    rvSteelCtx.stroke();
  }

  const rvSteelMap = trackTex(toTexture(rvSteelC, true, maxAnisotropy));
  const rvSteelNormal = trackTex(buildNormalMapFromHeight(rvSteelHC, 2.5, maxAnisotropy));
  const rvSteelRough = trackTex(toTexture(rvSteelRC, false, maxAnisotropy));

  const revolverBluedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: rvSteelMap,
      normalMap: rvSteelNormal,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: rvSteelRough,
      roughness: 0.52,
      metalness: 0.84,
    })
  );

  // 1B. Burnished Tarnished Brass & Fluted Cylinder
  const [rvBrassC, rvBrassCtx] = makeCanvas(512, 256);
  const [rvBrassHC, rvBrassHCtx] = makeCanvas(256, 128);
  const [rvBrassRC, rvBrassRCtx] = makeCanvas(256, 128);

  const brassGrad = rvBrassCtx.createLinearGradient(0, 0, 512, 0);
  brassGrad.addColorStop(0, '#a67f3d');
  brassGrad.addColorStop(0.25, '#d6b267');
  brassGrad.addColorStop(0.5, '#8f6a2e');
  brassGrad.addColorStop(0.75, '#cfa95c');
  brassGrad.addColorStop(1, '#a67f3d');
  rvBrassCtx.fillStyle = brassGrad;
  rvBrassCtx.fillRect(0, 0, 512, 256);
  rvBrassHCtx.fillStyle = '#989898';
  rvBrassHCtx.fillRect(0, 0, 256, 128);
  rvBrassRCtx.fillStyle = '#626262';
  rvBrassRCtx.fillRect(0, 0, 256, 128);

  // 6 machined cylinder flutes around the wrap circumference
  for (let f = 0; f < 6; f++) {
    const fx = (f / 6) * 512 + 16;
    rvBrassCtx.fillStyle = 'rgba(42, 30, 14, 0.58)';
    rvBrassCtx.fillRect(fx, 34, 44, 188);
    rvBrassCtx.strokeStyle = 'rgba(248, 224, 162, 0.52)';
    rvBrassCtx.lineWidth = 2;
    rvBrassCtx.strokeRect(fx, 34, 44, 188);

    rvBrassHCtx.fillStyle = '#222222';
    rvBrassHCtx.fillRect(fx * 0.5, 17, 22, 94);
    rvBrassRCtx.fillStyle = '#a8a8a8';
    rvBrassRCtx.fillRect(fx * 0.5, 17, 22, 94);
  }
  // Lathe turning horizontal lines
  for (let y = 0; y < 256; y += 3) {
    rvBrassCtx.fillStyle = y % 6 === 0 ? 'rgba(255, 240, 190, 0.14)' : 'rgba(30, 20, 8, 0.14)';
    rvBrassCtx.fillRect(0, y, 512, 1);
  }

  const rvBrassMap = trackTex(toTexture(rvBrassC, true, maxAnisotropy));
  const rvBrassNormal = trackTex(buildNormalMapFromHeight(rvBrassHC, 2.8, maxAnisotropy));
  const rvBrassRough = trackTex(toTexture(rvBrassRC, false, maxAnisotropy));

  const revolverBrassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: rvBrassMap,
      normalMap: rvBrassNormal,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughnessMap: rvBrassRough,
      roughness: 0.42,
      metalness: 0.88,
    })
  );

  // 1C. Diamond-Checkered Walnut/Bakelite Grip
  const [rvGripC, rvGripCtx] = makeCanvas(256, 256);
  const [rvGripHC, rvGripHCtx] = makeCanvas(256, 256);

  rvGripCtx.fillStyle = '#4e291c';
  rvGripCtx.fillRect(0, 0, 256, 256);
  rvGripHCtx.fillStyle = '#606060';
  rvGripHCtx.fillRect(0, 0, 256, 256);

  // Warm wood-grain streaks
  for (let i = 0; i < 65; i++) {
    rvGripCtx.fillStyle = rng() > 0.5 ? 'rgba(110, 56, 34, 0.28)' : 'rgba(28, 12, 8, 0.34)';
    rvGripCtx.fillRect(rng() * 256, 0, 3 + rng() * 6, 256);
  }
  // Crisp diamond checkering grooves
  rvGripCtx.strokeStyle = 'rgba(22, 10, 6, 0.65)';
  rvGripCtx.lineWidth = 2;
  rvGripHCtx.strokeStyle = '#d8d8d8';
  rvGripHCtx.lineWidth = 3;
  for (let i = -256; i < 512; i += 14) {
    rvGripCtx.beginPath();
    rvGripCtx.moveTo(i, 0);
    rvGripCtx.lineTo(i + 256, 256);
    rvGripCtx.moveTo(i + 256, 0);
    rvGripCtx.lineTo(i, 256);
    rvGripCtx.stroke();

    rvGripHCtx.beginPath();
    rvGripHCtx.moveTo(i, 0);
    rvGripHCtx.lineTo(i + 256, 256);
    rvGripHCtx.moveTo(i + 256, 0);
    rvGripHCtx.lineTo(i, 256);
    rvGripHCtx.stroke();
  }
  // Brass medallion screw
  rvGripCtx.fillStyle = '#c8a252';
  rvGripCtx.beginPath();
  rvGripCtx.arc(128, 128, 14, 0, Math.PI * 2);
  rvGripCtx.fill();
  rvGripCtx.strokeStyle = '#2d1c0c';
  rvGripCtx.lineWidth = 3;
  rvGripCtx.beginPath();
  rvGripCtx.moveTo(118, 128);
  rvGripCtx.lineTo(138, 128);
  rvGripCtx.stroke();

  const rvGripMap = trackTex(toTexture(rvGripC, true, maxAnisotropy));
  const rvGripNormal = trackTex(buildNormalMapFromHeight(rvGripHC, 2.2, maxAnisotropy));

  const revolverGripMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: rvGripMap,
      normalMap: rvGripNormal,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughness: 0.78,
      metalness: 0.08,
    })
  );

  // =========================================================================
  // WEAPON 2: K-08 RAIL RIFLE — INDUSTRIAL CERAMIC, WOUND COPPER COILS, CARBON
  // =========================================================================

  // 2A. Stenciled Industrial Ceramic White Composite
  const [rlCerC, rlCerCtx] = makeCanvas(512, 512);
  const [rlCerHC, rlCerHCtx] = makeCanvas(256, 256);
  const [rlCerRC, rlCerRCtx] = makeCanvas(256, 256);

  rlCerCtx.fillStyle = '#d4d9dc';
  rlCerCtx.fillRect(0, 0, 512, 512);
  rlCerHCtx.fillStyle = '#a0a0a0';
  rlCerHCtx.fillRect(0, 0, 256, 256);
  rlCerRCtx.fillStyle = '#606060'; // smooth ceramic enamel ~0.37
  rlCerRCtx.fillRect(0, 0, 256, 256);

  // High-contrast industrial panel divisions & tech trim stripe
  rlCerCtx.fillStyle = '#20262e';
  rlCerCtx.fillRect(0, 390, 512, 54);
  rlCerCtx.fillStyle = '#00d9ff';
  rlCerCtx.fillRect(0, 382, 512, 8);

  // Caution diagonal chevrons on lower cowling band
  rlCerCtx.fillStyle = '#f2b705';
  for (let x = -40; x < 560; x += 48) {
    rlCerCtx.beginPath();
    rlCerCtx.moveTo(x, 444);
    rlCerCtx.lineTo(x + 20, 444);
    rlCerCtx.lineTo(x + 42, 390);
    rlCerCtx.lineTo(x + 22, 390);
    rlCerCtx.closePath();
    rlCerCtx.fill();
  }

  // Deep CNC panel seam grooves & hex screws
  rlCerCtx.strokeStyle = 'rgba(26, 32, 40, 0.78)';
  rlCerCtx.lineWidth = 4;
  rlCerCtx.strokeRect(10, 10, 492, 360);
  rlCerCtx.beginPath();
  rlCerCtx.moveTo(10, 190);
  rlCerCtx.lineTo(502, 190);
  rlCerCtx.moveTo(256, 10);
  rlCerCtx.lineTo(256, 370);
  rlCerCtx.stroke();

  rlCerHCtx.strokeStyle = '#222222';
  rlCerHCtx.lineWidth = 3;
  rlCerHCtx.strokeRect(5, 5, 246, 180);
  rlCerHCtx.beginPath();
  rlCerHCtx.moveTo(5, 95);
  rlCerHCtx.lineTo(251, 95);
  rlCerHCtx.moveTo(128, 5);
  rlCerHCtx.lineTo(128, 185);
  rlCerHCtx.stroke();

  // Crisp railgun stencil typography
  rlCerCtx.fillStyle = '#1b2028';
  rlCerCtx.font = 'bold 34px monospace';
  rlCerCtx.fillText('K-08 RAIL', 32, 86);
  rlCerCtx.font = 'bold 20px monospace';
  rlCerCtx.fillText('HV-CONDENSER // 48kV', 32, 130);
  rlCerCtx.fillStyle = '#d94816';
  rlCerCtx.fillText('DANGER MAGNETIC FLUX', 274, 246);

  // Chipped ceramic edge wear exposing raw dark titanium & scorch marks
  for (let i = 0; i < 85; i++) {
    const x = rng() * 512;
    const y = rng() * 380;
    const w = 4 + rng() * 18;
    const h = 2 + rng() * 9;
    rlCerCtx.fillStyle = rng() > 0.35 ? 'rgba(52, 58, 66, 0.72)' : 'rgba(130, 136, 142, 0.45)';
    rlCerCtx.fillRect(x, y, w, h);
    rlCerRCtx.fillStyle = '#d0d0d0'; // matte chipped spots
    rlCerRCtx.fillRect(x * 0.5, y * 0.5, w * 0.5, h * 0.5);
  }

  const rlCerMap = trackTex(toTexture(rlCerC, true, maxAnisotropy));
  const rlCerNormal = trackTex(buildNormalMapFromHeight(rlCerHC, 2.3, maxAnisotropy));
  const rlCerRough = trackTex(toTexture(rlCerRC, false, maxAnisotropy));

  const railCeramicMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: rlCerMap,
      normalMap: rlCerNormal,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: rlCerRough,
      roughness: 0.44,
      metalness: 0.22,
    })
  );

  // 2B. Tightly Wound Electromagnetic Copper Accelerator Coils
  const [rlCopC, rlCopCtx] = makeCanvas(256, 256);
  const [rlCopHC, rlCopHCtx] = makeCanvas(256, 256);
  const [rlCopRC, rlCopRCtx] = makeCanvas(256, 256);

  rlCopCtx.fillStyle = '#472212';
  rlCopCtx.fillRect(0, 0, 256, 256);
  rlCopHCtx.fillStyle = '#181818';
  rlCopHCtx.fillRect(0, 0, 256, 256);
  rlCopRCtx.fillStyle = '#505050';
  rlCopRCtx.fillRect(0, 0, 256, 256);

  // Tightly wrapped glowing copper wire turns with cylindrical specular profile
  for (let y = 0; y < 256; y += 16) {
    const wireGrad = rlCopCtx.createLinearGradient(0, y, 0, y + 14);
    wireGrad.addColorStop(0, '#5a2b16');
    wireGrad.addColorStop(0.28, '#d4743e');
    wireGrad.addColorStop(0.5, '#f2a266');
    wireGrad.addColorStop(0.76, '#b85c2b');
    wireGrad.addColorStop(1, '#3b190b');
    rlCopCtx.fillStyle = wireGrad;
    rlCopCtx.fillRect(0, y, 256, 14);

    const hGrad = rlCopHCtx.createLinearGradient(0, y, 0, y + 14);
    hGrad.addColorStop(0, '#222222');
    hGrad.addColorStop(0.5, '#f0f0f0');
    hGrad.addColorStop(1, '#222222');
    rlCopHCtx.fillStyle = hGrad;
    rlCopHCtx.fillRect(0, y, 256, 14);
  }
  // Thermal blueing streak across copper windings
  const heatOverlay = rlCopCtx.createLinearGradient(0, 0, 256, 0);
  heatOverlay.addColorStop(0, 'rgba(35, 70, 120, 0.25)');
  heatOverlay.addColorStop(0.5, 'rgba(0, 0, 0, 0)');
  heatOverlay.addColorStop(1, 'rgba(110, 42, 130, 0.22)');
  rlCopCtx.fillStyle = heatOverlay;
  rlCopCtx.fillRect(0, 0, 256, 256);

  const rlCopMap = trackTex(toTexture(rlCopC, true, maxAnisotropy, 1, 2));
  const rlCopNormal = trackTex(buildNormalMapFromHeight(rlCopHC, 3.2, maxAnisotropy));
  rlCopNormal.repeat.set(1, 2);
  const rlCopRough = trackTex(toTexture(rlCopRC, false, maxAnisotropy, 1, 2));

  const railCopperMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: rlCopMap,
      normalMap: rlCopNormal,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: rlCopRough,
      roughness: 0.34,
      metalness: 0.9,
    })
  );

  // 2C. Diagonal Carbon-Fiber & CNC Titanium Rail Core
  const [rlCarbC, rlCarbCtx] = makeCanvas(256, 256);
  const [rlCarbHC, rlCarbHCtx] = makeCanvas(256, 256);

  rlCarbCtx.fillStyle = '#1b2028';
  rlCarbCtx.fillRect(0, 0, 256, 256);
  rlCarbHCtx.fillStyle = '#707070';
  rlCarbHCtx.fillRect(0, 0, 256, 256);

  // Woven 2x2 twill carbon pattern
  const cell = 12;
  for (let y = 0; y < 256; y += cell) {
    for (let x = 0; x < 256; x += cell) {
      const phase = ((x / cell + y / cell) | 0) % 2 === 0;
      const g = rlCarbCtx.createLinearGradient(x, y, x + cell, y + cell);
      if (phase) {
        g.addColorStop(0, '#3a4352');
        g.addColorStop(1, '#1d222b');
      } else {
        g.addColorStop(0, '#161a21');
        g.addColorStop(1, '#2f3744');
      }
      rlCarbCtx.fillStyle = g;
      rlCarbCtx.fillRect(x, y, cell - 1, cell - 1);

      rlCarbHCtx.fillStyle = phase ? '#b8b8b8' : '#585858';
      rlCarbHCtx.fillRect(x, y, cell - 1, cell - 1);
    }
  }
  const rlCarbMap = trackTex(toTexture(rlCarbC, true, maxAnisotropy, 2, 2));
  const rlCarbNormal = trackTex(buildNormalMapFromHeight(rlCarbHC, 1.8, maxAnisotropy));
  rlCarbNormal.repeat.set(2, 2);

  const railCarbonMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: rlCarbMap,
      normalMap: rlCarbNormal,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughness: 0.36,
      metalness: 0.62,
    })
  );

  // =========================================================================
  // WEAPON 3: M-14 PULSE SMG — STAMPED OLIVE STEEL, PERFORATED SHROUD, POLYMER
  // =========================================================================

  // 3A. Stamped Olive-Drab Industrial Steel Receiver
  const [smgOlvC, smgOlvCtx] = makeCanvas(512, 512);
  const [smgOlvHC, smgOlvHCtx] = makeCanvas(256, 256);
  const [smgOlvRC, smgOlvRCtx] = makeCanvas(256, 256);

  smgOlvCtx.fillStyle = '#4e5943';
  smgOlvCtx.fillRect(0, 0, 512, 512);
  smgOlvHCtx.fillStyle = '#8e8e8e';
  smgOlvHCtx.fillRect(0, 0, 256, 256);
  smgOlvRCtx.fillStyle = '#a4a4a4'; // matte parkerized olive finish ~0.64
  smgOlvRCtx.fillRect(0, 0, 256, 256);

  // Mottled industrial olive paint & weathered oil patches
  for (let i = 0; i < 75; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const r = 18 + rng() * 54;
    const g = smgOlvCtx.createRadialGradient(x, y, 2, x, y, r);
    g.addColorStop(0, rng() > 0.5 ? 'rgba(34, 40, 28, 0.42)' : 'rgba(104, 114, 88, 0.28)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    smgOlvCtx.fillStyle = g;
    smgOlvCtx.beginPath();
    smgOlvCtx.arc(x, y, r, 0, Math.PI * 2);
    smgOlvCtx.fill();
  }

  // Stamped steel strengthening ribs & punch rivets
  smgOlvCtx.strokeStyle = 'rgba(22, 26, 18, 0.72)';
  smgOlvCtx.lineWidth = 4;
  smgOlvCtx.strokeRect(12, 12, 488, 488);
  smgOlvHCtx.strokeStyle = '#303030';
  smgOlvHCtx.lineWidth = 2.5;
  smgOlvHCtx.strokeRect(6, 6, 244, 244);

  for (let r = 0; r < 6; r++) {
    const rx = 48 + r * 82;
    for (const ry of [44, 468]) {
      smgOlvCtx.fillStyle = '#252a20';
      smgOlvCtx.beginPath();
      smgOlvCtx.arc(rx, ry, 7, 0, Math.PI * 2);
      smgOlvCtx.fill();
      smgOlvCtx.fillStyle = '#9aa38e';
      smgOlvCtx.beginPath();
      smgOlvCtx.arc(rx - 2, ry - 2, 2.5, 0, Math.PI * 2);
      smgOlvCtx.fill();

      smgOlvHCtx.fillStyle = '#e5e5e5';
      smgOlvHCtx.beginPath();
      smgOlvHCtx.arc(rx * 0.5, ry * 0.5, 4, 0, Math.PI * 2);
      smgOlvHCtx.fill();
    }
  }

  // Stamped selector & industrial stencil lettering
  smgOlvCtx.fillStyle = 'rgba(232, 224, 198, 0.78)';
  smgOlvCtx.font = 'bold 34px monospace';
  smgOlvCtx.fillText('M-14 PULSE', 42, 150);
  smgOlvCtx.fillStyle = '#ff6a26';
  smgOlvCtx.font = 'bold 24px monospace';
  smgOlvCtx.fillText('AUTO // 800 RPM', 42, 194);

  // Scuffed bare-steel edge scratches
  for (let i = 0; i < 120; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const len = 8 + rng() * 34;
    const ang = (rng() - 0.5) * 0.8;
    smgOlvCtx.strokeStyle = `rgba(188, 192, 186, ${0.24 + rng() * 0.34})`;
    smgOlvCtx.lineWidth = 1.4;
    smgOlvCtx.beginPath();
    smgOlvCtx.moveTo(x, y);
    smgOlvCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    smgOlvCtx.stroke();

    smgOlvRCtx.strokeStyle = '#383838';
    smgOlvRCtx.lineWidth = 1.5;
    smgOlvRCtx.beginPath();
    smgOlvRCtx.moveTo(x * 0.5, y * 0.5);
    smgOlvRCtx.lineTo((x + Math.cos(ang) * len) * 0.5, (y + Math.sin(ang) * len) * 0.5);
    smgOlvRCtx.stroke();
  }

  const smgOlvMap = trackTex(toTexture(smgOlvC, true, maxAnisotropy));
  const smgOlvNormal = trackTex(buildNormalMapFromHeight(smgOlvHC, 2.4, maxAnisotropy));
  const smgOlvRough = trackTex(toTexture(smgOlvRC, false, maxAnisotropy));

  const smgOliveMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: smgOlvMap,
      normalMap: smgOlvNormal,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: smgOlvRough,
      roughness: 0.62,
      metalness: 0.56,
    })
  );

  // 3B. Perforated Heat-Tempered Barrel Shroud + Safety-Orange Industrial Stripe
  const [smgShrC, smgShrCtx] = makeCanvas(512, 256);
  const [smgShrHC, smgShrHCtx] = makeCanvas(256, 128);

  const heatGrad = smgShrCtx.createLinearGradient(0, 0, 512, 0);
  heatGrad.addColorStop(0, '#33363b');
  heatGrad.addColorStop(0.55, '#3d3944');
  heatGrad.addColorStop(0.82, '#5a4438'); // straw/bronze muzzle heat temper
  heatGrad.addColorStop(1, '#394058'); // blued tip
  smgShrCtx.fillStyle = heatGrad;
  smgShrCtx.fillRect(0, 0, 512, 256);
  smgShrHCtx.fillStyle = '#9a9a9a';
  smgShrHCtx.fillRect(0, 0, 256, 128);

  // High-contrast safety orange tactical identification band
  smgShrCtx.fillStyle = '#e85820';
  smgShrCtx.fillRect(68, 0, 48, 256);
  smgShrCtx.fillStyle = '#181a1d';
  smgShrCtx.fillRect(116, 0, 12, 256);

  // Stamped circular cooling perforations along barrel jacket
  for (let col = 0; col < 7; col++) {
    for (let row = 0; row < 4; row++) {
      const cx = 160 + col * 48 + (row % 2) * 20;
      const cy = 32 + row * 62;
      smgShrCtx.fillStyle = '#101215';
      smgShrCtx.beginPath();
      smgShrCtx.arc(cx, cy, 13, 0, Math.PI * 2);
      smgShrCtx.fill();
      smgShrCtx.strokeStyle = 'rgba(182, 188, 196, 0.35)';
      smgShrCtx.lineWidth = 2;
      smgShrCtx.stroke();

      smgShrHCtx.fillStyle = '#101010';
      smgShrHCtx.beginPath();
      smgShrHCtx.arc(cx * 0.5, cy * 0.5, 6.5, 0, Math.PI * 2);
      smgShrHCtx.fill();
    }
  }

  const smgShrMap = trackTex(toTexture(smgShrC, true, maxAnisotropy));
  const smgShrNormal = trackTex(buildNormalMapFromHeight(smgShrHC, 3.0, maxAnisotropy));

  const smgShroudMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: smgShrMap,
      normalMap: smgShrNormal,
      normalScale: new THREE.Vector2(1.3, 1.3),
      roughness: 0.42,
      metalness: 0.78,
    })
  );

  // 3C. Stippled Charcoal Tactical Polymer (Grip & Ribbed Magazine)
  const [smgPolC, smgPolCtx] = makeCanvas(256, 256);
  const [smgPolHC, smgPolHCtx] = makeCanvas(256, 256);

  smgPolCtx.fillStyle = '#24272c';
  smgPolCtx.fillRect(0, 0, 256, 256);
  smgPolHCtx.fillStyle = '#707070';
  smgPolHCtx.fillRect(0, 0, 256, 256);

  // Molded horizontal grip/magazine ribs
  for (let y = 16; y < 256; y += 22) {
    smgPolCtx.fillStyle = 'rgba(12, 14, 17, 0.65)';
    smgPolCtx.fillRect(0, y, 256, 6);
    smgPolCtx.fillStyle = 'rgba(72, 78, 88, 0.32)';
    smgPolCtx.fillRect(0, y + 6, 256, 3);
    smgPolHCtx.fillStyle = '#242424';
    smgPolHCtx.fillRect(0, y, 256, 6);
  }
  // Fine glass-filled polymer stipple grain
  for (let i = 0; i < 3200; i++) {
    const x = rng() * 256;
    const y = rng() * 256;
    const bright = rng() > 0.5;
    smgPolCtx.fillStyle = bright ? 'rgba(84, 90, 100, 0.25)' : 'rgba(10, 12, 15, 0.3)';
    smgPolCtx.fillRect(x, y, 2, 2);
    smgPolHCtx.fillStyle = bright ? '#b6b6b6' : '#3a3a3a';
    smgPolHCtx.fillRect(x, y, 2, 2);
  }

  const smgPolMap = trackTex(toTexture(smgPolC, true, maxAnisotropy));
  const smgPolNormal = trackTex(buildNormalMapFromHeight(smgPolHC, 2.0, maxAnisotropy));

  const smgPolymerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: smgPolMap,
      normalMap: smgPolNormal,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughness: 0.88,
      metalness: 0.08,
    })
  );

  // Shared emissive tritium / optic accent materials
  const accentAmber = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffb74d,
      emissive: 0xff8c1a,
      emissiveIntensity: 1.75,
      roughness: 0.2,
      metalness: 0.1,
      toneMapped: false,
    })
  );

  const accentCyan = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x00f0ff,
      emissive: 0x00d9ff,
      emissiveIntensity: 1.85,
      roughness: 0.18,
      metalness: 0.15,
      toneMapped: false,
    })
  );

  const accentOrange = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xff5a1f,
      emissive: 0xff4500,
      emissiveIntensity: 1.75,
      roughness: 0.22,
      metalness: 0.15,
      toneMapped: false,
    })
  );

  const opticGlass = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x70d8ff,
      emissive: 0x0b3a4a,
      emissiveIntensity: 0.5,
      roughness: 0.08,
      metalness: 0.15,
      transparent: true,
      opacity: 0.34,
    })
  );

  // =========================================================================
  // BUILD COMPOSITE MULTI-PART VIEWMODELS (10–14 DISTINCT PARTS EACH)
  // =========================================================================

  // --- 1. V-01 REVOLVER ---
  const revolver = new THREE.Group();
  {
    // Heavy slab blued barrel & underlug
    const barrel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.052, 0.068, 0.35)), revolverBluedMat);
    barrel.position.set(0, 0.032, -0.145);
    revolver.add(barrel);

    // Muzzle bore crown
    const muzzle = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.017, 0.019, 0.04, 12)), revolverBrassMat);
    muzzle.rotation.x = Math.PI / 2;
    muzzle.position.set(0, 0.042, -0.325);
    revolver.add(muzzle);

    // Vented top sight rib
    const topRib = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.034, 0.02, 0.31)), revolverBluedMat);
    topRib.position.set(0, 0.074, -0.135);
    revolver.add(topRib);

    // Brass barrel bands & cooling clamp rings
    for (const cz of [-0.055, -0.155, -0.255]) {
      const clamp = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.062, 0.074, 0.016)), revolverBrassMat);
      clamp.position.set(0, 0.032, cz);
      revolver.add(clamp);
    }

    // Fluted tarnished brass 6-chamber cylinder
    const cylinder = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.044, 0.044, 0.098, 12)), revolverBrassMat);
    cylinder.rotation.x = Math.PI / 2;
    cylinder.position.set(0, 0.016, 0.042);
    revolver.add(cylinder);

    // Forged blued receiver frame & top strap
    const receiver = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.056, 0.088, 0.16)), revolverBluedMat);
    receiver.position.set(0, -0.012, 0.062);
    revolver.add(receiver);

    const topStrap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.046, 0.018, 0.14)), revolverBluedMat);
    topStrap.position.set(0, 0.068, 0.046);
    revolver.add(topStrap);

    // Exposed cocked brass hammer spur
    const hammer = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.016, 0.036, 0.032)), revolverBrassMat);
    hammer.position.set(0, 0.058, 0.128);
    hammer.rotation.x = -0.45;
    revolver.add(hammer);

    // Ejector rod under barrel
    const ejector = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.008, 0.008, 0.22, 8)), revolverBrassMat);
    ejector.rotation.x = Math.PI / 2;
    ejector.position.set(0, -0.006, -0.14);
    revolver.add(ejector);

    // Trigger guard loop
    const triggerGuard = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.022, 0.038, 0.072)), revolverBrassMat);
    triggerGuard.position.set(0, -0.066, 0.036);
    revolver.add(triggerGuard);

    // Diamond-checkered walnut/bakelite grip
    const grip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.048, 0.155, 0.078)), revolverGripMat);
    grip.position.set(0, -0.105, 0.115);
    grip.rotation.x = 0.28;
    revolver.add(grip);

    // Glowing amber tritium front & rear notch sights
    const frontSight = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.012, 0.022, 0.022)), accentAmber);
    frontSight.position.set(0, 0.092, -0.285);
    revolver.add(frontSight);

    for (const rx of [-0.014, 0.014]) {
      const rearDot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.007, 0.009, 0.008)), accentAmber);
      rearDot.position.set(rx, 0.08, 0.106);
      revolver.add(rearDot);
    }
  }

  // --- 2. K-08 RAIL RIFLE ---
  const railgun = new THREE.Group();
  {
    // Stenciled white ceramic rear receiver cowling
    const chassis = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.092, 0.098, 0.34)), railCeramicMat);
    chassis.position.set(0, 0, 0.055);
    railgun.add(chassis);

    // Ceramic angled side armor plates along forward accelerator
    for (const sx of [-0.052, 0.052]) {
      const sideCowling = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.018, 0.066, 0.32)), railCeramicMat);
      sideCowling.position.set(sx, 0.014, -0.18);
      railgun.add(sideCowling);
    }

    // Twin diagonal carbon-weave accelerator rails
    const railLeft = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.022, 0.05, 0.58)), railCarbonMat);
    railLeft.position.set(-0.036, 0.018, -0.29);
    railgun.add(railLeft);

    const railRight = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.022, 0.05, 0.58)), railCarbonMat);
    railRight.position.set(0.036, 0.018, -0.29);
    railgun.add(railRight);

    // Wound metallic electromagnetic copper accelerator coil blocks
    for (const bz of [-0.14, -0.29, -0.44]) {
      const coilBlock = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.098, 0.064, 0.056)), railCopperMat);
      coilBlock.position.set(0, 0.018, bz);
      railgun.add(coilBlock);
    }

    // Glowing cyan plasma condenser core visible between the twin rails
    const plasmaCore = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.022, 0.022, 0.52)), accentCyan);
    plasmaCore.position.set(0, 0.018, -0.27);
    railgun.add(plasmaCore);

    // Carbon picatinny top rail
    const topRail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.044, 0.02, 0.28)), railCarbonMat);
    topRail.position.set(0, 0.062, -0.02);
    railgun.add(topRail);

    // Open-frame holographic reflex sight housing + tinted glass + cyan dot
    const opticLeft = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.008, 0.042, 0.048)), railCarbonMat);
    opticLeft.position.set(-0.024, 0.09, -0.04);
    railgun.add(opticLeft);

    const opticRight = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.008, 0.042, 0.048)), railCarbonMat);
    opticRight.position.set(0.024, 0.09, -0.04);
    railgun.add(opticRight);

    const opticTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.056, 0.008, 0.048)), railCeramicMat);
    opticTop.position.set(0, 0.112, -0.04);
    railgun.add(opticTop);

    const lens = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.04, 0.034, 0.004)), opticGlass);
    lens.position.set(0, 0.09, -0.044);
    railgun.add(lens);

    const opticDot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.008, 0.008, 0.006)), accentCyan);
    opticDot.position.set(0, 0.09, -0.048);
    railgun.add(opticDot);

    // Stippled dark polymer rifle grip
    const grip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.048, 0.145, 0.078)), smgPolymerMat);
    grip.position.set(0, -0.1, 0.105);
    grip.rotation.x = 0.24;
    railgun.add(grip);
  }

  // --- 3. M-14 PULSE SMG ---
  const smg = new THREE.Group();
  {
    // Stamped olive-drab steel receiver body
    const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.074, 0.094, 0.34)), smgOliveMat);
    body.position.set(0, 0.012, -0.02);
    smg.add(body);

    // Upper dust cover with chamfered step
    const dustCover = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.064, 0.022, 0.26)), smgOliveMat);
    dustCover.position.set(0, 0.066, 0.01);
    smg.add(dustCover);

    // Perforated heat-tempered barrel shroud with orange hazard band
    const shroud = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.082, 0.056, 0.21)), smgShroudMat);
    shroud.position.set(0, 0.024, -0.14);
    smg.add(shroud);

    // Concentric heat-blued barrel & compensator muzzle brake
    const barrel = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.016, 0.017, 0.19, 12)), smgShroudMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.02, -0.27);
    smg.add(barrel);

    const compensator = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.024, 0.022, 0.055, 8)), revolverBluedMat);
    compensator.rotation.x = Math.PI / 2;
    compensator.position.set(0, 0.02, -0.355);
    smg.add(compensator);

    // Glowing orange side-mounted pulse capacitor cell
    const energyCell = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.086, 0.022, 0.145)), accentOrange);
    energyCell.position.set(0, -0.012, -0.05);
    smg.add(energyCell);

    // Side charging handle knob
    const chargingHandle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.032, 0.014, 0.016)), revolverBluedMat);
    chargingHandle.position.set(-0.048, 0.042, -0.06);
    smg.add(chargingHandle);

    // Slanted ribbed polymer stick magazine
    const mag = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.04, 0.15, 0.054)), smgPolymerMat);
    mag.position.set(0, -0.105, -0.085);
    mag.rotation.x = -0.16;
    smg.add(mag);

    // Stippled polymer pistol grip
    const grip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.046, 0.135, 0.068)), smgPolymerMat);
    grip.position.set(0, -0.095, 0.09);
    grip.rotation.x = 0.22;
    smg.add(grip);

    // Hooded olive tactical reflex sight + glowing orange sight post
    const sightHood = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.044, 0.034, 0.046)), smgOliveMat);
    sightHood.position.set(0, 0.088, -0.035);
    smg.add(sightHood);

    const sightDot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.014, 0.014, 0.008)), accentOrange);
    sightDot.position.set(0, 0.088, -0.06);
    smg.add(sightDot);
  }

  return {
    models: { revolver, railgun, smg },
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
