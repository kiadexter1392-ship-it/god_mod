import { WORLD_RADIUS, getLocationById } from './config.ts';
import { dampAngle } from './locomotion.ts';
import type {
  CapturedPhoto,
  InventoryItem,
  LocationId,
  MemoryItem,
  Resident,
  ResidentGoal,
  ResidentRelationEdge,
  SocialGroup,
  SocialRumor,
  WorldLogEntry,
  WorldSettings,
  WorldState,
} from './types.ts';

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function formatWorldClock(timeMinutes: number): string {
  const normalized = ((Math.floor(timeMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function getTimeOfDayLabel(timeMinutes: number): string {
  const h = ((Math.floor(timeMinutes) % 1440) + 1440) % 1440 / 60;
  if (h >= 5 && h < 7.5) return 'سپیده‌دم';
  if (h >= 7.5 && h < 12) return 'صبح';
  if (h >= 12 && h < 16) return 'ظهر';
  if (h >= 16 && h < 18.5) return 'عصر';
  if (h >= 18.5 && h < 20.5) return 'غروب';
  return 'شب';
}

export function advanceWorldClock(
  settings: WorldSettings,
  dtSeconds: number
): WorldSettings {
  if (settings.timeSpeed <= 0 || dtSeconds <= 0) {
    return settings;
  }
  // 1x = ~1.4 in-game minutes per real second (lively flowing day)
  const deltaMinutes = dtSeconds * 1.4 * settings.timeSpeed;
  let nextMinutes = settings.timeMinutes + deltaMinutes;
  let nextDay = settings.day;
  while (nextMinutes >= 1440) {
    nextMinutes -= 1440;
    nextDay += 1;
  }
  return {
    ...settings,
    day: nextDay,
    timeMinutes: nextMinutes,
    activeShake: Math.max(0, settings.activeShake - dtSeconds * 1.4),
    activeFlash: Math.max(0, settings.activeFlash - dtSeconds * 2.2),
    activeMeteor: Math.max(0, settings.activeMeteor - dtSeconds * 0.6),
  };
}

export function isNightTime(settings: WorldSettings): boolean {
  if (settings.lightsOn === true) return true;
  if (settings.lightsOn === false) return false;
  const h = ((settings.timeMinutes % 1440) + 1440) % 1440 / 60;
  return h >= 18.5 || h < 6.2;
}

export function distance2D(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(bx - ax, bz - az);
}

export function findNearestResident(
  residents: Resident[],
  x: number,
  z: number,
  maxDistance = 6.5
): Resident | null {
  let best: Resident | null = null;
  let bestDist = maxDistance;
  for (const r of residents) {
    const d = distance2D(x, z, r.x, r.z);
    if (d <= bestDist) {
      bestDist = d;
      best = r;
    }
  }
  return best;
}

export function stepResidentMovement(
  resident: Resident,
  dtSeconds: number,
  frozen: boolean,
  gravity: WorldSettings['gravity'],
  options?: {
    holdPosition?: boolean;
    customTarget?: { x: number; z: number; stopRadius?: number };
    speedScale?: number;
  }
): Resident {
  const nextSpeechTimer = Math.max(0, resident.speechTimer - dtSeconds);
  if (frozen || dtSeconds <= 0 || options?.holdPosition) {
    return nextSpeechTimer === resident.speechTimer
      ? resident
      : { ...resident, speechTimer: nextSpeechTimer };
  }

  const target = getLocationById(resident.targetLocationId);
  const tx = options?.customTarget ? options.customTarget.x : target.x;
  const tz = options?.customTarget ? options.customTarget.z : target.z;
  const stopRadius = options?.customTarget?.stopRadius ?? Math.max(1.8, target.radius * 0.45);
  const dx = tx - resident.x;
  const dz = tz - resident.z;
  const dist = Math.hypot(dx, dz);

  if (dist > stopRadius) {
    const gravitySpeedFactor = gravity === 'zero' ? 0.65 : gravity === 'low' ? 0.85 : 1.0;
    const speedScale = options?.speedScale ?? 1.0;
    const step = Math.min(dist, resident.speed * gravitySpeedFactor * speedScale * dtSeconds);
    const nx = dx / dist;
    const nz = dz / dist;
    const x = clamp(resident.x + nx * step, -WORLD_RADIUS + 4, WORLD_RADIUS - 4);
    const z = clamp(resident.z + nz * step, -WORLD_RADIUS + 4, WORLD_RADIUS - 4);
    const desiredHeading = Math.atan2(nx, nz);
    const heading = dampAngle(resident.heading, desiredHeading, 10, dtSeconds);
    return {
      ...resident,
      x,
      z,
      heading,
      speechTimer: nextSpeechTimer,
    };
  }

  return {
    ...resident,
    currentLocationId: options?.customTarget ? resident.currentLocationId : resident.targetLocationId,
    speechTimer: nextSpeechTimer,
  };
}

export function isResidentAtTarget(resident: Resident): boolean {
  const target = getLocationById(resident.targetLocationId);
  const dx = target.x - resident.x;
  const dz = target.z - resident.z;
  return Math.hypot(dx, dz) <= Math.max(1.9, target.radius * 0.48);
}

export function pickNextAutonomousDestination(
  resident: Resident,
  allResidents: Resident[],
  timeMinutes: number,
  rng: () => number = Math.random
): LocationId {
  const hour = (((timeMinutes % 1440) + 1440) % 1440) / 60;
  // Late night: head home to rest
  if (hour >= 22 || hour < 6) {
    const candidates: LocationId[] = [resident.homeId, resident.homeId, resident.homeId, 'plaza', 'park'];
    return candidates[Math.floor(rng() * candidates.length)];
  }

  // Respect active real-world goal instead of wandering aimlessly
  if (
    resident.activeGoal &&
    resident.activeGoal.status !== 'done' &&
    resident.activeGoal.destinationId
  ) {
    return resident.activeGoal.destinationId;
  }

  let candidates: LocationId[];
  if (hour >= 6 && hour < 11.5) {
    candidates = ['cafe', 'bakery', 'market', 'plaza', 'park', 'library'];
  } else if (hour >= 11.5 && hour < 16.5) {
    candidates = ['plaza', 'clinic', 'library', 'market', 'cafe', 'bakery'];
  } else {
    candidates = ['park', 'cafe', 'plaza', 'market', 'bakery', resident.homeId];
  }

  const socialSpots = allResidents
    .filter((other) => other.id !== resident.id && other.targetLocationId !== resident.currentLocationId)
    .map((other) => other.targetLocationId);
  if (socialSpots.length > 0 && rng() < 0.35) {
    const pickedSocial = socialSpots[Math.floor(rng() * socialSpots.length)];
    if (pickedSocial) return pickedSocial;
  }

  const varied = candidates.filter((loc) => loc !== resident.currentLocationId);
  const pool = varied.length > 0 ? varied : candidates;
  return pool[Math.floor(rng() * pool.length)];
}

export function addInventoryItem(
  inventory: InventoryItem[] | undefined,
  item: Omit<InventoryItem, 'id'>,
  maxItems = 24
): InventoryItem[] {
  const list = Array.isArray(inventory) ? inventory : [];
  const next: InventoryItem = {
    ...item,
    id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: item.name.trim().slice(0, 60),
    description: item.description.trim().slice(0, 180),
  };
  return [next, ...list].slice(0, maxItems);
}

export function addCapturedPhoto(
  photos: CapturedPhoto[] | undefined,
  photo: Omit<CapturedPhoto, 'id'> & { id?: string },
  maxItems = 12
): CapturedPhoto[] {
  const list = Array.isArray(photos) ? photos : [];
  const next: CapturedPhoto = {
    ...photo,
    id: photo.id?.trim() || `photo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    caption: photo.caption.trim().slice(0, 160),
  };
  return [next, ...list].slice(0, maxItems);
}

export function applyGoalUpdate(
  current: ResidentGoal | undefined,
  patch: Partial<ResidentGoal> | undefined,
  fallbackLocation: LocationId
): ResidentGoal | undefined {
  if (!patch) return current;
  const title = patch.title?.trim() || current?.title || '';
  if (!title) return current;
  const progress = clamp(Math.round(patch.progress ?? current?.progress ?? 0), 0, 100);
  const status: ResidentGoal['status'] =
    patch.status ?? (progress >= 100 ? 'done' : current?.status ?? 'active');
  return {
    title: title.slice(0, 120),
    reason: (patch.reason?.trim() || current?.reason || '').slice(0, 200),
    destinationId: patch.destinationId ?? current?.destinationId ?? fallbackLocation,
    progress,
    status,
  };
}

export function removeInventoryItem(
  inventory: InventoryItem[] | undefined,
  itemId: string
): InventoryItem[] {
  if (!Array.isArray(inventory)) return [];
  return inventory.filter((item) => item.id !== itemId);
}

export function computeRelationStance(score: number): NonNullable<ResidentRelationEdge['stance']> {
  if (score >= 70) return 'ally';
  if (score >= 45) return 'friend';
  if (score <= 22) return 'rival';
  return 'neutral';
}

export function updateRelationEdge(
  existing: ResidentRelationEdge | undefined,
  scoreDelta: number,
  note?: string,
  trustDelta = 0,
  suspicionDelta = 0
): ResidentRelationEdge {
  const nextScore = clamp(Math.round((existing?.score ?? 45) + scoreDelta), -100, 100);
  const nextTrust = clamp(Math.round((existing?.trust ?? 50) + trustDelta), 0, 100);
  const nextSuspicion = clamp(Math.round((existing?.suspicion ?? 0) + suspicionDelta), 0, 100);
  return {
    score: nextScore,
    trust: nextTrust,
    suspicion: nextSuspicion,
    stance: computeRelationStance(nextScore),
    note: (note?.trim() || existing?.note || 'آشنای همشهری').slice(0, 180),
  };
}

export function addOrMergeRumor(
  rumors: SocialRumor[] | undefined,
  input: {
    text: string;
    originName: string;
    kind: SocialRumor['kind'];
    credibility?: number;
    intensity?: number;
    knownBy: string[];
    day: number;
    timeMinutes: number;
  },
  maxItems = 14
): SocialRumor[] {
  const cleanText = input.text.trim().slice(0, 240);
  if (!cleanText) return Array.isArray(rumors) ? rumors : [];
  const list = Array.isArray(rumors) ? [...rumors] : [];
  const norm = cleanText.replace(/\s+/g, ' ');
  const existingIdx = list.findIndex((r) => {
    const rNorm = r.text.replace(/\s+/g, ' ');
    return rNorm === norm || (norm.length > 18 && rNorm.includes(norm.slice(0, 18)));
  });
  if (existingIdx >= 0) {
    const ex = list[existingIdx];
    const mergedKnown = Array.from(new Set([...ex.knownBy, ...input.knownBy]));
    list[existingIdx] = {
      ...ex,
      credibility: clamp(Math.round((ex.credibility + (input.credibility ?? ex.credibility)) / 2 + 4), 0, 100),
      intensity: Math.max(ex.intensity, input.intensity ?? ex.intensity),
      knownBy: mergedKnown,
    };
    return list;
  }
  const created: SocialRumor = {
    id: `rumor-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    text: cleanText,
    originName: input.originName.trim().slice(0, 60),
    kind: input.kind,
    credibility: clamp(Math.round(input.credibility ?? 65), 0, 100),
    intensity: clamp(Math.round(input.intensity ?? 5), 1, 10),
    knownBy: Array.from(new Set(input.knownBy)),
    day: input.day,
    timeMinutes: input.timeMinutes,
  };
  return [created, ...list].slice(0, maxItems);
}

export function spreadRumorBetween(
  rumors: SocialRumor[] | undefined,
  rumorId: string,
  listenerId: string
): SocialRumor[] {
  if (!Array.isArray(rumors)) return [];
  return rumors.map((r) => {
    if (r.id !== rumorId) return r;
    if (r.knownBy.includes(listenerId)) return r;
    return {
      ...r,
      knownBy: [...r.knownBy, listenerId],
      credibility: clamp(r.credibility + 2, 0, 100),
    };
  });
}

export function upsertSocialGroup(
  groups: SocialGroup[] | undefined,
  update: {
    name: string;
    description: string;
    mood: SocialGroup['mood'];
    memberIds: string[];
    day: number;
  },
  maxItems = 8
): SocialGroup[] {
  const cleanName = update.name.trim().slice(0, 60);
  if (!cleanName || update.memberIds.length < 2) return Array.isArray(groups) ? groups : [];
  const list = Array.isArray(groups) ? [...groups] : [];
  const idx = list.findIndex((g) => g.name.trim() === cleanName);
  const uniqueMembers = Array.from(new Set(update.memberIds)).slice(0, 12);
  if (idx >= 0) {
    const ex = list[idx];
    list[idx] = {
      ...ex,
      description: (update.description.trim() || ex.description).slice(0, 200),
      mood: update.mood,
      memberIds: Array.from(new Set([...ex.memberIds, ...uniqueMembers])).slice(0, 12),
    };
    return list;
  }
  const created: SocialGroup = {
    id: `group-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    description: update.description.trim().slice(0, 200),
    mood: update.mood,
    memberIds: uniqueMembers,
    createdDay: update.day,
  };
  return [created, ...list].slice(0, maxItems);
}

export function createMemoryItem(
  text: string,
  day: number,
  timeMinutes: number,
  source: MemoryItem['source'],
  importance = 6
): MemoryItem {
  return {
    id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    text: text.trim().slice(0, 260),
    day,
    timeMinutes,
    source,
    importance: clamp(Math.round(importance), 1, 10),
  };
}

export function pushMemory(memories: MemoryItem[], item: MemoryItem, maxItems = 18): MemoryItem[] {
  if (!item.text) return memories;
  const filtered = memories.filter((m) => m.text !== item.text);
  return [...filtered, item].slice(-maxItems);
}

export function appendLog(logs: WorldLogEntry[], entry: Omit<WorldLogEntry, 'id'>, maxItems = 80): WorldLogEntry[] {
  const full: WorldLogEntry = {
    ...entry,
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  };
  return [full, ...logs].slice(0, maxItems);
}

export function applyRelationshipDelta(
  resident: Resident,
  deltas: {
    happinessDelta?: number;
    trustDelta?: number;
    friendshipDelta?: number;
    fearDelta?: number;
    suspicionDelta?: number;
    energyDelta?: number;
    believesPlayerIsGod?: boolean;
    knowsAiOrSimulation?: boolean;
    relationSummary?: string;
    mood?: string;
    actionLabel?: string;
    destinationId?: LocationId;
  }
): Resident {
  return {
    ...resident,
    happiness: clamp(resident.happiness + (deltas.happinessDelta ?? 0), 0, 100),
    energy: clamp(resident.energy + (deltas.energyDelta ?? 0), 0, 100),
    mood: deltas.mood?.trim() || resident.mood,
    actionLabel: deltas.actionLabel?.trim() || resident.actionLabel,
    targetLocationId: deltas.destinationId ?? resident.targetLocationId,
    believesPlayerIsGod:
      deltas.believesPlayerIsGod !== undefined
        ? deltas.believesPlayerIsGod
        : resident.believesPlayerIsGod,
    knowsAiOrSimulation:
      deltas.knowsAiOrSimulation !== undefined
        ? deltas.knowsAiOrSimulation
        : resident.knowsAiOrSimulation,
    playerRelation: {
      trust: clamp(resident.playerRelation.trust + (deltas.trustDelta ?? 0), 0, 100),
      friendship: clamp(resident.playerRelation.friendship + (deltas.friendshipDelta ?? 0), 0, 100),
      fear: clamp(resident.playerRelation.fear + (deltas.fearDelta ?? 0), 0, 100),
      suspicion: clamp(resident.playerRelation.suspicion + (deltas.suspicionDelta ?? 0), 0, 100),
      summary: deltas.relationSummary?.trim() || resident.playerRelation.summary,
    },
  };
}

export function wipeGodAwareness(resident: Resident, day: number, timeMinutes: number): Resident {
  const cleanedMemories = resident.memories.filter(
    (m) => m.source !== 'god' && !/خدا|شبیه‌ساز|هوش مصنوعی|معجزه|قدرت الهی/.test(m.text)
  );
  return {
    ...resident,
    believesPlayerIsGod: false,
    knowsAiOrSimulation: false,
    beliefAboutReality: 'یک انسان واقعی که در شهری آرام به نام بام‌شهر زندگی می‌کند.',
    playerRelation: {
      ...resident.playerRelation,
      fear: Math.min(resident.playerRelation.fear, 5),
      suspicion: 0,
      summary: 'شما را یک دوست و همسایه کاملاً عادی می‌بیند.',
    },
    memories: pushMemory(
      cleanedMemories,
      createMemoryItem('احساس می‌کنم امروز هوا صاف است و همه چیز آرام و عادی به نظر می‌رسد.', day, timeMinutes, 'life', 3)
    ),
  };
}

export function serializeWorld(world: WorldState): string {
  return JSON.stringify(world);
}

export function deserializeWorld(raw: string | null): WorldState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as WorldState;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.residents) || !parsed.settings || !parsed.player) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function formatBeliefLabel(resident: Resident): string {
  if (resident.believesPlayerIsGod && resident.knowsAiOrSimulation) {
    return 'می‌داند شما خالق و او هوش مصنوعی است';
  }
  if (resident.believesPlayerIsGod) {
    return 'باور دارد شما خدا هستید';
  }
  if (resident.playerRelation.suspicion >= 55) {
    return 'شدیداً به شما مشکوک است';
  }
  if (resident.playerRelation.suspicion >= 25) {
    return 'کمی مشکوک شده';
  }
  if (resident.playerRelation.friendship >= 75) {
    return 'دوست صمیمی شما';
  }
  if (resident.playerRelation.friendship >= 45) {
    return 'آشنای خوش‌برخورد';
  }
  return 'شما را یک انسان عادی می‌داند';
}
