import {
  BLADE_FORWARD_OFFSET,
  GRID_SIZE,
  OBSTACLES,
  SHOP_ZONE,
  SPAWN_POSE,
  TRUCK_HALF_WIDTH,
  UPGRADE_MAP,
  WORLD_HALF,
  getBladeWidth,
  getCoinMultiplier,
  getComboGraceDuration,
  getMaxCombo,
  getStormConfig,
  getTopSpeed,
  isPointOnClearableRoad,
} from './config';
import type {
  InputState,
  SimulationEvents,
  SimulationState,
  UpgradeKey,
  UpgradeLevels,
} from './types';

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function createInitialUpgrades(): UpgradeLevels {
  return {
    bladeWidth: 1,
    enginePower: 1,
    driftTires: 1,
    saltSpreader: 1,
  };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createSimulation(
  stormLevel = 1,
  preservedCoins = 0,
  preservedUpgrades?: UpgradeLevels,
  bestScore = 0
): SimulationState {
  const storm = getStormConfig(stormLevel);
  const snow = new Float32Array(GRID_SIZE * GRID_SIZE);
  const clearableMask = new Uint8Array(GRID_SIZE * GRID_SIZE);
  const driftBonusCells = new Uint8Array(GRID_SIZE * GRID_SIZE);

  let clearableCells = 0;
  const rng = mulberry32(stormLevel * 7919 + 42);

  for (let gz = 0; gz < GRID_SIZE; gz++) {
    const wz = -WORLD_HALF + gz + 0.5;
    for (let gx = 0; gx < GRID_SIZE; gx++) {
      const wx = -WORLD_HALF + gx + 0.5;
      const idx = gz * GRID_SIZE + gx;
      const clearable = isPointOnClearableRoad(wx, wz);
      clearableMask[idx] = clearable ? 1 : 0;
      if (clearable) {
        snow[idx] = storm.snowDepth * (0.88 + rng() * 0.24);
        clearableCells++;
      } else {
        // Off-road alpine snowbanks are deeper and stay fluffy
        const edgeDist = Math.max(Math.abs(wx), Math.abs(wz)) / WORLD_HALF;
        snow[idx] = 1.05 + edgeDist * 0.35 + rng() * 0.14;
      }
    }
  }

  // Place bonus deep snow drifts along roads so players have juicy targets immediately
  const driftSpots: Array<[number, number]> = [
    [-2, 0.5],
    [7, -1],
    [18, 0.2],
    [32, -8],
    [32, 16],
    [0, -18],
    [0, -28],
    [-18, -28],
    [-32, -16],
    [-32, 12],
    [-18, 28],
    [0, 28],
    [18, 24],
    [18, -18],
    [-17, -18],
    [-17, 19],
    [24, 28],
    [-26, 0],
  ];

  const driftLimit = Math.min(storm.driftCount, driftSpots.length);
  for (let i = 0; i < driftLimit; i++) {
    const [dx, dz] = driftSpots[i];
    const r = 2.6;
    const minGx = Math.max(0, Math.floor(dx - r + WORLD_HALF));
    const maxGx = Math.min(GRID_SIZE - 1, Math.ceil(dx + r + WORLD_HALF));
    const minGz = Math.max(0, Math.floor(dz - r + WORLD_HALF));
    const maxGz = Math.min(GRID_SIZE - 1, Math.ceil(dz + r + WORLD_HALF));
    for (let gz = minGz; gz <= maxGz; gz++) {
      for (let gx = minGx; gx <= maxGx; gx++) {
        const wx = -WORLD_HALF + gx + 0.5;
        const wz = -WORLD_HALF + gz + 0.5;
        const dist = Math.hypot(wx - dx, wz - dz);
        if (dist <= r) {
          const idx = gz * GRID_SIZE + gx;
          if (clearableMask[idx] === 1) {
            snow[idx] = Math.max(snow[idx], storm.snowDepth * 1.45 * (1 - dist / (r * 1.45)) + 0.35);
            if (dist <= 1.55) {
              driftBonusCells[idx] = 1;
            }
          }
        }
      }
    }
  }

  // Clear a tiny crisp starting apron right under the truck tires so spawn feels grounded
  const startState: SimulationState = {
    mode: 'title',
    stormLevel,
    coins: preservedCoins,
    runCoins: 0,
    bestScore,
    totalScore: 0,
    clearedCells: 0,
    clearableCells,
    clearedPercent: 0,
    timeRemaining: storm.durationSec,
    elapsedPlayTime: 0,
    maxCombo: 1,
    driftsBanked: 0,
    snowbankBumps: 0,
    victory: false,
    upgrades: preservedUpgrades ? { ...preservedUpgrades } : createInitialUpgrades(),
    truck: {
      x: SPAWN_POSE.x,
      z: SPAWN_POSE.z,
      vx: 0,
      vz: 0,
      heading: SPAWN_POSE.heading,
      angularVel: 0,
      speed: 0,
      steerAngle: 0,
      wheelSpin: 0,
      isDrifting: false,
      driftTime: 0,
      driftDirection: 0,
      driftScore: 0,
      driftCombo: 1,
      comboGraceTimer: 0,
      bladePlowing: false,
      plowRate: 0,
      inShopZone: false,
      hitFlash: 0,
    },
    gridSize: GRID_SIZE,
    halfWorld: WORLD_HALF,
    snow,
    clearableMask,
    driftBonusCells,
    snowDirty: true,
    dirtyMinX: 0,
    dirtyMaxX: GRID_SIZE - 1,
    dirtyMinZ: 0,
    dirtyMaxZ: GRID_SIZE - 1,
  };

  // Clear a seamless pad directly under spawn wheels & frame while leaving snow right ahead of the blade
  clearSnowDisk(startState, SPAWN_POSE.x - 1.3, SPAWN_POSE.z, 2.2);
  clearSnowDisk(startState, SPAWN_POSE.x + 1.0, SPAWN_POSE.z, 2.2);
  startState.snowDirty = true;
  startState.dirtyMinX = 0;
  startState.dirtyMaxX = GRID_SIZE - 1;
  startState.dirtyMinZ = 0;
  startState.dirtyMaxZ = GRID_SIZE - 1;

  return startState;
}

export function clearSnowDisk(state: SimulationState, cx: number, cz: number, radius: number): { cleared: number; bonusHits: number } {
  const minGx = Math.max(0, Math.floor(cx - radius + state.halfWorld));
  const maxGx = Math.min(state.gridSize - 1, Math.ceil(cx + radius + state.halfWorld));
  const minGz = Math.max(0, Math.floor(cz - radius + state.halfWorld));
  const maxGz = Math.min(state.gridSize - 1, Math.ceil(cz + radius + state.halfWorld));

  let cleared = 0;
  let bonusHits = 0;
  const threshold = 0.08;

  for (let gz = minGz; gz <= maxGz; gz++) {
    const wz = -state.halfWorld + gz + 0.5;
    for (let gx = minGx; gx <= maxGx; gx++) {
      const wx = -state.halfWorld + gx + 0.5;
      const dist = Math.hypot(wx - cx, wz - cz);
      if (dist > radius) continue;

      const idx = gz * state.gridSize + gx;
      if (state.clearableMask[idx] !== 1) continue;

      const prev = state.snow[idx];
      if (prev > threshold) {
        const edgeFade = dist > radius * 0.72 ? (radius - dist) / (radius * 0.28) : 1;
        const next = Math.max(0, prev * (1 - clamp(edgeFade, 0.25, 1) * 1.15));
        state.snow[idx] = next <= threshold ? 0 : next;
        markDirty(state, gx, gz);

        if (prev > threshold && state.snow[idx] <= threshold) {
          state.clearedCells++;
          cleared++;
          if (state.driftBonusCells[idx] === 1) {
            state.driftBonusCells[idx] = 0;
            bonusHits++;
          }
        }
      }
    }
  }

  return { cleared, bonusHits };
}

function markDirty(state: SimulationState, gx: number, gz: number): void {
  state.snowDirty = true;
  if (gx < state.dirtyMinX) state.dirtyMinX = gx;
  if (gx > state.dirtyMaxX) state.dirtyMaxX = gx;
  if (gz < state.dirtyMinZ) state.dirtyMinZ = gz;
  if (gz > state.dirtyMaxZ) state.dirtyMaxZ = gz;
}

export function clearSnowWithBlade(state: SimulationState): { cleared: number; bonusHits: number; bx: number; bz: number } {
  const { truck, upgrades } = state;
  const bladeW = getBladeWidth(upgrades.bladeWidth);
  const halfBlade = bladeW / 2;
  const fwdX = Math.sin(truck.heading);
  const fwdZ = Math.cos(truck.heading);
  const rightX = Math.cos(truck.heading);
  const rightZ = -Math.sin(truck.heading);

  const bx = truck.x + fwdX * BLADE_FORWARD_OFFSET;
  const bz = truck.z + fwdZ * BLADE_FORWARD_OFFSET;

  // Sweep a capsule-like strip across the blade width
  const steps = Math.max(5, Math.ceil(bladeW * 2));
  let totalCleared = 0;
  let totalBonus = 0;
  const threshold = 0.08;

  for (let s = 0; s <= steps; s++) {
    const t = s / steps - 0.5;
    const sx = bx + rightX * (t * bladeW);
    const sz = bz + rightZ * (t * bladeW);
    const gxCenter = Math.floor(sx + state.halfWorld);
    const gzCenter = Math.floor(sz + state.halfWorld);

    for (let dz = -1; dz <= 1; dz++) {
      const gz = gzCenter + dz;
      if (gz < 0 || gz >= state.gridSize) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const gx = gxCenter + dx;
        if (gx < 0 || gx >= state.gridSize) continue;
        const wx = -state.halfWorld + gx + 0.5;
        const wz = -state.halfWorld + gz + 0.5;
        const relX = wx - bx;
        const relZ = wz - bz;
        const along = relX * fwdX + relZ * fwdZ;
        const across = relX * rightX + relZ * rightZ;

        if (Math.abs(along) <= 0.92 && Math.abs(across) <= halfBlade + 0.22) {
          const idx = gz * state.gridSize + gx;
          if (state.clearableMask[idx] === 1) {
            const prev = state.snow[idx];
            if (prev > threshold) {
              state.snow[idx] = 0;
              state.clearedCells++;
              totalCleared++;
              markDirty(state, gx, gz);
              if (state.driftBonusCells[idx] === 1) {
                state.driftBonusCells[idx] = 0;
                totalBonus++;
              }
            }
          } else if (Math.abs(across) >= halfBlade - 0.25 && state.snow[idx] < 1.5) {
            // Gently mound snow along the outer road edge (berm visual feel)
            state.snow[idx] = Math.min(1.5, state.snow[idx] + 0.04);
            markDirty(state, gx, gz);
          }
        }
      }
    }
  }

  return { cleared: totalCleared, bonusHits: totalBonus, bx, bz };
}

