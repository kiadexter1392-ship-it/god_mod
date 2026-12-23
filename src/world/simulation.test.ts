import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialWorldState, getLocationById } from './config.ts';
import {
  addCapturedPhoto,
  addInventoryItem,
  addOrMergeRumor,
  advanceWorldClock,
  applyGoalUpdate,
  applyRelationshipDelta,
  computeRelationStance,
  deserializeWorld,
  formatBeliefLabel,
  formatWorldClock,
  isResidentAtTarget,
  pickNextAutonomousDestination,
  removeInventoryItem,
  serializeWorld,
  spreadRumorBetween,
  stepResidentMovement,
  updateRelationEdge,
  upsertSocialGroup,
  wipeGodAwareness,
} from './simulation.ts';

test('initial residents believe they are real humans and do not know the player is God', () => {
  const world = createInitialWorldState();
  assert.ok(world.residents.length >= 6);
  for (const r of world.residents) {
    assert.equal(r.believesPlayerIsGod, false);
    assert.equal(r.knowsAiOrSimulation, false);
    assert.ok(r.innerThought.length > 0);
    assert.ok(r.activeGoal && r.activeGoal.title.length > 0);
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

test('resident walks smoothly toward target location and stops when frozen or holding', () => {
  const world = createInitialWorldState();
  const sara = { ...world.residents[0], targetLocationId: 'park' as const };
  const park = getLocationById('park');
  const startDist = Math.hypot(park.x - sara.x, park.z - sara.z);

  const frozen = stepResidentMovement(sara, 2, true, 'normal');
  assert.equal(frozen.x, sara.x);
  assert.equal(frozen.z, sara.z);

  const held = stepResidentMovement(sara, 2, false, 'normal', { holdPosition: true });
  assert.equal(held.x, sara.x);
  assert.equal(held.z, sara.z);

  const moved = stepResidentMovement(sara, 2, false, 'normal');
  const endDist = Math.hypot(park.x - moved.x, park.z - moved.z);
  assert.ok(endDist < startDist);

  const customMoved = stepResidentMovement(sara, 1, false, 'normal', {
    customTarget: { x: sara.x + 10, z: sara.z, stopRadius: 1 },
    speedScale: 1.5,
  });
  assert.ok(customMoved.x > sara.x);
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

test('pickNextAutonomousDestination honors activeGoal and sends residents home late at night', () => {
  const world = createInitialWorldState();
  const sara = world.residents[0];

  const goalPick = pickNextAutonomousDestination(
    { ...sara, activeGoal: { title: 'دم کردن قهوه', reason: 'سفارش مشتری', destinationId: 'cafe', progress: 40, status: 'active' } },
    world.residents,
    10 * 60,
    () => 0.1
  );
  assert.equal(goalPick, 'cafe');

  const noGoalPick = pickNextAutonomousDestination(
    { ...sara, activeGoal: undefined },
    world.residents,
    10 * 60,
    () => 0.1
  );
  assert.notEqual(noGoalPick, sara.currentLocationId);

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

test('inventory, captured photos, and goal updates enforce bounds and completion status', () => {
  const inv = addInventoryItem([], {
    name: 'اسپرسو داغ',
    kind: 'drink',
    fromName: 'سارا',
    description: 'قهوه تازه از کافه',
    day: 1,
    timeMinutes: 600,
  });
  assert.equal(inv.length, 1);
  assert.equal(inv[0].name, 'اسپرسو داغ');

  const photos = addCapturedPhoto([], {
    photographerId: 'kian',
    photographerName: 'کیان',
    caption: 'عکس یادگاری کنار آب‌نما',
    locationName: 'میدان مرکزی',
    dataUrl: 'data:image/jpeg;base64,abc',
    day: 1,
    timeMinutes: 620,
  });
  assert.equal(photos.length, 1);
  assert.equal(photos[0].photographerName, 'کیان');

  const doneGoal = applyGoalUpdate(
    { title: 'عکاسی از میدان', reason: 'پروژه شهری', destinationId: 'plaza', progress: 80, status: 'active' },
    { progress: 120 },
    'plaza'
  );
  assert.equal(doneGoal?.progress, 100);
  assert.equal(doneGoal?.status, 'done');
});

test('advanceWorldClock progresses briskly at 1x speed', () => {
  const world = createInitialWorldState();
  const start = { ...world.settings, timeMinutes: 600, timeSpeed: 1 as const };
  const next = advanceWorldClock(start, 10);
  assert.ok(next.timeMinutes >= 613 && next.timeMinutes <= 615);
});

test('removeInventoryItem removes only the target item', () => {
  const inv1 = addInventoryItem([], {
    name: 'نان سنگک',
    kind: 'food',
    fromName: 'امیر',
    description: 'نان گرم',
    day: 1,
    timeMinutes: 500,
  });
  const inv2 = addInventoryItem(inv1, {
    name: 'دفترچه یادداشت',
    kind: 'item',
    fromName: 'سارا',
    description: 'دفترچه قدیمی',
    day: 1,
    timeMinutes: 510,
  });
  assert.equal(inv2.length, 2);
  const removed = removeInventoryItem(inv2, inv1[0].id);
  assert.equal(removed.length, 1);
  assert.equal(removed[0].name, 'دفترچه یادداشت');
});

test('social relation edges compute stances and clamp trust and suspicion', () => {
  assert.equal(computeRelationStance(80), 'ally');
  assert.equal(computeRelationStance(55), 'friend');
  assert.equal(computeRelationStance(35), 'neutral');
  assert.equal(computeRelationStance(10), 'rival');

  const rivalEdge = updateRelationEdge({ score: 30, note: 'آشنا' }, -20, 'بحث در میدان', -15, 25);
  assert.equal(rivalEdge.score, 10);
  assert.equal(rivalEdge.stance, 'rival');
  assert.equal(rivalEdge.trust, 35);
  assert.equal(rivalEdge.suspicion, 25);

  const allyEdge = updateRelationEdge(rivalEdge, 70, 'آشتی کردند', 100, -50);
  assert.equal(allyEdge.score, 80);
  assert.equal(allyEdge.stance, 'ally');
  assert.equal(allyEdge.trust, 100);
  assert.equal(allyEdge.suspicion, 0);
});

test('rumors deduplicate, merge knownBy, spread to listeners, and groups upsert cleanly', () => {
  const list1 = addOrMergeRumor([], {
    text: 'دیشب نور عجیبی بالای فواره میدان اصلی دیده شد.',
    originName: 'سارا',
    kind: 'miracle',
    credibility: 60,
    intensity: 7,
    knownBy: ['sara'],
    day: 1,
    timeMinutes: 600,
  });
  assert.equal(list1.length, 1);

  const list2 = addOrMergeRumor(list1, {
    text: 'دیشب نور عجیبی بالای فواره میدان اصلی دیده شد!',
    originName: 'کیان',
    kind: 'miracle',
    credibility: 80,
    knownBy: ['kian'],
    day: 1,
    timeMinutes: 615,
  });
  assert.equal(list2.length, 1);
  assert.deepEqual(list2[0].knownBy, ['sara', 'kian']);
  assert.ok(list2[0].credibility > 70);

  const spread = spreadRumorBetween(list2, list2[0].id, 'parisa');
  assert.ok(spread[0].knownBy.includes('parisa'));

  const g1 = upsertSocialGroup([], {
    name: 'حلقه شب‌نشینی',
    description: 'دورهمی کنار پارک',
    mood: 'friendly',
    memberIds: ['sara', 'parisa'],
    day: 1,
  });
  assert.equal(g1.length, 1);
  const g2 = upsertSocialGroup(g1, {
    name: 'حلقه شب‌نشینی',
    description: 'گسترش حلقه',
    mood: 'secret',
    memberIds: ['parisa', 'kian'],
    day: 2,
  });
  assert.equal(g2.length, 1);
  assert.equal(g2[0].mood, 'secret');
  assert.deepEqual(g2[0].memberIds, ['sara', 'parisa', 'kian']);
});


