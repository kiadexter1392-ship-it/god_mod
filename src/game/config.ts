import type { BuildingDef, ObstacleBox, RoadRect, StormConfig, UpgradeDef, UpgradeKey } from './types';

export const WORLD_HALF = 44;
export const GRID_SIZE = 88; // 1.0m per cell across -44..+44
export const SHOP_ZONE = { x: 18, z: 22.5, radius: 5.5 };
export const FOUNTAIN_OBSTACLE = { x: 0, z: 0, radius: 2.3 };
export const TRUCK_HALF_LENGTH = 2.05;
export const TRUCK_HALF_WIDTH = 1.08;
export const BLADE_FORWARD_OFFSET = 2.45;
export const SPAWN_POSE = { x: -24, z: 0, heading: Math.PI / 2 }; // open 19m straightaway east down Main St into Central Plaza

export const PALETTE = {
  skyTop: 0x6ea0d4,
  skyHorizon: 0xc2d8ee,
  fog: 0xc4d7eb,
  snowBright: 0xe6eff7,
  snowShadow: 0x9bb7d4,
  asphalt: 0x2f3742,
  asphaltDark: 0x232932,
  plazaStone: 0x7e7568,
  curb: 0x9aa2ad,
  plowYellow: 0xeea41c,
  truckRed: 0xc4362b,
  truckCream: 0xf2e9d6,
  pineDark: 0x204536,
  pineMid: 0x295642,
  pineLight: 0x356950,
  woodWarm: 0x704328,
  woodDark: 0x3d2518,
  stone: 0x686e78,
  windowWarm: 0xffc864,
  brass: 0xd69f3a,
};

export const ROAD_RECTS: RoadRect[] = [
  // Main Street (horizontal boulevard)
  { x1: -36, z1: -5, x2: 36, z2: 5, kind: 'asphalt' },
  // Alpine Avenue (vertical boulevard)
  { x1: -5, z1: -36, x2: 5, z2: 36, kind: 'asphalt' },
  // Outer ring loop
  { x1: -36, z1: -32, x2: 36, z2: -24, kind: 'asphalt' }, // north ridge
  { x1: -36, z1: 24, x2: 36, z2: 32, kind: 'asphalt' }, // south lane
  { x1: -36, z1: -32, x2: -28, z2: 32, kind: 'asphalt' }, // west pines
  { x1: 28, z1: -32, x2: 36, z2: 32, kind: 'asphalt' }, // east market
  // Central Town Plaza
  { x1: -11.5, z1: -11.5, x2: 11.5, z2: 11.5, kind: 'plaza' },
  // Garage Shop service driveway
  { x1: 12, z1: 18, x2: 24, z2: 26, kind: 'driveway' },
  // Bakery courtyard (NW)
  { x1: -22, z1: -24, x2: -13, z2: -13, kind: 'driveway' },
  // Ski lodge turnaround (NE)
  { x1: 13, z1: -24, x2: 23, z2: -12, kind: 'driveway' },
  // Town Hall walk (SW)
  { x1: -23, z1: 14, x2: -12, z2: 24, kind: 'driveway' },
];