function resolveCollisions(state: SimulationState): number {
  const { truck } = state;
  let impact = 0;
  const r = TRUCK_HALF_WIDTH + 0.45;
  const bound = state.halfWorld - 3.6;

  if (truck.x < -bound) {
    impact = Math.max(impact, Math.abs(truck.vx));
    truck.x = -bound;
    truck.vx = Math.abs(truck.vx) * 0.25;
  } else if (truck.x > bound) {
    impact = Math.max(impact, Math.abs(truck.vx));
    truck.x = bound;
    truck.vx = -Math.abs(truck.vx) * 0.25;
  }

  if (truck.z < -bound) {
    impact = Math.max(impact, Math.abs(truck.vz));
    truck.z = -bound;
    truck.vz = Math.abs(truck.vz) * 0.25;
  } else if (truck.z > bound) {
    impact = Math.max(impact, Math.abs(truck.vz));
    truck.z = bound;
    truck.vz = -Math.abs(truck.vz) * 0.25;
  }

  for (let i = 0; i < OBSTACLES.length; i++) {
    const o = OBSTACLES[i];
    const minX = o.x - o.halfW - r;
    const maxX = o.x + o.halfW + r;
    const minZ = o.z - o.halfD - r;
    const maxZ = o.z + o.halfD + r;
    if (truck.x > minX && truck.x < maxX && truck.z > minZ && truck.z < maxZ) {
      const penLeft = truck.x - minX;
      const penRight = maxX - truck.x;
      const penTop = truck.z - minZ;
      const penBottom = maxZ - truck.z;
      const minPen = Math.min(penLeft, penRight, penTop, penBottom);

      if (minPen === penLeft) {
        impact = Math.max(impact, Math.abs(truck.vx));
        truck.x = minX;
        truck.vx = Math.min(0, truck.vx * -0.2);
      } else if (minPen === penRight) {
        impact = Math.max(impact, Math.abs(truck.vx));
        truck.x = maxX;
        truck.vx = Math.max(0, truck.vx * -0.2);
      } else if (minPen === penTop) {
        impact = Math.max(impact, Math.abs(truck.vz));
        truck.z = minZ;
        truck.vz = Math.min(0, truck.vz * -0.2);
      } else {
        impact = Math.max(impact, Math.abs(truck.vz));
        truck.z = maxZ;
        truck.vz = Math.max(0, truck.vz * -0.2);
      }
    }
  }

  return impact;
}

