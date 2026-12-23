import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HUMANOID_LEG_LENGTH,
  WALK_SWING_AMPLITUDE,
  computeFullStrideLength,
  computeGroundedHipOffset,
  computeStridePhaseAdvance,
  createRigMotionState,
  dampAngle,
  stepMotionTowardsTarget,
  wrapAngleDiff,
} from './locomotion.ts';

test('wrapAngleDiff and dampAngle always rotate via the shortest arc', () => {
  const diff = wrapAngleDiff(Math.PI - 0.1, -Math.PI + 0.1);
  assert.ok(Math.abs(diff - 0.2) < 1e-6);

  const turned = dampAngle(Math.PI - 0.1, -Math.PI + 0.1, 10, 0.1);
  assert.ok(Math.abs(wrapAngleDiff(turned, -Math.PI + 0.1)) < 0.2);
});

test('stride phase advances strictly proportionally to real distance moved', () => {
  const fullStride = computeFullStrideLength(HUMANOID_LEG_LENGTH, WALK_SWING_AMPLITUDE);
  assert.ok(fullStride > 1.5 && fullStride < 2.1);

  const halfCycle = computeStridePhaseAdvance(fullStride / 2);
  assert.ok(Math.abs(halfCycle - Math.PI) < 1e-6);
  assert.equal(computeStridePhaseAdvance(0), 0);
});

test('grounded hip offset lowers pelvis on peak stride so planted shoes stay flush', () => {
  assert.equal(computeGroundedHipOffset(0), 0);
  const peakDrop = computeGroundedHipOffset(WALK_SWING_AMPLITUDE);
  assert.ok(peakDrop < -0.04 && peakDrop >= -0.14);
});

test('stepMotionTowardsTarget glides continuously without overshoot and stops cleanly with zero skating', () => {
  const state = createRigMotionState(0, 0, 0);
  const dt = 1 / 60;
  let lastPhase = state.walkPhase;

  // Walk smoothly toward x=4 over ~1 second
  for (let i = 0; i < 65; i += 1) {
    stepMotionTowardsTarget(state, 4, 0, Math.PI / 2, dt, { maxSpeed: 3.9 });
    assert.ok(state.x <= 4.0001);
    if (state.x < 3.98) {
      assert.ok(state.walkPhase >= lastPhase);
      lastPhase = state.walkPhase;
    }
  }
  assert.ok(Math.abs(state.x - 4) < 0.05);
  assert.ok(Math.abs(wrapAngleDiff(state.heading, Math.PI / 2)) < 0.05);

  // Once arrived, phase must NOT advance and walkWeight settles to idle
  const settledPhase = state.walkPhase;
  let idlePose = stepMotionTowardsTarget(state, 4, 0, Math.PI / 2, dt, { maxSpeed: 3.9 });
  for (let i = 0; i < 60; i += 1) {
    idlePose = stepMotionTowardsTarget(state, 4, 0, Math.PI / 2, dt, { maxSpeed: 3.9 });
  }
  assert.equal(state.walkPhase, settledPhase);
  assert.ok(state.walkWeight < 0.02);
  assert.ok(Math.abs(idlePose.leftLegX) < 0.02);
});
