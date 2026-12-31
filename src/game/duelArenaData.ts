import type { ArenaGeometry } from './physics';
import type { ArenaBox, ArenaRamp, LaunchPad, SpeedPole, Vec3 } from './types';

export interface DuelSpawnPoint {
  id: string;
  sector: 'amber' | 'cyan';
  position: Vec3;
  yaw: number;
  label: string;
}

export const DUEL_ARENA_HALF_SIZE = 62; // 124m x 124m footprint
export const DUEL_ARENA_HEIGHT = 42; // 42m+ verticality (-4.2m underpass to +38m+ trusses)

/**
 * 10 spread-out spawn points across Amber (North/West) and Cyan (South/East) sectors,
 * spanning ground plazas, perimeter highways, and high-ground decks.
 */
export const DUEL_SPAWN_POINTS: DuelSpawnPoint[] = [
  // Amber Sector (North / West)
  { id: 'sp-nw-tower', sector: 'amber', position: { x: -44, y: 11.5, z: -44 }, yaw: -Math.PI * 0.75, label: 'NW Watchtower' },
  { id: 'sp-n-highway', sector: 'amber', position: { x: -16, y: 0.0, z: -53 }, yaw: Math.PI, label: 'North Highway' },
  { id: 'sp-w-highway', sector: 'amber', position: { x: -53, y: 0.0, z: -14 }, yaw: -Math.PI * 0.5, label: 'West Trench' },
  { id: 'sp-nw-plaza', sector: 'amber', position: { x: -34, y: 0.0, z: -26 }, yaw: -Math.PI * 0.72, label: 'Amber Concourse' },
  { id: 'sp-ne-deck', sector: 'amber', position: { x: 44, y: 11.5, z: -44 }, yaw: Math.PI * 0.75, label: 'NE High Deck' },

  // Cyan Sector (South / East)
  { id: 'sp-se-tower', sector: 'cyan', position: { x: 44, y: 11.5, z: 44 }, yaw: Math.PI * 0.25, label: 'SE Watchtower' },
  { id: 'sp-s-highway', sector: 'cyan', position: { x: 16, y: 0.0, z: 53 }, yaw: 0, label: 'South Highway' },
  { id: 'sp-e-highway', sector: 'cyan', position: { x: 53, y: 0.0, z: 14 }, yaw: Math.PI * 0.5, label: 'East Trench' },
  { id: 'sp-se-plaza', sector: 'cyan', position: { x: 34, y: 0.0, z: 26 }, yaw: Math.PI * 0.28, label: 'Cyan Concourse' },
  { id: 'sp-sw-deck', sector: 'cyan', position: { x: -44, y: 11.5, z: 44 }, yaw: -Math.PI * 0.25, label: 'SW High Deck' },
];

/**
 * Deterministically select a pair of opposite-sector spawn points separated by maximum distance
 * (>= 85m apart), alternating sides and swapping sectors every round.
 */
export function pickDistantSpawnPair(roundNumber: number): {
  hostSpawn: DuelSpawnPoint;
  clientSpawn: DuelSpawnPoint;
  distance: number;
} {
  const pairIndices: [number, number][] = [
    [0, 5], // NW Watchtower <-> SE Watchtower (~124m)
    [4, 9], // NE High Deck <-> SW High Deck (~124m)
    [1, 6], // North Highway <-> South Highway (~110m)
    [2, 7], // West Trench <-> East Trench (~109m)
    [3, 8], // Amber Concourse <-> Cyan Concourse (~86m)
  ];
  const idx = ((roundNumber - 1) % pairIndices.length + pairIndices.length) % pairIndices.length;
  const swap = Math.floor((roundNumber - 1) / pairIndices.length) % 2 === 1;
  const [aIdx, bIdx] = pairIndices[idx];
  const hostSpawn = DUEL_SPAWN_POINTS[swap ? bIdx : aIdx];
  const clientSpawn = DUEL_SPAWN_POINTS[swap ? aIdx : bIdx];
  const distance = Math.hypot(
    hostSpawn.position.x - clientSpawn.position.x,
    hostSpawn.position.z - clientSpawn.position.z
  );
  return { hostSpawn, clientSpawn, distance };
}