export function stepSimulation(
  state: SimulationState,
  input: InputState,
  rawDt: number
): SimulationEvents {
  const events: SimulationEvents = {
    snowClearedCells: 0,
    driftBanked: null,
    driftBurstHit: null,
    collisionIntensity: 0,
    upgradePurchased: null,
    shiftWon: false,
    shiftTimedOut: false,
  };

  if (state.mode !== 'playing') {
    return events;
  }

  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  const storm = getStormConfig(state.stormLevel);
  const { truck, upgrades } = state;

  state.elapsedPlayTime += dt;
  state.timeRemaining = Math.max(0, state.timeRemaining - dt);
  if (truck.hitFlash > 0) {
    truck.hitFlash = Math.max(0, truck.hitFlash - dt);
  }

  const topSpeed = getTopSpeed(upgrades.enginePower);
  const accel = 18 + (upgrades.enginePower - 1) * 3.0;
  const reverseMax = topSpeed * 0.45;
  const steerInput = (input.left ? 1 : 0) - (input.right ? 1 : 0);
  const throttle = (input.forward ? 1 : 0) - (input.backward ? 1 : 0);

  const targetSteer = steerInput * 0.62;
  truck.steerAngle += (targetSteer - truck.steerAngle) * (1 - Math.exp(-10 * dt));

  const fwdX = Math.sin(truck.heading);
  const fwdZ = Math.cos(truck.heading);
  const rightX = Math.cos(truck.heading);
  const rightZ = -Math.sin(truck.heading);

  let forwardSpeed = truck.vx * fwdX + truck.vz * fwdZ;
  let lateralSpeed = truck.vx * rightX + truck.vz * rightZ;

  // Throttle & braking
  if (throttle > 0) {
    forwardSpeed += accel * dt;
  } else if (throttle < 0) {
    if (forwardSpeed > 0.5) {
      forwardSpeed -= accel * 1.45 * dt;
    } else {
      forwardSpeed -= accel * 0.72 * dt;
    }
  } else {
    forwardSpeed *= Math.exp(-2.8 * dt);
  }

  // Slight snow resistance on deeper uncleared off-road snow
  const underGx = clamp(Math.floor(truck.x + state.halfWorld), 0, state.gridSize - 1);
  const underGz = clamp(Math.floor(truck.z + state.halfWorld), 0, state.gridSize - 1);
  const underIdx = underGz * state.gridSize + underGx;
  const onRoad = state.clearableMask[underIdx] === 1;
  const maxAllowed = onRoad ? topSpeed : topSpeed * 0.76;

  forwardSpeed = clamp(forwardSpeed, -reverseMax, maxAllowed);

  // Drift engagement
  const speedMag = Math.hypot(forwardSpeed, lateralSpeed);
  const wantsDrift = input.drift && forwardSpeed > 4.2 && (Math.abs(steerInput) > 0 || Math.abs(lateralSpeed) > 1.8);

  if (wantsDrift) {
    if (!truck.isDrifting) {
      truck.isDrifting = true;
      truck.driftDirection = steerInput !== 0 ? steerInput : Math.sign(lateralSpeed) || 1;
    }
    truck.driftTime += dt;
  } else if (truck.isDrifting) {
    truck.isDrifting = false;
    truck.driftDirection = 0;
  }

  // Steering angular velocity
  const speedFactor = clamp(Math.abs(forwardSpeed) / 6.5, 0, 1);
  const reverseSign = forwardSpeed >= -0.2 ? 1 : -1;
  const turnRate = truck.isDrifting
    ? 2.85 + (upgrades.driftTires - 1) * 0.14
    : 2.25;
  const targetAngVel = steerInput * turnRate * speedFactor * reverseSign;
  truck.angularVel += (targetAngVel - truck.angularVel) * (1 - Math.exp(-11 * dt));
  truck.heading += truck.angularVel * dt;

  // Lateral grip: snappy when normal, silky sideways slide when drifting!
  const lateralGrip = truck.isDrifting ? 1.55 : 7.8;
  lateralSpeed *= Math.exp(-lateralGrip * dt);

  if (truck.isDrifting) {
    // Add controlled kickout while holding drift + steer
    lateralSpeed += -steerInput * Math.min(Math.abs(forwardSpeed), 12) * 0.92 * dt;
    lateralSpeed = clamp(lateralSpeed, -9.5, 9.5);
    // Keep momentum fun during slides
    if (throttle > 0) {
      forwardSpeed = Math.max(forwardSpeed, Math.min(maxAllowed * 0.9, speedMag * 0.96));
    }
  }

  // Recombine velocity
  const newFwdX = Math.sin(truck.heading);
  const newFwdZ = Math.cos(truck.heading);
  const newRightX = Math.cos(truck.heading);
  const newRightZ = -Math.sin(truck.heading);

  truck.vx = newFwdX * forwardSpeed + newRightX * lateralSpeed;
  truck.vz = newFwdZ * forwardSpeed + newRightZ * lateralSpeed;

  truck.x += truck.vx * dt;
  truck.z += truck.vz * dt;
  truck.speed = Math.hypot(truck.vx, truck.vz);
  truck.wheelSpin += forwardSpeed * dt * 1.45;

  const impact = resolveCollisions(state);
  if (impact > 2.2) {
    events.collisionIntensity = clamp(impact / 14, 0.2, 1);
    truck.hitFlash = 0.08;
    state.snowbankBumps++;
    // Soft bump reduces drift score slightly instead of harsh frustration
    if (truck.driftScore > 0 && impact > 5.5) {
      truck.driftScore *= 0.65;
      truck.comboGraceTimer = Math.min(truck.comboGraceTimer, 0.35);
    }
  }

  // Plow snow when moving forward (or even gently while drifting sideways!)
  let clearedNow = 0;
  let bonusHits = 0;
  if (truck.speed > 0.85) {
    const plowRes = clearSnowWithBlade(state);
    clearedNow = plowRes.cleared;
    bonusHits = plowRes.bonusHits;
    if (bonusHits > 0) {
      const bonusCoins = Math.round(bonusHits * 14 * storm.coinMultiplier * getCoinMultiplier(upgrades.saltSpreader));
      state.coins += bonusCoins;
      state.runCoins += bonusCoins;
      state.totalScore += bonusCoins * 2;
      events.driftBurstHit = { x: plowRes.bx, z: plowRes.bz, coins: bonusCoins };
    }
  }

  truck.bladePlowing = clearedNow > 0 || bonusHits > 0;
  truck.plowRate = clearedNow / Math.max(dt, 0.016);
  events.snowClearedCells = clearedNow;

  // Award immediate coins for clearing snow
  const coinMult = storm.coinMultiplier * getCoinMultiplier(upgrades.saltSpreader);
  if (clearedNow > 0) {
    const baseCoins = clearedNow * 1.85 * coinMult;
    state.coins += baseCoins;
    state.runCoins += baseCoins;
    state.totalScore += Math.round(clearedNow * 10 * truck.driftCombo);
  }

  // Drift combo buildup & grace timer
  const slipRatio = truck.speed > 2.2 ? Math.abs(lateralSpeed) / Math.max(truck.speed, 1) : 0;
  const maxCombo = getMaxCombo(upgrades.driftTires);
  const graceDuration = getComboGraceDuration(upgrades.saltSpreader);

  if (truck.isDrifting || (slipRatio > 0.24 && truck.speed > 4.5)) {
    const driftRate = (18 + clearedNow * 2.8) * (1 + (upgrades.driftTires - 1) * 0.22);
    truck.driftScore += driftRate * dt;
    truck.driftCombo = Math.min(maxCombo, 1 + Math.floor(truck.driftTime / 0.72) + Math.floor(truck.driftScore / 85));
    state.maxCombo = Math.max(state.maxCombo, truck.driftCombo);
    truck.comboGraceTimer = graceDuration;
  } else if (truck.driftScore > 0) {
    truck.comboGraceTimer -= dt;
    if (truck.comboGraceTimer <= 0) {
      const bankedCoins = Math.round(truck.driftScore * 0.36 * truck.driftCombo * coinMult);
      if (bankedCoins >= 5) {
        state.coins += bankedCoins;
        state.runCoins += bankedCoins;
        state.totalScore += bankedCoins * 3;
        state.driftsBanked++;
        events.driftBanked = {
          coins: bankedCoins,
          combo: truck.driftCombo,
          x: truck.x,
          z: truck.z,
        };
      }
      truck.driftScore = 0;
      truck.driftTime = 0;
      truck.driftCombo = 1;
      truck.comboGraceTimer = 0;
    }
  } else {
    truck.driftTime = 0;
    truck.driftCombo = 1;
  }

  // Update shop zone detection
  const sdx = truck.x - SHOP_ZONE.x;
  const sdz = truck.z - SHOP_ZONE.z;
  truck.inShopZone = sdx * sdx + sdz * sdz <= SHOP_ZONE.radius * SHOP_ZONE.radius;

  // Compute cleared percentage
  state.clearedPercent =
    state.clearableCells > 0
      ? clamp((state.clearedCells / state.clearableCells) * 100, 0, 100)
      : 0;

  if (state.totalScore > state.bestScore) {
    state.bestScore = state.totalScore;
  }

  // Check shift end conditions
  if (state.clearedPercent >= storm.targetPercent) {
    state.victory = true;
    state.mode = 'gameover';
    const timeBonus = Math.round(state.timeRemaining * 4 * coinMult);
    state.coins += timeBonus;
    state.runCoins += timeBonus;
    state.totalScore += timeBonus * 2;
    if (state.totalScore > state.bestScore) state.bestScore = state.totalScore;
    events.shiftWon = true;
  } else if (state.timeRemaining <= 0) {
    state.victory = state.clearedPercent >= storm.targetPercent * 0.65;
    state.mode = 'gameover';
    events.shiftTimedOut = true;
  }

  return events;
}

export function getUpgradeCost(state: SimulationState, key: UpgradeKey): number | null {
  const def = UPGRADE_MAP[key];
  const level = state.upgrades[key];
  if (level >= def.maxLevel) return null;
  return def.costs[level - 1] ?? null;
}

export function purchaseUpgrade(state: SimulationState, key: UpgradeKey): boolean {
  const cost = getUpgradeCost(state, key);
  if (cost === null) return false;
  if (Math.floor(state.coins) < cost) return false;
  state.coins -= cost;
  state.upgrades[key] += 1;
  return true;
}

export function clearSnowDirtyRect(state: SimulationState): void {
  state.snowDirty = false;
  state.dirtyMinX = state.gridSize;
  state.dirtyMaxX = -1;
  state.dirtyMinZ = state.gridSize;
  state.dirtyMaxZ = -1;
}
