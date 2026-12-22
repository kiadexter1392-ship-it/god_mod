import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSimulation,
  getUpgradeCost,
  purchaseUpgrade,
  stepSimulation,
} from './simulation';
import { getBladeWidth, getStormConfig } from './config';
import type { InputState } from './types';

function emptyInput(): InputState {
  return {
    forward: false,
    backward: false,
    left: false,
    right: false,
    drift: false,
    justPressedDrift: false,
  };
}

test('createSimulation initializes snow grid and spawns truck on clear lane', () => {
  const sim = createSimulation(1);
  assert.equal(sim.mode, 'title');
  assert.ok(sim.clearableCells > 1000);
  assert.equal(sim.truck.heading, Math.PI / 2);
  assert.ok(sim.clearedPercent < 5);
});

test('driving forward moves truck east and clears snow with coins earned', () => {
  const sim = createSimulation(1);
  sim.mode = 'playing';
  const startX = sim.truck.x;
  const input = emptyInput();
  input.forward = true;

  for (let i = 0; i < 60; i++) {
    stepSimulation(sim, input, 0.03);
  }

  assert.ok(sim.truck.x > startX + 8, `Expected truck to move east from ${startX}, got ${sim.truck.x}`);
  assert.ok(sim.clearedCells > 20, `Expected cleared cells > 20, got ${sim.clearedCells}`);
  assert.ok(sim.coins > 10, `Expected coins > 10, got ${sim.coins}`);
});

test('drifting builds combo multiplier and banks bonus coins after grace window', () => {
  const sim = createSimulation(1);
  sim.mode = 'playing';
  const driveInput = emptyInput();
  driveInput.forward = true;

  // Accelerate first
  for (let i = 0; i < 40; i++) {
    stepSimulation(sim, driveInput, 0.03);
  }

  // Drift hard right for 1.8s
  const driftInput = emptyInput();
  driftInput.forward = true;
  driftInput.right = true;
  driftInput.drift = true;
  for (let i = 0; i < 60; i++) {
    stepSimulation(sim, driftInput, 0.03);
  }

  assert.ok(sim.truck.driftScore > 15, `Expected driftScore > 15, got ${sim.truck.driftScore}`);
  assert.ok(sim.maxCombo >= 2, `Expected maxCombo >= 2, got ${sim.maxCombo}`);

  // Release drift and wait past grace timer
  const coinsBeforeBank = sim.coins;
  let bankedEvent = null;
  const coastInput = emptyInput();
  for (let i = 0; i < 80; i++) {
    const ev = stepSimulation(sim, coastInput, 0.03);
    if (ev.driftBanked) bankedEvent = ev.driftBanked;
  }

  assert.ok(bankedEvent !== null, 'Expected driftBanked event after grace timer');
  assert.ok(sim.coins > coinsBeforeBank, 'Expected coins to increase after banking drift');
  assert.equal(sim.driftsBanked, 1);
});

test('shop upgrade deducts coins, widens blade, and rejects insufficient funds', () => {
  const sim = createSimulation(1, 30);
  const firstCost = getUpgradeCost(sim, 'bladeWidth');
  assert.equal(firstCost, 60);

  // Too poor
  assert.equal(purchaseUpgrade(sim, 'bladeWidth'), false);
  assert.equal(sim.upgrades.bladeWidth, 1);

  // Enough funds
  sim.coins = 100;
  const widthBefore = getBladeWidth(sim.upgrades.bladeWidth);
  assert.equal(purchaseUpgrade(sim, 'bladeWidth'), true);
  assert.equal(sim.upgrades.bladeWidth, 2);
  assert.equal(sim.coins, 40);
  assert.ok(getBladeWidth(sim.upgrades.bladeWidth) > widthBefore);
});

test('collision prevents driving through the central plaza fountain', () => {
  const sim = createSimulation(1);
  sim.mode = 'playing';
  sim.truck.x = -5.5;
  sim.truck.z = 0;
  sim.truck.heading = Math.PI / 2;
  const input = emptyInput();
  input.forward = true;

  for (let i = 0; i < 90; i++) {
    stepSimulation(sim, input, 0.03);
  }

  // Should be pushed outside the fountain radius rather than sitting at (0, 0)
  const distFromCenter = Math.hypot(sim.truck.x, sim.truck.z);
  assert.ok(distFromCenter >= 3.0, `Truck clipped into fountain! dist=${distFromCenter}`);
});

test('victory triggers when target cleared percent is reached', () => {
  const sim = createSimulation(1);
  sim.mode = 'playing';
  const storm = getStormConfig(1);
  sim.clearedCells = Math.ceil((storm.targetPercent / 100) * sim.clearableCells);
  const ev = stepSimulation(sim, emptyInput(), 0.02);
  assert.equal(ev.shiftWon, true);
  assert.equal(sim.victory, true);
  assert.equal(sim.mode, 'gameover');
});
