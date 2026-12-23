export const HUMANOID_LEG_LENGTH = 0.68;
export const HUMANOID_FOOT_HALF_LENGTH = 0.1;
export const WALK_SWING_AMPLITUDE = 0.68;

export interface RigMotionState {
  x: number;
  z: number;
  heading: number;
  smoothSpeed: number;
  walkPhase: number;
  walkWeight: number;
  idlePhase: number;
  initialized: boolean;
}

export interface LocomotionPose {
  leftLegX: number;
  rightLegX: number;
  leftArmX: number;
  rightArmX: number;
  bodyY: number;
  bodyLeanX: number;
  bodySwayZ: number;
}

export interface LocomotionOptions {
  maxSpeed: number;
  turnLambda?: number;
  isTalking?: boolean;
  frozen?: boolean;
  gravity?: 'normal' | 'low' | 'zero';
  /** When true, snaps position straight to target (e.g., direct joystick control) and measures displacement. */
  directPosition?: boolean;
  /** Optional explicit distance moved this frame when directPosition is true. */
  explicitDist?: number;
}

function clampVal(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function expDamp(current: number, target: number, lambda: number, dt: number): number {
  return target + (current - target) * Math.exp(-lambda * dt);
}

/** Shortest signed angle difference from `current` to `target` in [-PI, PI]. */
export function wrapAngleDiff(current: number, target: number): number {
  let diff = (target - current) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

/** Frame-rate independent shortest-arc angular damping. */
export function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  const diff = wrapAngleDiff(current, target);
  return current + diff * (1 - Math.exp(-lambda * dt));
}

/**
 * Full-cycle physical stride distance (two steps) for a rigid pendulum leg
 * of length `legLength` swinging +/- `swingAmplitude` radians.
 */
export function computeFullStrideLength(
  legLength = HUMANOID_LEG_LENGTH,
  swingAmplitude = WALK_SWING_AMPLITUDE
): number {
  return 4 * legLength * Math.sin(swingAmplitude);
}

/**
 * Phase advance (radians) matching the exact distance traveled over ground,
 * preventing foot sliding / moonwalking at any walking speed.
 */
export function computeStridePhaseAdvance(
  distanceMoved: number,
  legLength = HUMANOID_LEG_LENGTH,
  swingAmplitude = WALK_SWING_AMPLITUDE
): number {
  if (distanceMoved <= 0) return 0;
  const strideLen = Math.max(0.4, computeFullStrideLength(legLength, swingAmplitude));
  return (distanceMoved / strideLen) * Math.PI * 2;
}

/**
 * Computes exact vertical hip drop so the planted angled shoe sole stays flush
 * with y = 0 instead of hovering above the pavement during peak stride.
 */
export function computeGroundedHipOffset(
  legAngle: number,
  legLength = HUMANOID_LEG_LENGTH,
  footHalfLength = HUMANOID_FOOT_HALF_LENGTH
): number {
  const absA = Math.abs(legAngle);
  const lowestDrop = legLength * Math.cos(absA) + footHalfLength * Math.sin(absA);
  return clampVal(lowestDrop - legLength, -0.14, 0);
}

export function createRigMotionState(x: number, z: number, heading: number, phaseOffset = 0): RigMotionState {
  return {
    x,
    z,
    heading,
    smoothSpeed: 0,
    walkPhase: phaseOffset,
    walkWeight: 0,
    idlePhase: phaseOffset,
    initialized: true,
  };
}

/**
 * Advances a rig's world position, heading, stride-coupled walk phase, and
 * articulated pose angles smoothly without 120ms tick stutter or foot skating.
 */
export function stepMotionTowardsTarget(
  state: RigMotionState,
  targetX: number,
  targetZ: number,
  targetHeading: number,
  dt: number,
  options: LocomotionOptions
): LocomotionPose {
  const safeDt = Math.max(0.001, Math.min(0.1, dt));
  const frozen = Boolean(options.frozen);
  const gravity = options.gravity ?? 'normal';
  const turnLambda = options.turnLambda ?? 11;

  if (!state.initialized) {
    state.x = targetX;
    state.z = targetZ;
    state.heading = targetHeading;
    state.initialized = true;
  }

  let moved = 0;
  let desiredHeading = targetHeading;

  if (options.directPosition) {
    const dx = targetX - state.x;
    const dz = targetZ - state.z;
    moved = options.explicitDist !== undefined ? options.explicitDist : Math.hypot(dx, dz);
    state.x = targetX;
    state.z = targetZ;
    if (moved > 0.004) {
      desiredHeading = Math.atan2(dx, dz);
    }
  } else if (!frozen) {
    const dx = targetX - state.x;
    const dz = targetZ - state.z;
    const dist = Math.hypot(dx, dz);

    // Teleport safety if resident jumped across town (e.g., reset / interior exit)
    if (dist > 12) {
      state.x = targetX;
      state.z = targetZ;
      state.smoothSpeed = 0;
      state.walkWeight = 0;
      moved = 0;
    } else if (dist > 0.012) {
      // Track target at natural continuous speed with gentle catch-up if slightly behind,
      // clamping strictly to `dist` so there is ZERO overshoot or ice-skating drift.
      const catchUp = dist > 0.65 ? Math.min(1.65, 1 + (dist - 0.65) * 0.75) : 1.0;
      const moveSpeed = Math.max(0.5, options.maxSpeed) * catchUp;
      const step = Math.min(dist, moveSpeed * safeDt);
      state.x += (dx / dist) * step;
      state.z += (dz / dist) * step;
      moved = step;
      if (dist > 0.06) {
        desiredHeading = Math.atan2(dx, dz);
      }
    } else {
      state.x = targetX;
      state.z = targetZ;
    }
  }

  // Smooth shortest-arc turn (never snaps 180° in one frame)
  if (!frozen) {
    state.heading = dampAngle(state.heading, desiredHeading, turnLambda, safeDt);
  }

  // Measure real instantaneous ground speed and damp it smoothly
  const instSpeed = frozen ? 0 : moved / safeDt;
  const speedLambda = instSpeed > state.smoothSpeed ? 14 : 16;
  state.smoothSpeed = expDamp(state.smoothSpeed, instSpeed, speedLambda, safeDt);
  if (state.smoothSpeed < 0.04) state.smoothSpeed = 0;

  // Smoothly blend between idle (0) and full stride (1) based on real speed
  const targetWeight = clampVal(state.smoothSpeed / 1.35, 0, 1);
  state.walkWeight = expDamp(state.walkWeight, targetWeight, targetWeight > state.walkWeight ? 12 : 14, safeDt);
  if (state.walkWeight < 0.005) state.walkWeight = 0;

  // Integrate walk phase strictly from actual ground distance traveled
  if (!frozen && moved > 0 && gravity !== 'zero') {
    const gravityStrideScale = gravity === 'low' ? 0.78 : 1.0;
    state.walkPhase += computeStridePhaseAdvance(moved, HUMANOID_LEG_LENGTH, WALK_SWING_AMPLITUDE) * gravityStrideScale;
  } else if (!frozen && moved > 0 && gravity === 'zero') {
    // Slow dreamy floating kick in zero-G
    state.walkPhase += moved * 1.6;
  }

  // Keep idle phase advancing gently for breathing & talking gestures
  state.idlePhase += safeDt * 2.1;

  const w = state.walkWeight;
  const s = Math.sin(state.walkPhase);
  const swingAmp = WALK_SWING_AMPLITUDE * (0.45 + 0.55 * Math.min(1, state.smoothSpeed / 2.6));
  const leftLegX = s * swingAmp * w;
  const rightLegX = -leftLegX;

  const armSwing = -s * swingAmp * 0.78 * w;
  const talkGesture = Boolean(options.isTalking);
  const talkLeft = -0.52 + Math.sin(state.idlePhase * 2.2) * 0.28;
  const talkRight = -0.38 - Math.sin(state.idlePhase * 2.0 + 0.8) * 0.25;
  const leftArmX = talkGesture ? talkLeft : armSwing;
  const rightArmX = talkGesture ? talkRight : -armSwing;

  // Planted-foot inverse-kinematic vertical hip offset + gentle idle breathing
  const idleBreath = Math.sin(state.idlePhase) * 0.022 * (1 - w);
  let bodyY = computeGroundedHipOffset(leftLegX) * w + idleBreath;
  let bodySwayZ = Math.sin(state.walkPhase) * 0.032 * w;
  let bodyLeanX = 0.075 * w;

  if (gravity === 'zero') {
    bodyY = 1.65 + Math.sin(state.idlePhase * 0.75) * 0.5;
    bodySwayZ = Math.sin(state.idlePhase * 0.55) * 0.14;
    bodyLeanX = 0.12 * w;
  } else if (gravity === 'low') {
    bodyY = 0.26 + Math.abs(Math.sin(state.walkPhase * 0.65)) * 0.42;
    bodyLeanX = 0.06 * w;
  }

  return {
    leftLegX,
    rightLegX,
    leftArmX,
    rightArmX,
    bodyY,
    bodyLeanX,
    bodySwayZ,
  };
}