export const BUILDINGS: BuildingDef[] = [
  {
    id: 'clocktower',
    kind: 'clocktower',
    name: 'Pinecrest Clocktower',
    x: -18,
    z: -39.5,
    w: 7,
    d: 7,
    h: 17.5,
    wallColor: 0x9b8e7b,
    roofColor: 0x3b4d5f,
    trimColor: 0xf0e8d8,
    rotationY: 0,
  },
  {
    id: 'garage',
    kind: 'garage',
    name: 'Summit Plow Garage',
    x: 18,
    z: 14.5,
    w: 11,
    d: 7,
    h: 5.2,
    wallColor: 0xb94d3b,
    roofColor: 0x344252,
    trimColor: 0xf4eee2,
    rotationY: Math.PI,
    chimney: true,
  },
  {
    id: 'bakery',
    kind: 'bakery',
    name: 'Hearthstone Bakery',
    x: -17.5,
    z: -10.5,
    w: 8.5,
    d: 6.5,
    h: 5.6,
    wallColor: 0xeadbc4,
    roofColor: 0x7c3e32,
    trimColor: 0x5c3c28,
    rotationY: 0,
    chimney: true,
  },
  {
    id: 'lodge',
    kind: 'lodge',
    name: 'Timberline Ski Lodge',
    x: 19.5,
    z: -10.5,
    w: 10.5,
    d: 7.2,
    h: 7.0,
    wallColor: 0x8d5b3c,
    roofColor: 0x32484e,
    trimColor: 0xede2cf,
    rotationY: 0,
    chimney: true,
  },
  {
    id: 'store',
    kind: 'store',
    name: 'Alpine General Store',
    x: -17.5,
    z: 10.5,
    w: 8.5,
    d: 6.4,
    h: 5.4,
    wallColor: 0x628096,
    roofColor: 0x3a404a,
    trimColor: 0xf3eee3,
    rotationY: Math.PI,
    chimney: true,
  },
  {
    id: 'hall',
    kind: 'hall',
    name: 'Town Hall',
    x: 18,
    z: -39.5,
    w: 12,
    d: 7.5,
    h: 8.2,
    wallColor: 0xd9cbb4,
    roofColor: 0x3c5263,
    trimColor: 0xf8f3e9,
    rotationY: 0,
    chimney: true,
  },
  {
    id: 'cafe',
    kind: 'cafe',
    name: 'Cedar Cocoa Cafe',
    x: -41.5,
    z: -14,
    w: 6.8,
    d: 9,
    h: 5.4,
    wallColor: 0x7b967d,
    roofColor: 0x4b3b30,
    trimColor: 0xf5efe4,
    rotationY: Math.PI / 2,
    chimney: true,
  },
  {
    id: 'cabin-west',
    kind: 'cabin',
    name: 'Maple Cabin',
    x: -41.5,
    z: 14,
    w: 6.8,
    d: 8.2,
    h: 5.2,
    wallColor: 0x9c6542,
    roofColor: 0x5c362e,
    trimColor: 0xf0e7d8,
    rotationY: Math.PI / 2,
    chimney: true,
  },
  {
    id: 'cabin-east-n',
    kind: 'cabin',
    name: 'Spruce Cottage',
    x: 41.5,
    z: -14,
    w: 6.8,
    d: 8.2,
    h: 5.1,
    wallColor: 0xc9b59c,
    roofColor: 0x3a4f5e,
    trimColor: 0x503627,
    rotationY: -Math.PI / 2,
    chimney: true,
  },
  {
    id: 'cabin-east-s',
    kind: 'cabin',
    name: 'Birch Chalet',
    x: 41.5,
    z: 15,
    w: 7,
    d: 8.6,
    h: 5.8,
    wallColor: 0xa24d43,
    roofColor: 0x344452,
    trimColor: 0xf4eee0,
    rotationY: -Math.PI / 2,
    chimney: true,
  },
  {
    id: 'cabin-south',
    kind: 'cabin',
    name: 'Lantern Inn',
    x: -17.5,
    z: 38.5,
    w: 9.8,
    d: 6.8,
    h: 6.0,
    wallColor: 0x738496,
    roofColor: 0x473931,
    trimColor: 0xf3ece0,
    rotationY: Math.PI,
    chimney: true,
  },
  {
    id: 'store-south',
    kind: 'store',
    name: 'Ski Rental Barn',
    x: 19,
    z: 38.5,
    w: 10.2,
    d: 6.8,
    h: 5.8,
    wallColor: 0x8f5b3a,
    roofColor: 0x2f434a,
    trimColor: 0xf4efe4,
    rotationY: Math.PI,
    chimney: true,
  },
];

export const OBSTACLES: ObstacleBox[] = BUILDINGS.map((b) => {
  const rotated = Math.abs(Math.sin(b.rotationY)) > 0.7;
  const effW = rotated ? b.d : b.w;
  const effD = rotated ? b.w : b.d;
  return {
    id: b.id,
    x: b.x,
    z: b.z,
    halfW: effW / 2 + 0.35,
    halfD: effD / 2 + 0.35,
  };
});

// Add central plaza clock monument / fountain collision box
OBSTACLES.push({
  id: 'plaza-fountain',
  x: FOUNTAIN_OBSTACLE.x,
  z: FOUNTAIN_OBSTACLE.z,
  halfW: FOUNTAIN_OBSTACLE.radius,
  halfD: FOUNTAIN_OBSTACLE.radius,
});

// Decorative parked cars tucked cleanly on shoulders outside main lanes
export const PARKED_CARS = [
  { x: -17.5, z: -20.5, rotY: 0, color: 0x3f6b8c },
  { x: 18, z: -21, rotY: Math.PI * 0.5, color: 0x5c7a5b },
  { x: -20, z: 20.5, rotY: 0.25, color: 0xc27b38 },
];

