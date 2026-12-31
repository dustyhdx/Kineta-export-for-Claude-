import * as THREE from 'three';

export interface StrafatTextureSet {
  concreteMap: THREE.CanvasTexture;
  concreteNormal: THREE.DataTexture;
  concreteRoughness: THREE.CanvasTexture;
  concreteAo: THREE.CanvasTexture;
  floorMap: THREE.CanvasTexture;
  floorNormal: THREE.DataTexture;
  floorRoughness: THREE.CanvasTexture;
  corrodedMetalMap: THREE.CanvasTexture;
  corrodedMetalNormal: THREE.DataTexture;
  corrodedMetalRoughness: THREE.CanvasTexture;
  chippedArmorMap: THREE.CanvasTexture;
  chippedArmorNormal: THREE.DataTexture;
  chippedArmorRoughness: THREE.CanvasTexture;
  gripMap: THREE.CanvasTexture;
  gripNormal: THREE.DataTexture;
  hazardMap: THREE.CanvasTexture;
  textures: THREE.Texture[];
}

/** Fast deterministic seeded PRNG (Mulberry32) so weathered procedural textures look art-directed & repeatable */
function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Compute a tangent-space Normal Map DataTexture from a grayscale heightfield canvas using Sobel gradients */
export function buildNormalMapFromHeight(
  heightCanvas: HTMLCanvasElement,
  strength: number,
  maxAnisotropy: number
): THREE.DataTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const ctx = heightCanvas.getContext('2d')!;
  const src = ctx.getImageData(0, 0, w, h).data;
  const out = new Uint8Array(w * h * 4);

  const sample = (x: number, y: number) => {
    const sx = ((x % w) + w) % w;
    const sy = ((y % h) + h) % h;
    return src[(sy * w + sx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * w + x) * 4;
      out[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(out, w, h, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Paint branching jagged fracture cracks onto albedo, height, and AO canvases */
function drawCracks(
  rng: () => number,
  albedoCtx: CanvasRenderingContext2D,
  heightCtx: CanvasRenderingContext2D,
  aoCtx: CanvasRenderingContext2D | null,
  size: number,
  count: number,
  heightScale: number
): void {
  for (let c = 0; c < count; c++) {
    let x = rng() * size;
    let y = rng() * size;
    let angle = rng() * Math.PI * 2;
    const steps = 10 + Math.floor(rng() * 18);
    const width = 1.1 + rng() * 1.8;

    albedoCtx.strokeStyle = `rgba(26, 28, 22, ${0.55 + rng() * 0.3})`;
    albedoCtx.lineWidth = width;
    albedoCtx.beginPath();
    albedoCtx.moveTo(x, y);

    heightCtx.strokeStyle = '#181818';
    heightCtx.lineWidth = width * heightScale * 1.15;
    heightCtx.beginPath();
    heightCtx.moveTo(x * heightScale, y * heightScale);

    if (aoCtx) {
      aoCtx.strokeStyle = 'rgba(42, 42, 42, 0.72)';
      aoCtx.lineWidth = width * heightScale * 2.4;
      aoCtx.beginPath();
      aoCtx.moveTo(x * heightScale, y * heightScale);
    }

    for (let s = 0; s < steps; s++) {
      angle += (rng() - 0.5) * 1.05;
      const segLen = 8 + rng() * 18;
      x += Math.cos(angle) * segLen;
      y += Math.sin(angle) * segLen;
      albedoCtx.lineTo(x, y);
      heightCtx.lineTo(x * heightScale, y * heightScale);
      if (aoCtx) aoCtx.lineTo(x * heightScale, y * heightScale);

      // Occasional hairline fork
      if (rng() < 0.28) {
        const fx = x + Math.cos(angle + (rng() > 0.5 ? 0.9 : -0.9)) * (10 + rng() * 18);
        const fy = y + Math.sin(angle + (rng() > 0.5 ? 0.9 : -0.9)) * (10 + rng() * 18);
        albedoCtx.moveTo(x, y);
        albedoCtx.lineTo(fx, fy);
        albedoCtx.moveTo(x, y);
        heightCtx.moveTo(x * heightScale, y * heightScale);
        heightCtx.lineTo(fx * heightScale, fy * heightScale);
        heightCtx.moveTo(x * heightScale, y * heightScale);
      }
    }
    albedoCtx.stroke();
    heightCtx.stroke();
    if (aoCtx) aoCtx.stroke();
  }
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isSrgb: boolean,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  if (isSrgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates the complete STRAFTAT-style weathered industrial PBR texture suite:
 * 1. Board-formed mossy, rust-streaked, cracked brutalist concrete (walls, beams, monoliths)
 * 2. Fractured weathered limestone slabs with damp moss & mirror-wet puddles (floor)
 * 3. Corroded, pitted, rust-stained oxidized gunmetal iron (weapons, speed poles, braziers, target frames)
 * 4. Chipped bone-enamel industrial armor plating (weapon shrouds, duel bot chassis)
 * 5. Ribbed worn vulcanized grip rubber (weapon grips, mags, limbs)
 * 6. Scuffed, concrete-dusted hazard chevrons (launch pads, caution trims)
 */
export function createStrafatTextureSet(maxAnisotropy: number): StrafatTextureSet {
  const rng = makeRng(0x57fa7a7);
  const textures: THREE.Texture[] = [];

  // =========================================================================
  // 1. STRAFTAT BOARD-FORMED WEATHERED BRUTALIST CONCRETE (512x512)
  // =========================================================================
  const [cCanvas, cCtx] = makeCanvas(512, 512);
  const [chCanvas, chCtx] = makeCanvas(256, 256);
  const [crCanvas, crCtx] = makeCanvas(256, 256);
  const [caoCanvas, caoCtx] = makeCanvas(256, 256);

  // Warm weathered olive-limestone concrete base
  cCtx.fillStyle = '#929486';
  cCtx.fillRect(0, 0, 512, 512);
  chCtx.fillStyle = '#888888';
  chCtx.fillRect(0, 0, 256, 256);
  crCtx.fillStyle = '#dadada'; // ~0.85 dry matte concrete
  crCtx.fillRect(0, 0, 256, 256);
  caoCtx.fillStyle = '#f2f2f2';
  caoCtx.fillRect(0, 0, 256, 256);

  // Vertical board-formed timber plank impressions (16 vertical planks across)
  const plankCount = 16;
  const plankW = 512 / plankCount;
  for (let p = 0; p < plankCount; p++) {
    const px = p * plankW;
    const toneShift = Math.floor((rng() - 0.5) * 26);
    const r = 142 + toneShift;
    const g = 144 + toneShift;
    const b = 128 + toneShift;
    cCtx.fillStyle = `rgb(${r},${g},${b})`;
    cCtx.fillRect(px, 0, plankW, 512);

    const hTone = 132 + Math.floor(toneShift * 0.9);
    chCtx.fillStyle = `rgb(${hTone},${hTone},${hTone})`;
    chCtx.fillRect(px * 0.5, 0, plankW * 0.5, 256);

    // Subtle vertical wood-grain striations pressed into poured concrete
    for (let s = 0; s < 14; s++) {
      const sx = px + rng() * plankW;
      const dark = rng() > 0.45;
      cCtx.fillStyle = dark ? 'rgba(48, 50, 42, 0.16)' : 'rgba(195, 196, 180, 0.12)';
      cCtx.fillRect(sx, 0, 1 + rng() * 2, 512);
      chCtx.fillStyle = dark ? 'rgba(80,80,80,0.22)' : 'rgba(175,175,175,0.18)';
      chCtx.fillRect(sx * 0.5, 0, 1, 256);
    }

    // Dark vertical formwork seam between planks
    cCtx.fillStyle = 'rgba(32, 34, 28, 0.52)';
    cCtx.fillRect(px, 0, 2, 512);
    chCtx.fillStyle = '#303030';
    chCtx.fillRect(px * 0.5, 0, 1.2, 256);
    caoCtx.fillStyle = 'rgba(95, 95, 95, 0.65)';
    caoCtx.fillRect(px * 0.5 - 1, 0, 3, 256);
  }

  // Broad organic mineral mottling, damp moss patches & dusty calcium efflorescence
  for (let i = 0; i < 65; i++) {
    const mx = rng() * 512;
    const my = rng() * 512;
    const mr = 24 + rng() * 72;
    const type = rng();
    const grad = cCtx.createRadialGradient(mx, my, mr * 0.1, mx, my, mr);
    if (type < 0.42) {
      // Olive moss / lichen damp stain
      grad.addColorStop(0, 'rgba(54, 62, 41, 0.34)');
      grad.addColorStop(0.65, 'rgba(68, 74, 52, 0.16)');
      grad.addColorStop(1, 'rgba(68, 74, 52, 0)');
      // Damp moss has slightly lower roughness
      const rGrad = crCtx.createRadialGradient(mx * 0.5, my * 0.5, 2, mx * 0.5, my * 0.5, mr * 0.5);
      rGrad.addColorStop(0, 'rgba(140, 140, 140, 0.55)');
      rGrad.addColorStop(1, 'rgba(218, 218, 218, 0)');
      crCtx.fillStyle = rGrad;
      crCtx.beginPath();
      crCtx.arc(mx * 0.5, my * 0.5, mr * 0.5, 0, Math.PI * 2);
      crCtx.fill();
    } else if (type < 0.72) {
      // Dark weathered soot / water stain
      grad.addColorStop(0, 'rgba(38, 40, 34, 0.32)');
      grad.addColorStop(1, 'rgba(38, 40, 34, 0)');
    } else {
      // Pale dry chalky lime concrete highlight
      grad.addColorStop(0, 'rgba(205, 203, 186, 0.28)');
      grad.addColorStop(1, 'rgba(205, 203, 186, 0)');
    }
    cCtx.fillStyle = grad;
    cCtx.beginPath();
    cCtx.arc(mx, my, mr, 0, Math.PI * 2);
    cCtx.fill();
  }

  // Horizontal concrete pour-lifts & deep recessed joints
  const liftYs = [0, 170, 342];
  for (const ly of liftYs) {
    cCtx.fillStyle = 'rgba(24, 26, 22, 0.72)';
    cCtx.fillRect(0, ly, 512, 4);
    cCtx.fillStyle = 'rgba(196, 194, 178, 0.25)';
    cCtx.fillRect(0, ly + 4, 512, 2);

    chCtx.fillStyle = '#1d1d1d';
    chCtx.fillRect(0, ly * 0.5, 256, 2.5);
    caoCtx.fillStyle = 'rgba(42, 42, 42, 0.85)';
    caoCtx.fillRect(0, Math.max(0, ly * 0.5 - 3), 256, 8);

    // Rainwater + rust streaks weeping down from every horizontal seam (signature STRAFTAT grit!)
    for (let d = 0; d < 26; d++) {
      const dx = rng() * 512;
      const dw = 2 + rng() * 8;
      const dh = 28 + rng() * 115;
      const isRust = rng() < 0.38;
      const streakGrad = cCtx.createLinearGradient(0, ly + 2, 0, ly + dh);
      if (isRust) {
        streakGrad.addColorStop(0, 'rgba(116, 68, 34, 0.58)');
        streakGrad.addColorStop(0.5, 'rgba(98, 62, 34, 0.26)');
        streakGrad.addColorStop(1, 'rgba(98, 62, 34, 0)');
      } else {
        streakGrad.addColorStop(0, 'rgba(34, 40, 28, 0.52)');
        streakGrad.addColorStop(0.55, 'rgba(46, 52, 36, 0.22)');
        streakGrad.addColorStop(1, 'rgba(46, 52, 36, 0)');
      }
      cCtx.fillStyle = streakGrad;
      cCtx.fillRect(dx, ly + 2, dw, dh);
    }
  }

  // Form-tie bolt holes with weeping rust & cavity darkening
  for (let row = 0; row < 3; row++) {
    const ty = liftYs[row] + 85;
    for (let col = 0; col < 4; col++) {
      const tx = 64 + col * 128;
      // Rust weep under tie hole
      const weep = cCtx.createLinearGradient(0, ty, 0, ty + 46);
      weep.addColorStop(0, 'rgba(92, 52, 26, 0.62)');
      weep.addColorStop(1, 'rgba(92, 52, 26, 0)');
      cCtx.fillStyle = weep;
      cCtx.fillRect(tx - 3, ty, 6, 46);

      cCtx.fillStyle = 'rgba(20, 22, 18, 0.85)';
      cCtx.beginPath();
      cCtx.arc(tx, ty, 4.5, 0, Math.PI * 2);
      cCtx.fill();

      chCtx.fillStyle = '#121212';
      chCtx.beginPath();
      chCtx.arc(tx * 0.5, ty * 0.5, 3, 0, Math.PI * 2);
      chCtx.fill();

      caoCtx.fillStyle = '#303030';
      caoCtx.beginPath();
      caoCtx.arc(tx * 0.5, ty * 0.5, 5, 0, Math.PI * 2);
      caoCtx.fill();
    }
  }

  // Aggregate pitting, concrete air-bubbles & spalled chips
  for (let i = 0; i < 9000; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const sz = rng() < 0.85 ? 2 : 3.5;
    const dark = rng() < 0.52;
    cCtx.fillStyle = dark
      ? `rgba(34, 36, 29, ${0.14 + rng() * 0.24})`
      : `rgba(210, 208, 192, ${0.12 + rng() * 0.18})`;
    cCtx.fillRect(x, y, sz, sz);

    if (i < 4200) {
      const hv = dark ? 68 + Math.floor(rng() * 44) : 148 + Math.floor(rng() * 46);
      chCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
      chCtx.fillRect(x * 0.5, y * 0.5, 2, 2);
    }
  }

  // Jagged branching concrete fracture cracks
  drawCracks(rng, cCtx, chCtx, caoCtx, 512, 9, 0.5);

  const concreteMap = finalizeTexture(cCanvas, true, maxAnisotropy);
  const concreteNormal = buildNormalMapFromHeight(chCanvas, 2.7, maxAnisotropy);
  const concreteRoughness = finalizeTexture(crCanvas, false, maxAnisotropy);
  const concreteAo = finalizeTexture(caoCanvas, false, maxAnisotropy);

  // =========================================================================
  // 2. FRACTURED STRAFTAT LIMESTONE FLOOR SLABS + WET PUDDLES (512x512)
  // =========================================================================
  const [fCanvas, fCtx] = makeCanvas(512, 512);
  const [fhCanvas, fhCtx] = makeCanvas(256, 256);
  const [frCanvas, frCtx] = makeCanvas(512, 512);

  fCtx.fillStyle = '#8b8e80';
  fCtx.fillRect(0, 0, 512, 512);
  fhCtx.fillStyle = '#8a8a8a';
  fhCtx.fillRect(0, 0, 256, 256);
  frCtx.fillStyle = '#dcdcdc';
  frCtx.fillRect(0, 0, 512, 512);

  // 4x4 concrete flagstones with individual tonal variation & weathered grime edges
  const tileSize = 128;
  for (let ty = 0; ty < 4; ty++) {
    for (let tx = 0; tx < 4; tx++) {
      const shift = Math.floor((rng() - 0.5) * 28);
      fCtx.fillStyle = `rgb(${136 + shift},${139 + shift},${124 + shift})`;
      fCtx.fillRect(tx * tileSize, ty * tileSize, tileSize, tileSize);

      const ht = 132 + Math.floor(shift * 0.6);
      fhCtx.fillStyle = `rgb(${ht},${ht},${ht})`;
      fhCtx.fillRect(tx * 64, ty * 64, 64, 64);

      // Grimy damp border inside each slab
      const edge = fCtx.createRadialGradient(
        tx * tileSize + 64,
        ty * tileSize + 64,
        18,
        tx * tileSize + 64,
        ty * tileSize + 64,
        92
      );
      edge.addColorStop(0, 'rgba(182, 182, 166, 0.12)');
      edge.addColorStop(0.7, 'rgba(65, 70, 54, 0.08)');
      edge.addColorStop(1, 'rgba(34, 38, 28, 0.42)');
      fCtx.fillStyle = edge;
      fCtx.fillRect(tx * tileSize, ty * tileSize, tileSize, tileSize);
    }
  }

  // Mossy grit & coarse stone grain
  for (let i = 0; i < 6500; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const dark = rng() < 0.55;
    fCtx.fillStyle = dark ? 'rgba(36, 40, 30, 0.22)' : 'rgba(202, 200, 184, 0.16)';
    fCtx.fillRect(x, y, 2.5, 2.5);

    const rv = 192 + Math.floor(rng() * 44);
    frCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    frCtx.fillRect(x, y, 3, 3);

    if (i < 3200) {
      const hv = dark ? 76 + Math.floor(rng() * 38) : 148 + Math.floor(rng() * 44);
      fhCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
      fhCtx.fillRect(x * 0.5, y * 0.5, 2, 2);
    }
  }

  // Deep slab expansion joints + spiderweb cracks across tiles
  fCtx.strokeStyle = 'rgba(22, 25, 19, 0.72)';
  fCtx.lineWidth = 4;
  fhCtx.strokeStyle = '#202020';
  fhCtx.lineWidth = 2.5;
  for (let p = 0; p <= 512; p += tileSize) {
    fCtx.beginPath();
    fCtx.moveTo(p, 0);
    fCtx.lineTo(p, 512);
    fCtx.moveTo(0, p);
    fCtx.lineTo(512, p);
    fCtx.stroke();

    fhCtx.beginPath();
    fhCtx.moveTo(p * 0.5, 0);
    fhCtx.lineTo(p * 0.5, 256);
    fhCtx.moveTo(0, p * 0.5);
    fhCtx.lineTo(256, p * 0.5);
    fhCtx.stroke();
  }
  drawCracks(rng, fCtx, fhCtx, null, 512, 16, 0.5);

  // Subtle weathered tactical metric orange corner stencil (worn/scuffed)
  fCtx.fillStyle = 'rgba(226, 86, 36, 0.34)';
  fCtx.fillRect(249, 249, 14, 14);

  // Organic damp & mirror-wet puddle pockets in floor albedo + roughness
  const puddleBlobs = [
    [138, 160, 96],
    [195, 196, 66],
    [372, 344, 110],
    [324, 386, 70],
    [392, 126, 76],
  ];
  for (const [px, py, pr] of puddleBlobs) {
    const dampGrad = fCtx.createRadialGradient(px, py, pr * 0.2, px, py, pr * 1.25);
    dampGrad.addColorStop(0, 'rgba(30, 36, 32, 0.44)');
    dampGrad.addColorStop(0.7, 'rgba(36, 42, 38, 0.24)');
    dampGrad.addColorStop(1, 'rgba(36, 42, 38, 0)');
    fCtx.fillStyle = dampGrad;
    fCtx.beginPath();
    fCtx.arc(px, py, pr * 1.25, 0, Math.PI * 2);
    fCtx.fill();

    const roughGrad = frCtx.createRadialGradient(px, py, pr * 0.15, px, py, pr);
    roughGrad.addColorStop(0, 'rgba(16, 16, 16, 0.96)');
    roughGrad.addColorStop(0.68, 'rgba(34, 34, 34, 0.92)');
    roughGrad.addColorStop(1, 'rgba(220, 220, 220, 0)');
    frCtx.fillStyle = roughGrad;
    frCtx.beginPath();
    frCtx.arc(px, py, pr, 0, Math.PI * 2);
    frCtx.fill();
  }

  const floorMap = finalizeTexture(fCanvas, true, maxAnisotropy);
  floorMap.repeat.set(17, 17);
  const floorNormal = buildNormalMapFromHeight(fhCanvas, 2.8, maxAnisotropy);
  floorNormal.repeat.set(17, 17);
  const floorRoughness = finalizeTexture(frCanvas, false, maxAnisotropy);
  floorRoughness.repeat.set(8.5, 8.5);

  // =========================================================================
  // 3. CORRODED PITTED OXIDIZED IRON / GUNMETAL (512x512) — STRAFTAT WEAPONS & PROPS
  // =========================================================================
  const [mCanvas, mCtx] = makeCanvas(512, 512);
  const [mhCanvas, mhCtx] = makeCanvas(256, 256);
  const [mrCanvas, mrCtx] = makeCanvas(256, 256);

  // Deep oxidized iron-plum/slate base (matching the weapons in the reference!)
  mCtx.fillStyle = '#473c3d';
  mCtx.fillRect(0, 0, 512, 512);
  mhCtx.fillStyle = '#929292';
  mhCtx.fillRect(0, 0, 256, 256);
  mrCtx.fillStyle = '#969696'; // ~0.58 base metal roughness
  mrCtx.fillRect(0, 0, 256, 256);

  // Forged blotches of oxidation, burnt rust blooms, and dark oil patina
  for (let i = 0; i < 85; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const r = 16 + rng() * 56;
    const kind = rng();
    const grad = mCtx.createRadialGradient(x, y, 2, x, y, r);
    if (kind < 0.42) {
      // Warm rust bloom
      grad.addColorStop(0, 'rgba(116, 62, 42, 0.56)');
      grad.addColorStop(0.6, 'rgba(84, 48, 36, 0.28)');
      grad.addColorStop(1, 'rgba(84, 48, 36, 0)');
      // Rust is matte/rough (~0.92)
      mrCtx.fillStyle = 'rgba(235, 235, 235, 0.55)';
      mrCtx.beginPath();
      mrCtx.arc(x * 0.5, y * 0.5, r * 0.45, 0, Math.PI * 2);
      mrCtx.fill();
    } else if (kind < 0.75) {
      // Deep charcoal-violet oxidized steel
      grad.addColorStop(0, 'rgba(32, 27, 30, 0.58)');
      grad.addColorStop(1, 'rgba(32, 27, 30, 0)');
    } else {
      // Exposed worn bare steel sheen
      grad.addColorStop(0, 'rgba(148, 146, 142, 0.36)');
      grad.addColorStop(1, 'rgba(148, 146, 142, 0)');
      mrCtx.fillStyle = 'rgba(65, 65, 65, 0.6)';
      mrCtx.beginPath();
      mrCtx.arc(x * 0.5, y * 0.5, r * 0.38, 0, Math.PI * 2);
      mrCtx.fill();
    }
    mCtx.fillStyle = grad;
    mCtx.beginPath();
    mCtx.arc(x, y, r, 0, Math.PI * 2);
    mCtx.fill();
  }

  // Heavy corrosion pitting & hammered craters (strong bump in normal map!)
  for (let i = 0; i < 420; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const rad = 1.5 + rng() * 6.5;
    mCtx.fillStyle = `rgba(22, 17, 18, ${0.35 + rng() * 0.4})`;
    mCtx.beginPath();
    mCtx.arc(x, y, rad, 0, Math.PI * 2);
    mCtx.fill();

    mhCtx.fillStyle = `rgb(${24 + Math.floor(rng() * 38)},${24 + Math.floor(rng() * 38)},${24 + Math.floor(rng() * 38)})`;
    mhCtx.beginPath();
    mhCtx.arc(x * 0.5, y * 0.5, rad * 0.55, 0, Math.PI * 2);
    mhCtx.fill();
  }

  // Fine directional metallic scrapes & edge scratches (bright specular streaks!)
  for (let i = 0; i < 180; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const len = 12 + rng() * 48;
    const ang = (rng() - 0.5) * 0.55;
    mCtx.strokeStyle = `rgba(176, 172, 168, ${0.18 + rng() * 0.28})`;
    mCtx.lineWidth = 0.8 + rng() * 1.1;
    mCtx.beginPath();
    mCtx.moveTo(x, y);
    mCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    mCtx.stroke();

    mrCtx.strokeStyle = 'rgba(52, 52, 52, 0.7)';
    mrCtx.lineWidth = 1;
    mrCtx.beginPath();
    mrCtx.moveTo(x * 0.5, y * 0.5);
    mrCtx.lineTo((x + Math.cos(ang) * len) * 0.5, (y + Math.sin(ang) * len) * 0.5);
    mrCtx.stroke();
  }

  // Welded seam & industrial rivet lines
  mCtx.strokeStyle = 'rgba(20, 16, 16, 0.65)';
  mCtx.lineWidth = 3;
  mCtx.strokeRect(2, 2, 508, 508);
  mhCtx.strokeStyle = '#252525';
  mhCtx.lineWidth = 2;
  mhCtx.strokeRect(1, 1, 254, 254);

  const corrodedMetalMap = finalizeTexture(mCanvas, true, maxAnisotropy);
  const corrodedMetalNormal = buildNormalMapFromHeight(mhCanvas, 3.1, maxAnisotropy);
  const corrodedMetalRoughness = finalizeTexture(mrCanvas, false, maxAnisotropy);

  // =========================================================================
  // 4. CHIPPED BONE-ENAMEL INDUSTRIAL ARMOR (512x512) — SHROUDS & BOT PLATES
  // =========================================================================
  const [aCanvas, aCtx] = makeCanvas(512, 512);
  const [ahCanvas, ahCtx] = makeCanvas(256, 256);
  const [arCanvas, arCtx] = makeCanvas(256, 256);

  aCtx.fillStyle = '#aba696';
  aCtx.fillRect(0, 0, 512, 512);
  ahCtx.fillStyle = '#a4a4a4';
  ahCtx.fillRect(0, 0, 256, 256);
  arCtx.fillStyle = '#b4b4b4';
  arCtx.fillRect(0, 0, 256, 256);

  // Panel seams with dark grime bleeding from rivets
  aCtx.strokeStyle = 'rgba(34, 32, 28, 0.65)';
  aCtx.lineWidth = 4;
  aCtx.strokeRect(4, 4, 504, 504);
  aCtx.beginPath();
  aCtx.moveTo(0, 256);
  aCtx.lineTo(512, 256);
  aCtx.moveTo(256, 0);
  aCtx.lineTo(256, 512);
  aCtx.stroke();

  ahCtx.strokeStyle = '#2a2a2a';
  ahCtx.lineWidth = 2.5;
  ahCtx.strokeRect(2, 2, 252, 252);
  ahCtx.beginPath();
  ahCtx.moveTo(0, 128);
  ahCtx.lineTo(256, 128);
  ahCtx.moveTo(128, 0);
  ahCtx.lineTo(128, 256);
  ahCtx.stroke();

  // Chipped paint patches revealing dark corroded steel underneath
  for (let i = 0; i < 140; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const w = 4 + rng() * 24;
    const h = 3 + rng() * 14;
    aCtx.fillStyle = rng() < 0.65 ? 'rgba(54, 46, 44, 0.72)' : 'rgba(112, 62, 36, 0.52)';
    aCtx.fillRect(x, y, w, h);
    ahCtx.fillStyle = '#4c4c4c';
    ahCtx.fillRect(x * 0.5, y * 0.5, w * 0.5, h * 0.5);
    arCtx.fillStyle = '#5a5a5a';
    arCtx.fillRect(x * 0.5, y * 0.5, w * 0.5, h * 0.5);
  }

  // Dirty oil streaks & dust grain
  for (let i = 0; i < 3600; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    aCtx.fillStyle = rng() < 0.5 ? 'rgba(42, 40, 34, 0.18)' : 'rgba(222, 218, 204, 0.14)';
    aCtx.fillRect(x, y, 2, 2);
  }

  const chippedArmorMap = finalizeTexture(aCanvas, true, maxAnisotropy);
  const chippedArmorNormal = buildNormalMapFromHeight(ahCanvas, 2.4, maxAnisotropy);
  const chippedArmorRoughness = finalizeTexture(arCanvas, false, maxAnisotropy);

  // =========================================================================
  // 5. RIBBED WORN GRIP RUBBER / INDUSTRIAL WRAP (256x256)
  // =========================================================================
  const [gCanvas, gCtx] = makeCanvas(256, 256);
  const [ghCanvas, ghCtx] = makeCanvas(256, 256);

  gCtx.fillStyle = '#242120';
  gCtx.fillRect(0, 0, 256, 256);
  ghCtx.fillStyle = '#454545';
  ghCtx.fillRect(0, 0, 256, 256);

  // Cross-hatched knurled/ribbed industrial grip wrap
  for (let i = -256; i < 512; i += 14) {
    gCtx.strokeStyle = 'rgba(72, 66, 62, 0.55)';
    gCtx.lineWidth = 4;
    gCtx.beginPath();
    gCtx.moveTo(i, 0);
    gCtx.lineTo(i + 256, 256);
    gCtx.stroke();

    ghCtx.strokeStyle = '#c8c8c8';
    ghCtx.lineWidth = 4;
    ghCtx.beginPath();
    ghCtx.moveTo(i, 0);
    ghCtx.lineTo(i + 256, 256);
    ghCtx.stroke();
  }
  for (let i = 0; i < 2000; i++) {
    const x = rng() * 256;
    const y = rng() * 256;
    gCtx.fillStyle = rng() < 0.5 ? 'rgba(18, 16, 15, 0.3)' : 'rgba(105, 96, 86, 0.16)';
    gCtx.fillRect(x, y, 2, 2);
  }

  const gripMap = finalizeTexture(gCanvas, true, maxAnisotropy);
  gripMap.repeat.set(2, 2);
  const gripNormal = buildNormalMapFromHeight(ghCanvas, 2.5, maxAnisotropy);
  gripNormal.repeat.set(2, 2);

  // =========================================================================
  // 6. CHIPPED INDUSTRIAL HAZARD CHEVRONS (256x128)
  // =========================================================================
  const [hzCanvas, hzCtx] = makeCanvas(256, 128);
  hzCtx.fillStyle = '#201e1c';
  hzCtx.fillRect(0, 0, 256, 128);
  hzCtx.fillStyle = '#d95322';
  for (let x = -128; x < 384; x += 52) {
    hzCtx.beginPath();
    hzCtx.moveTo(x, 128);
    hzCtx.lineTo(x + 24, 128);
    hzCtx.lineTo(x + 84, 0);
    hzCtx.lineTo(x + 60, 0);
    hzCtx.closePath();
    hzCtx.fill();
  }
  // Scuff & concrete-dust chipping across hazard paint
  for (let i = 0; i < 900; i++) {
    const x = rng() * 256;
    const y = rng() * 128;
    hzCtx.fillStyle = rng() < 0.5 ? 'rgba(32, 30, 28, 0.55)' : 'rgba(148, 146, 132, 0.32)';
    hzCtx.fillRect(x, y, 2 + rng() * 4, 2 + rng() * 3);
  }
  const hazardMap = finalizeTexture(hzCanvas, true, maxAnisotropy);
  hazardMap.repeat.set(4, 1);

  textures.push(
    concreteMap,
    concreteNormal,
    concreteRoughness,
    concreteAo,
    floorMap,
    floorNormal,
    floorRoughness,
    corrodedMetalMap,
    corrodedMetalNormal,
    corrodedMetalRoughness,
    chippedArmorMap,
    chippedArmorNormal,
    chippedArmorRoughness,
    gripMap,
    gripNormal,
    hazardMap
  );

  return {
    concreteMap,
    concreteNormal,
    concreteRoughness,
    concreteAo,
    floorMap,
    floorNormal,
    floorRoughness,
    corrodedMetalMap,
    corrodedMetalNormal,
    corrodedMetalRoughness,
    chippedArmorMap,
    chippedArmorNormal,
    chippedArmorRoughness,
    gripMap,
    gripNormal,
    hazardMap,
    textures,
  };
}
