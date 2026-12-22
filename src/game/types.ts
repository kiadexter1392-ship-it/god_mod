export type GameMode = 'title' | 'playing' | 'paused' | 'shop' | 'gameover';

export type CameraMode = 'isometric' | 'chase';

export type UpgradeKey = 'bladeWidth' | 'enginePower' | 'driftTires' | 'saltSpreader';

export type UpgradeLevels = Record<UpgradeKey, number>;

export interface UpgradeDef {
  key: UpgradeKey;
  label: string;
  shortEffect: string;
  maxLevel: number;
  costs: number[];
  statLabel: (level: number) => string;
}

export interface BuildingDef {
  id: string;
  kind: 'cabin' | 'bakery' | 'lodge' | 'store' | 'clocktower' | 'garage' | 'hall' | 'cafe';
  name: string;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  wallColor: number;
  roofColor: number;
  trimColor: number;
  rotationY: number;
  chimney?: boolean;
}

export interface SnowDriftDef {
  x: number;
  z: number;
  radius: number;
}

export interface RoadRect {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  kind: 'asphalt' | 'plaza' | 'driveway';
}

export interface ObstacleBox {
  id: string;
  x: number;
  z: number;
  halfW: number;
  halfD: number;
}

export interface InputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  drift: boolean;
  justPressedDrift: boolean;
}

export interface TruckState {
  x: number;
  z: number;
  vx: number;
  vz: number;
  heading: number;
  angularVel: number;
  speed: number;
  steerAngle: number;
  wheelSpin: number;
  isDrifting: boolean;
  driftTime: number;
  driftDirection: number; // -1 left, 0 none, 1 right
  driftScore: number;
  driftCombo: number;
  comboGraceTimer: number;
  bladePlowing: boolean;
  plowRate: number;
  inShopZone: boolean;
  hitFlash: number;
}

export interface StormConfig {
  level: number;
  name: string;
  durationSec: number;
  targetPercent: number;
  snowDepth: number;
  coinMultiplier: number;
  windStrength: number;
  driftCount: number;
}

export interface SimulationEvents {
  snowClearedCells: number;
  driftBanked: { coins: number; combo: number; x: number; z: number } | null;
  driftBurstHit: { x: number; z: number; coins: number } | null;
  collisionIntensity: number;
  upgradePurchased: UpgradeKey | null;
  shiftWon: boolean;
  shiftTimedOut: boolean;
}

export interface SimulationState {
  mode: GameMode;
  stormLevel: number;
  coins: number;
  runCoins: number;
  bestScore: number;
  totalScore: number;
  clearedCells: number;
  clearableCells: number;
  clearedPercent: number;
  timeRemaining: number;
  elapsedPlayTime: number;
  maxCombo: number;
  driftsBanked: number;
  snowbankBumps: number;
  victory: boolean;
  upgrades: UpgradeLevels;
  truck: TruckState;
  gridSize: number;
  halfWorld: number;
  snow: Float32Array; // 0 = cleared, 0..1.5 = depth
  clearableMask: Uint8Array; // 1 = road/plaza/driveway
  driftBonusCells: Uint8Array; // 1 = bonus deep drift mound
  snowDirty: boolean;
  dirtyMinX: number;
  dirtyMaxX: number;
  dirtyMinZ: number;
  dirtyMaxZ: number;
}

export interface HudSnapshot {
  mode: GameMode;
  cameraMode: CameraMode;
  muted: boolean;
  stormLevel: number;
  stormName: string;
  targetPercent: number;
  coins: number;
  runCoins: number;
  totalScore: number;
  bestScore: number;
  clearedPercent: number;
  timeRemaining: number;
  speedKmh: number;
  isDrifting: boolean;
  driftCombo: number;
  driftScore: number;
  comboGraceRatio: number;
  maxCombo: number;
  driftsBanked: number;
  inShopZone: boolean;
  victory: boolean;
  upgrades: UpgradeLevels;
  lastToast: { id: number; text: string; tone: 'combo' | 'upgrade' | 'bonus' | 'storm' } | null;
}
