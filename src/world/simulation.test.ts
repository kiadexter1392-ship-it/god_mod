import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialWorldState, getLocationById } from './config.ts';
import {
  advanceWorldClock,
  applyRelationshipDelta,
  deserializeWorld,
  formatBeliefLabel,
  formatWorldClock,
  isResidentAtTarget,
  pickNextAutonomousDestination,
  serializeWorld,
  stepResidentMovement,
  wipeGodAwareness,
} from './simulation.ts';

test('initial residents believe they are real humans and do not know the player is God', () => {
  const world = createInitialWorldState();
  assert.ok(world.residents.length >= 6);
  for (const r of world.residents) {
    assert.equal(r.believesPlayerIsGod, false);
    assert.equal(r.knowsAiOrSimulation, false);
    assert.ok(r.innerThought.length > 0);
  }
});

test('world clock wraps past midnight and increments day', () => {
  const world = createInitialWorldState();
  const late = { ...world.settings, timeMinutes: 1439, timeSpeed: 2 as const, day: 1 };
  const next = advanceWorldClock(late, 4);
  assert.equal(next.day, 2);
  assert.ok(next.timeMinutes >= 9 && next.timeMinutes < 12);
  assert.equal(formatWorldClock(65), '01:05');
});

test('resident walks smoothly toward target location and stops when frozen', () => {
  const world = createInitialWorldState();
  const sara = { ...world.residents[0], targetLocationId: 'park' as const };
  const park = getLocationById('park');
  const startDist = Math.hypot(park.x - sara.x, park.z - sara.z);

  const frozen = stepResidentMovement(sara, 2, true, 'normal');
  assert.equal(frozen.x, sara.x);
  assert.equal(frozen.z, sara.z);

  const moved = stepResidentMovement(sara, 2, false, 'normal');
  const endDist = Math.hypot(park.x - moved.x, park.z - moved.z);
  assert.ok(endDist < startDist);
});

test('relationship deltas clamp values between 0 and 100 and update god belief', () => {
  const world = createInitialWorldState();
  const amir = world.residents[1];
  const updated = applyRelationshipDelta(amir, {
    friendshipDelta: 200,
    trustDelta: -100,
    suspicionDelta: 60,
    believesPlayerIsGod: true,
  });
  assert.equal(updated.playerRelation.friendship, 100);
  assert.equal(updated.playerRelation.trust, 0);
  assert.equal(updated.playerRelation.suspicion, 60);
  assert.equal(updated.believesPlayerIsGod, true);
  assert.equal(formatBeliefLabel(updated), 'باور دارد شما خدا هستید');
});

test('wipeGodAwareness removes god memories and restores ordinary human belief', () => {
  const world = createInitialWorldState();
  const parisa = {
    ...world.residents[4],
    believesPlayerIsGod: true,
    knowsAiOrSimulation: true,
    playerRelation: { ...world.residents[4].playerRelation, fear: 80, suspicion: 95 },
    memories: [
      { id: '1', text: 'سارا قهوه آورد.', day: 1, timeMinutes: 500, source: 'life' as const, importance: 4 },
      { id: '2', text: 'او به من گفت که خدا است!', day: 1, timeMinutes: 600, source: 'god' as const, importance: 10 },
    ],
  };
  const wiped = wipeGodAwareness(parisa, 1, 610);
  assert.equal(wiped.believesPlayerIsGod, false);
  assert.equal(wiped.knowsAiOrSimulation, false);
  assert.equal(wiped.playerRelation.suspicion, 0);
  assert.ok(wiped.memories.every((m) => !m.text.includes('خدا')));
});

test('world serialization round-trips safely and rejects corrupt json', () => {
  const world = createInitialWorldState();
  const raw = serializeWorld(world);
  const restored = deserializeWorld(raw);
  assert.ok(restored);
  assert.equal(restored.townName, 'بام‌شهر');
  assert.equal(restored.residents.length, world.residents.length);
  assert.equal(deserializeWorld('{broken'), null);
});

test('pickNextAutonomousDestination keeps residents roaming and sends them home late at night', () => {
  const world = createInitialWorldState();
  const sara = world.residents[0];
  const dayPick = pickNextAutonomousDestination(sara, world.residents, 10 * 60, () => 0.1);
  assert.notEqual(dayPick, sara.currentLocationId);

  const nightPick = pickNextAutonomousDestination(
    { ...sara, currentLocationId: 'plaza', targetLocationId: 'plaza' },
    world.residents,
    23.5 * 60,
    () => 0.05
  );
  assert.equal(nightPick, sara.homeId);

  assert.equal(isResidentAtTarget({ ...sara, x: -13, z: -8, targetLocationId: 'cafe' }), true);
  assert.equal(isResidentAtTarget({ ...sara, x: 0, z: 20, targetLocationId: 'cafe' }), false);
});

test('advanceWorldClock progresses briskly at 1x speed', () => {
  const world = createInitialWorldState();
  const start = { ...world.settings, timeMinutes: 600, timeSpeed: 1 as const };
  const next = advanceWorldClock(start, 10);
  assert.ok(next.timeMinutes >= 613 && next.timeMinutes <= 615);
});