/**
 * Pure collision geometry generator for the exclusive Online 1v1 Arena: "MEGASTRUCTURE COMPLEX".
 * Completely isolated from solo arenas and parkour courses.
 *
 * Layout summary:
 * - 124m x 124m footprint (x, z in [-62, +62])
 * - Solid sub-floor at y = -4.2 (underpass slide tunnels beneath central atrium)
 * - Main brutalist plaza decks at y = 0.0 leaving 4 wide ramp shafts down into the underpass
 * - Low-clearance 1.35m concrete slide-lintel beams at all 4 tunnel entrances (y = -2.85 underside)
 * - Central Megapillar Atrium: 4 towering 36m pillars, radial boost ramps, y=11.2 & y=21.5 catwalks
 * - Perimeter Wall-Run Highways: 8 long chained wall-runnable concrete slabs (wallRunnable: true)
 * - 4 Corner High-Ground Towers (y=11.5 mid & y=21.5 crown) with 12 Speed Poles & 8 Launch Pads
 * - Perforated peek walls, monolith sightline breakers, and floating mid-level steel bridges
 */
export function buildMegastructureComplexGeometry(): ArenaGeometry {
  const boxes: ArenaBox[] = [];
  const ramps: ArenaRamp[] = [];
  const poles: SpeedPole[] = [];
  const launchPads: LaunchPad[] = [];

  // =========================================================================
  // 1. BASEMENT SUB-FLOOR (y = -4.2) & MAIN PLAZA DECKS (y = 0.0)
  // =========================================================================
  // Continuous solid basement floor prevents any out-of-bounds void fall
  boxes.push({
    id: 'mc-subfloor',
    minX: -62,
    maxX: 62,
    minY: -5.6,
    maxY: -4.2,
    minZ: -62,
    maxZ: 62,
  });

  // Central atrium bridge cap at y = 0.0 (creates 2.9m tall underpass chamber beneath it!)
  boxes.push({
    id: 'mc-atrium-deck',
    minX: -14,
    maxX: 14,
    minY: -1.3,
    maxY: 0.0,
    minZ: -14,
    maxZ: 14,
  });

  // 4 huge main-plaza corner quadrants (y = 0.0) leaving 14m-wide ramp shafts at x/z in [-7, +7], dist 14..28
  boxes.push(
    // NW Quadrant
    { id: 'mc-deck-nw-a', minX: -62, maxX: -7, minY: -4.2, maxY: 0.0, minZ: -62, maxZ: -7 },
    // NE Quadrant
    { id: 'mc-deck-ne-a', minX: 7, maxX: 62, minY: -4.2, maxY: 0.0, minZ: -62, maxZ: -7 },
    // SW Quadrant
    { id: 'mc-deck-sw-a', minX: -62, maxX: -7, minY: -4.2, maxY: 0.0, minZ: 7, maxZ: 62 },
    // SE Quadrant
    { id: 'mc-deck-se-a', minX: 7, maxX: 62, minY: -4.2, maxY: 0.0, minZ: 7, maxZ: 62 },
    // Outer N/S/E/W perimeter apron slabs beyond the 4 underpass ramps (28..62)
    { id: 'mc-deck-n-outer', minX: -7, maxX: 7, minY: -4.2, maxY: 0.0, minZ: -62, maxZ: -28 },
    { id: 'mc-deck-s-outer', minX: -7, maxX: 7, minY: -4.2, maxY: 0.0, minZ: 28, maxZ: 62 },
    { id: 'mc-deck-w-outer', minX: -62, maxX: -28, minY: -4.2, maxY: 0.0, minZ: -7, maxZ: 7 },
    { id: 'mc-deck-e-outer', minX: 28, maxX: 62, minY: -4.2, maxY: 0.0, minZ: -7, maxZ: 7 }
  );

  // =========================================================================
  // 2. UNDERPASS SLIDE TUNNELS (4 downhill ramps + 1.35m slide-lintel ducts)
  // =========================================================================
  ramps.push(
    // North tunnel ramp (descends from z=-28 @ y=0 down to z=-14 @ y=-4.2)
    { id: 'mc-under-ramp-n', minX: -7.0, maxX: 7.0, minZ: -28, maxZ: -14, baseY: -4.2, topY: 0.0, riseDir: '-z' },
    // South tunnel ramp
    { id: 'mc-under-ramp-s', minX: -7.0, maxX: 7.0, minZ: 14, maxZ: 28, baseY: -4.2, topY: 0.0, riseDir: '+z' },
    // West tunnel ramp
    { id: 'mc-under-ramp-w', minX: -28, maxX: -14, minZ: -7.0, maxZ: 7.0, baseY: -4.2, topY: 0.0, riseDir: '-x' },
    // East tunnel ramp
    { id: 'mc-under-ramp-e', minX: 14, maxX: 28, minZ: -7.0, maxZ: 7.0, baseY: -4.2, topY: 0.0, riseDir: '+x' }
  );

  // Low-clearance concrete slide-lintel beams (underside at y = -2.85 -> 1.35m gap forces slide!)
  boxes.push(
    { id: 'mc-lintel-n', minX: -7.2, maxX: 7.2, minY: -2.85, maxY: -1.3, minZ: -14.2, maxZ: -11.4 },
    { id: 'mc-lintel-s', minX: -7.2, maxX: 7.2, minY: -2.85, maxY: -1.3, minZ: 11.4, maxZ: 14.2 },
    { id: 'mc-lintel-w', minX: -14.2, maxX: -11.4, minY: -2.85, maxY: -1.3, minZ: -7.2, maxZ: 7.2 },
    { id: 'mc-lintel-e', minX: 11.4, maxX: 14.2, minY: -2.85, maxY: -1.3, minZ: -7.2, maxZ: 7.2 },
    // Central underpass flank/lean peek pillar (Q/E crouch-lean fights down below)
    { id: 'mc-under-pillar', minX: -2.2, maxX: 2.2, minY: -4.2, maxY: -1.3, minZ: -2.2, maxZ: 2.2 }
  );

  // =========================================================================
  // 3. CENTRAL MEGAPILLAR ATRIUM (36m towers, radial boost ramps, y=11.2 & y=21.5 catwalks)
  // =========================================================================
  const pillarCoords: [string, number, number][] = [
    ['nw', -12.5, -12.5],
    ['ne', 12.5, -12.5],
    ['sw', -12.5, 12.5],
    ['se', 12.5, 12.5],
  ];
  for (const [tag, px, pz] of pillarCoords) {
    boxes.push({
      id: `mc-megapillar-${tag}`,
      minX: px - 2.6,
      maxX: px + 2.6,
      minY: -4.2,
      maxY: 36.0,
      minZ: pz - 2.6,
      maxZ: pz + 2.6,
      wallRunnable: true,
    });
  }

  // Central atrium mid-level intersecting sky-catwalks (y = 11.2)
  boxes.push(
    { id: 'mc-catwalk-ns', minX: -3.2, maxX: 3.2, minY: 10.2, maxY: 11.2, minZ: -38, maxZ: 38 },
    { id: 'mc-catwalk-ew', minX: -38, maxX: 38, minY: 10.2, maxY: 11.2, minZ: -3.2, maxZ: 3.2 },
    // Central atrium hub ring expansion at y = 11.2
    { id: 'mc-catwalk-hub', minX: -8.5, maxX: 8.5, minY: 10.2, maxY: 11.2, minZ: -8.5, maxZ: 8.5 }
  );

  // Upper observation sky-bridges at y = 21.5 connecting the 4 megapillars
  boxes.push(
    { id: 'mc-skybridge-n', minX: -15.5, maxX: 15.5, minY: 20.5, maxY: 21.5, minZ: -15.5, maxZ: -9.5 },
    { id: 'mc-skybridge-s', minX: -15.5, maxX: 15.5, minY: 20.5, maxY: 21.5, minZ: 9.5, maxZ: 15.5 },
    { id: 'mc-skybridge-w', minX: -15.5, maxX: -9.5, minY: 20.5, maxY: 21.5, minZ: -9.5, maxZ: 9.5 },
    { id: 'mc-skybridge-e', minX: 9.5, maxX: 15.5, minY: 20.5, maxY: 21.5, minZ: -9.5, maxZ: 9.5 }
  );

  // 4 Angled Boost / Surf Ramps radiating around the Central Atrium (y=0 -> y=7.6)
  ramps.push(
    { id: 'mc-atrium-ramp-nw', minX: -27, maxX: -18, minZ: -25, maxZ: -12, baseY: 0.0, topY: 7.4, riseDir: '+z' },
    { id: 'mc-atrium-ramp-ne', minX: 18, maxX: 27, minZ: -25, maxZ: -12, baseY: 0.0, topY: 7.4, riseDir: '+z' },
    { id: 'mc-atrium-ramp-sw', minX: -27, maxX: -18, minZ: 12, maxZ: 25, baseY: 0.0, topY: 7.4, riseDir: '-z' },
    { id: 'mc-atrium-ramp-se', minX: 18, maxX: 27, minZ: 12, maxZ: 25, baseY: 0.0, topY: 7.4, riseDir: '-z' }
  );

  // =========================================================================
  // 4. HIGH-GROUND CORNER WATCHTOWERS (4 corners, y=11.5 mid & y=21.5 crown)
  // =========================================================================
  const towerCoords: [string, number, number][] = [
    ['nw', -44, -44],
    ['ne', 44, -44],
    ['sw', -44, 44],
    ['se', 44, 44],
  ];
  for (const [tag, tx, tz] of towerCoords) {
    // Structural core spine (wall-runnable vertical monolith)
    boxes.push({
      id: `mc-tower-core-${tag}`,
      minX: tx - 3.0,
      maxX: tx + 3.0,
      minY: 0.0,
      maxY: 27.5,
      minZ: tz - 3.0,
      maxZ: tz + 3.0,
      wallRunnable: true,
    });
    // Mid-level observation deck (y = 11.5)
    boxes.push({
      id: `mc-tower-mid-${tag}`,
      minX: tx - 9.0,
      maxX: tx + 9.0,
      minY: 10.3,
      maxY: 11.5,
      minZ: tz - 9.0,
      maxZ: tz + 9.0,
    });
    // High-ground crown deck (y = 21.5) offset slightly inward for clean vertical sightlines
    const ox = tx < 0 ? 3.0 : -3.0;
    const oz = tz < 0 ? 3.0 : -3.0;
    boxes.push({
      id: `mc-tower-top-${tag}`,
      minX: tx + ox - 6.5,
      maxX: tx + ox + 6.5,
      minY: 20.5,
      maxY: 21.5,
      minZ: tz + oz - 6.5,
      maxZ: tz + oz + 6.5,
    });
    // Chest-high concrete parapet cover block on mid deck (breaks cross-map sniper lines)
    boxes.push({
      id: `mc-tower-cover-${tag}`,
      minX: tx - (tx < 0 ? -6.5 : 8.5),
      maxX: tx - (tx < 0 ? -8.5 : 6.5),
      minY: 11.5,
      maxY: 13.6,
      minZ: tz - 3.5,
      maxZ: tz + 3.5,
    });
  }

  // Floating mid-level flank bridges linking corner mid-decks to N/S/E/W catwalk spokes (y = 11.2)
  boxes.push(
    { id: 'mc-bridge-n-w', minX: -35, maxX: -14, minY: 10.3, maxY: 11.2, minZ: -44, maxZ: -38.5 },
    { id: 'mc-bridge-n-e', minX: 14, maxX: 35, minY: 10.3, maxY: 11.2, minZ: -44, maxZ: -38.5 },
    { id: 'mc-bridge-s-w', minX: -35, maxX: -14, minY: 10.3, maxY: 11.2, minZ: 38.5, maxZ: 44 },
    { id: 'mc-bridge-s-e', minX: 14, maxX: 35, minY: 10.3, maxY: 11.2, minZ: 38.5, maxZ: 44 }
  );

  // =========================================================================
  // 5. PERIMETER WALL-RUN HIGHWAYS (Long chained concrete slabs for 20+ m/s loops)
  // =========================================================================
  boxes.push(
    // North Highway twin chained wall-run monoliths
    { id: 'mc-wr-n1', minX: -30, maxX: -6, minY: 0.0, maxY: 14.5, minZ: -59.5, maxZ: -57.2, wallRunnable: true },
    { id: 'mc-wr-n2', minX: 6, maxX: 30, minY: 0.0, maxY: 14.5, minZ: -59.5, maxZ: -57.2, wallRunnable: true },
    // South Highway twin chained wall-run monoliths
    { id: 'mc-wr-s1', minX: -30, maxX: -6, minY: 0.0, maxY: 14.5, minZ: 57.2, maxZ: 59.5, wallRunnable: true },
    { id: 'mc-wr-s2', minX: 6, maxX: 30, minY: 0.0, maxY: 14.5, minZ: 57.2, maxZ: 59.5, wallRunnable: true },
    // West Highway twin chained wall-run monoliths
    { id: 'mc-wr-w1', minX: -59.5, maxX: -57.2, minY: 0.0, maxY: 14.5, minZ: -30, maxZ: -6, wallRunnable: true },
    { id: 'mc-wr-w2', minX: -59.5, maxX: -57.2, minY: 0.0, maxY: 14.5, minZ: 6, maxZ: 30, wallRunnable: true },
    // East Highway twin chained wall-run monoliths
    { id: 'mc-wr-e1', minX: 57.2, maxX: 59.5, minY: 0.0, maxY: 14.5, minZ: -30, maxZ: -6, wallRunnable: true },
    { id: 'mc-wr-e2', minX: 57.2, maxX: 59.5, minY: 0.0, maxY: 14.5, minZ: 6, maxZ: 30, wallRunnable: true },
    // Inner corridor wall-run fins flanking the N/S/E/W approaches
    { id: 'mc-fin-nw', minX: -34, maxX: -31.8, minY: 0.0, maxY: 12.0, minZ: -20, maxZ: -4, wallRunnable: true },
    { id: 'mc-fin-ne', minX: 31.8, maxX: 34, minY: 0.0, maxY: 12.0, minZ: -20, maxZ: -4, wallRunnable: true },
    { id: 'mc-fin-sw', minX: -34, maxX: -31.8, minY: 0.0, maxY: 12.0, minZ: 4, maxZ: 20, wallRunnable: true },
    { id: 'mc-fin-se', minX: 31.8, maxX: 34, minY: 0.0, maxY: 12.0, minZ: 4, maxZ: 20, wallRunnable: true }
  );

  // Perimeter kicker ramps to launch straight onto wall-run highways
  ramps.push(
    { id: 'mc-kick-n', minX: -5, maxX: 5, minZ: -56, maxZ: -46, baseY: 0.0, topY: 3.6, riseDir: '-z' },
    { id: 'mc-kick-s', minX: -5, maxX: 5, minZ: 46, maxZ: 56, baseY: 0.0, topY: 3.6, riseDir: '+z' },
    { id: 'mc-kick-w', minX: -56, maxX: -46, minZ: -5, maxZ: 5, baseY: 0.0, topY: 3.6, riseDir: '-x' },
    { id: 'mc-kick-e', minX: 46, maxX: 56, minZ: -5, maxZ: 5, baseY: 0.0, topY: 3.6, riseDir: '+x' }
  );

  // =========================================================================
  // 6. OBSTACLES, SIGHTLINE BREAKERS & PERFORATED PEEK WALLS
  // =========================================================================
  // Perforated Peek Walls (low sill + twin piers + top header = horizontal combat window slit!)
  const addPerforatedWall = (id: string, cx: number, cz: number, alongX: boolean) => {
    if (alongX) {
      boxes.push(
        { id: `${id}-base`, minX: cx - 5.5, maxX: cx + 5.5, minY: 0.0, maxY: 1.25, minZ: cz - 0.75, maxZ: cz + 0.75 },
        { id: `${id}-left`, minX: cx - 5.5, maxX: cx - 3.4, minY: 1.25, maxY: 5.2, minZ: cz - 0.75, maxZ: cz + 0.75 },
        { id: `${id}-right`, minX: cx + 3.4, maxX: cx + 5.5, minY: 1.25, maxY: 5.2, minZ: cz - 0.75, maxZ: cz + 0.75 },
        { id: `${id}-top`, minX: cx - 5.5, maxX: cx + 5.5, minY: 3.4, maxY: 5.2, minZ: cz - 0.75, maxZ: cz + 0.75 }
      );
    } else {
      boxes.push(
        { id: `${id}-base`, minX: cx - 0.75, maxX: cx + 0.75, minY: 0.0, maxY: 1.25, minZ: cz - 5.5, maxZ: cz + 5.5 },
        { id: `${id}-left`, minX: cx - 0.75, maxX: cx + 0.75, minY: 1.25, maxY: 5.2, minZ: cz - 5.5, maxZ: cz - 3.4 },
        { id: `${id}-right`, minX: cx - 0.75, maxX: cx + 0.75, minY: 1.25, maxY: 5.2, minZ: cz + 3.4, maxZ: cz + 5.5 },
        { id: `${id}-top`, minX: cx - 0.75, maxX: cx + 0.75, minY: 3.4, maxY: 5.2, minZ: cz - 5.5, maxZ: cz + 5.5 }
      );
    }
  };
  addPerforatedWall('mc-peek-n', 0, -34, true);
  addPerforatedWall('mc-peek-s', 0, 34, true);
  addPerforatedWall('mc-peek-w', -34, 0, false);
  addPerforatedWall('mc-peek-e', 34, 0, false);

  // Brutalist monolith cover blocks in all 4 plaza quadrants
  boxes.push(
    { id: 'mc-blk-nw1', minX: -27, maxX: -21, minY: 0.0, maxY: 4.8, minZ: -38, maxZ: -33 },
    { id: 'mc-blk-ne1', minX: 21, maxX: 27, minY: 0.0, maxY: 4.8, minZ: -38, maxZ: -33 },
    { id: 'mc-blk-sw1', minX: -27, maxX: -21, minY: 0.0, maxY: 4.8, minZ: 33, maxZ: 38 },
    { id: 'mc-blk-se1', minX: 21, maxX: 27, minY: 0.0, maxY: 4.8, minZ: 33, maxZ: 38 },
    // Mid-catwalk cover blocks so players on y=11.2 have tactical cover
    { id: 'mc-cat-cov-n', minX: -2.2, maxX: 2.2, minY: 11.2, maxY: 13.4, minZ: -23, maxZ: -21.4 },
    { id: 'mc-cat-cov-s', minX: -2.2, maxX: 2.2, minY: 11.2, maxY: 13.4, minZ: 21.4, maxZ: 23 },
    { id: 'mc-cat-cov-w', minX: -23, maxX: -21.4, minY: 11.2, maxY: 13.4, minZ: -2.2, maxZ: 2.2 },
    { id: 'mc-cat-cov-e', minX: 21.4, maxX: 23, minY: 11.2, maxY: 13.4, minZ: -2.2, maxZ: 2.2 }
  );

  // =========================================================================
  // 7. KINETIC SPEED POLES (12 chained upward poles) & 8 LAUNCH PADS
  // =========================================================================
  poles.push(
    // Atrium inner vertical slingshot poles (reach y=11.2 & y=21.5 catwalks fast!)
    { id: 'mc-pole-an', x: 0, y: 1.0, z: -18.5, height: 14.0, radius: 0.34 },
    { id: 'mc-pole-as', x: 0, y: 1.0, z: 18.5, height: 14.0, radius: 0.34 },
    { id: 'mc-pole-aw', x: -18.5, y: 1.0, z: 0, height: 14.0, radius: 0.34 },
    { id: 'mc-pole-ae', x: 18.5, y: 1.0, z: 0, height: 14.0, radius: 0.34 },
    // Mid-air chain poles linking corner watchtowers <-> central upper observation ring (y=21.5)
    { id: 'mc-pole-nw-lo', x: -30, y: 4.5, z: -30, height: 12.0, radius: 0.34 },
    { id: 'mc-pole-nw-hi', x: -24, y: 13.5, z: -24, height: 11.0, radius: 0.34 },
    { id: 'mc-pole-ne-lo', x: 30, y: 4.5, z: -30, height: 12.0, radius: 0.34 },
    { id: 'mc-pole-ne-hi', x: 24, y: 13.5, z: -24, height: 11.0, radius: 0.34 },
    { id: 'mc-pole-sw-lo', x: -30, y: 4.5, z: 30, height: 12.0, radius: 0.34 },
    { id: 'mc-pole-sw-hi', x: -24, y: 13.5, z: 24, height: 11.0, radius: 0.34 },
    { id: 'mc-pole-se-lo', x: 30, y: 4.5, z: 30, height: 12.0, radius: 0.34 },
    { id: 'mc-pole-se-hi', x: 24, y: 13.5, z: 24, height: 11.0, radius: 0.34 }
  );

  launchPads.push(
    // Central atrium vertical geyser pad (launches straight above the y=11.2 cross-catwalk)
    { id: 'mc-pad-center', x: 0, y: 0.0, z: 0, radius: 2.3, impulseY: 19.8, impulseX: 0, impulseZ: 0 },
    // 4 Corner Tower ascent pads (launch straight onto y=11.5 mid-decks)
    { id: 'mc-pad-nw', x: -44, y: 0.0, z: -31, radius: 2.1, impulseY: 17.5, impulseX: 0, impulseZ: -6.5 },
    { id: 'mc-pad-ne', x: 44, y: 0.0, z: -31, radius: 2.1, impulseY: 17.5, impulseX: 0, impulseZ: -6.5 },
    { id: 'mc-pad-sw', x: -44, y: 0.0, z: 31, radius: 2.1, impulseY: 17.5, impulseX: 0, impulseZ: 6.5 },
    { id: 'mc-pad-se', x: 44, y: 0.0, z: 31, radius: 2.1, impulseY: 17.5, impulseX: 0, impulseZ: 6.5 },
    // 4 Mid-Deck -> High Crown launch pads (y=11.5 -> y=21.5)
    { id: 'mc-pad-nw-up', x: -37, y: 11.5, z: -44, radius: 1.8, impulseY: 15.8, impulseX: -2.0, impulseZ: 2.0 },
    { id: 'mc-pad-ne-up', x: 37, y: 11.5, z: -44, radius: 1.8, impulseY: 15.8, impulseX: 2.0, impulseZ: 2.0 },
    { id: 'mc-pad-se-up', x: 37, y: 11.5, z: 44, radius: 1.8, impulseY: 15.8, impulseX: 2.0, impulseZ: -2.0 }
  );

  return {
    boundsHalfSize: DUEL_ARENA_HALF_SIZE,
    hasFloorPlane: false,
    wallRunnableBounds: true,
    boxes,
    ramps,
    poles,
    launchPads,
  };
}