export const UPGRADE_DEFS: UpgradeDef[] = [
  {
    key: 'bladeWidth',
    label: 'تیغه برف‌روب',
    shortEffect: 'پهنای بیشتر برای پاک‌سازی',
    maxLevel: 5,
    costs: [60, 140, 260, 420],
    statLabel: (lv) => `${(3.6 + (lv - 1) * 0.8).toFixed(1)} متر`,
  },
  {
    key: 'enginePower',
    label: 'موتور توربو',
    shortEffect: 'سرعت و قدرت بیشتر',
    maxLevel: 5,
    costs: [55, 130, 240, 390],
    statLabel: (lv) => `${Math.round(14 + (lv - 1) * 2.2)} متر/ثانیه`,
  },
  {
    key: 'driftTires',
    label: 'لاستیک دریفت',
    shortEffect: 'ضریب بالاتر دریفت',
    maxLevel: 5,
    costs: [75, 165, 290, 460],
    statLabel: (lv) => `حداکثر x${4 + lv + (lv === 5 ? 1 : 0)}`,
  },
  {
    key: 'saltSpreader',
    label: 'نمک‌پاش برنجی',
    shortEffect: 'سکه بیشتر و زمان کمبو طولانی‌تر',
    maxLevel: 5,
    costs: [85, 185, 320, 500],
    statLabel: (lv) => `+${(lv - 1) * 25}% سکه`,
  },
];

export const UPGRADE_MAP: Record<UpgradeKey, UpgradeDef> = UPGRADE_DEFS.reduce(
  (acc, item) => {
    acc[item.key] = item;
    return acc;
  },
  {} as Record<UpgradeKey, UpgradeDef>
);

export const STORMS: StormConfig[] = [
  {
    level: 1,
    name: 'بارش سبک',
    durationSec: 120,
    targetPercent: 55,
    snowDepth: 0.78,
    coinMultiplier: 1.0,
    windStrength: 0.5,
    driftCount: 10,
  },
  {
    level: 2,
    name: 'کولاک کوهستان',
    durationSec: 135,
    targetPercent: 68,
    snowDepth: 0.96,
    coinMultiplier: 1.25,
    windStrength: 1.0,
    driftCount: 14,
  },
  {
    level: 3,
    name: 'بوران کاجستان',
    durationSec: 150,
    targetPercent: 78,
    snowDepth: 1.15,
    coinMultiplier: 1.5,
    windStrength: 1.5,
    driftCount: 18,
  },
];

export function getStormConfig(level: number): StormConfig {
  const idx = Math.max(0, Math.min(STORMS.length - 1, level - 1));
  return STORMS[idx];
}

export function getBladeWidth(level: number): number {
  return 3.6 + (Math.max(1, level) - 1) * 0.8;
}

export function getTopSpeed(level: number): number {
  return 14 + (Math.max(1, level) - 1) * 2.2;
}

export function getMaxCombo(level: number): number {
  const lv = Math.max(1, level);
  return 4 + lv + (lv >= 5 ? 1 : 0);
}

export function getCoinMultiplier(level: number): number {
  return 1 + (Math.max(1, level) - 1) * 0.25;
}

export function getComboGraceDuration(level: number): number {
  return 1.35 + (Math.max(1, level) - 1) * 0.22;
}

export function isPointOnClearableRoad(x: number, z: number): boolean {
  // Keep fountain monument interior un-clearable
  const fx = x - FOUNTAIN_OBSTACLE.x;
  const fz = z - FOUNTAIN_OBSTACLE.z;
  if (fx * fx + fz * fz < FOUNTAIN_OBSTACLE.radius * FOUNTAIN_OBSTACLE.radius) {
    return false;
  }

  for (let i = 0; i < ROAD_RECTS.length; i++) {
    const r = ROAD_RECTS[i];
    if (x >= r.x1 && x <= r.x2 && z >= r.z1 && z <= r.z2) {
      return true;
    }
  }
  return false;
}

export function getRoadKindAt(x: number, z: number): RoadRect['kind'] | null {
  for (let i = ROAD_RECTS.length - 1; i >= 0; i--) {
    const r = ROAD_RECTS[i];
    if (x >= r.x1 && x <= r.x2 && z >= r.z1 && z <= r.z2) {
      return r.kind;
    }
  }
  return null;
}

export function isInsideObstacle(x: number, z: number, padding = 0): boolean {
  for (let i = 0; i < OBSTACLES.length; i++) {
    const o = OBSTACLES[i];
    if (
      x > o.x - o.halfW - padding &&
      x < o.x + o.halfW + padding &&
      z > o.z - o.halfD - padding &&
      z < o.z + o.halfD + padding
    ) {
      return true;
    }
  }
  return false;
}
