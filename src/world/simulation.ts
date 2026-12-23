import { WORLD_RADIUS, getLocationById } from './config.ts';
import type {
  LocationId,
  MemoryItem,
  Resident,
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
  gravity: WorldSettings['gravity']
): Resident {
  const nextSpeechTimer = Math.max(0, resident.speechTimer - dtSeconds);
  if (frozen || dtSeconds <= 0) {
    return nextSpeechTimer === resident.speechTimer
      ? resident
      : { ...resident, speechTimer: nextSpeechTimer };
  }

  const target = getLocationById(resident.targetLocationId);
  const dx = target.x - resident.x;
  const dz = target.z - resident.z;
  const dist = Math.hypot(dx, dz);

  // If far from target, gently stroll toward it (with slight offset around center)
  if (dist > Math.max(1.8, target.radius * 0.45)) {
    const gravitySpeedFactor = gravity === 'zero' ? 0.65 : gravity === 'low' ? 0.85 : 1.0;
    const step = Math.min(dist, resident.speed * gravitySpeedFactor * dtSeconds);
    const nx = dx / dist;
    const nz = dz / dist;
    const x = clamp(resident.x + nx * step, -WORLD_RADIUS + 4, WORLD_RADIUS - 4);
    const z = clamp(resident.z + nz * step, -WORLD_RADIUS + 4, WORLD_RADIUS - 4);
    const heading = Math.atan2(nx, nz);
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
    currentLocationId: resident.targetLocationId,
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
  let candidates: LocationId[];

  if (hour >= 22 || hour < 6) {
    // Late night: mostly return home, occasionally stroll plaza or park
    candidates = [resident.homeId, resident.homeId, resident.homeId, 'plaza', 'park'];
  } else if (hour >= 6 && hour < 11.5) {
    // Morning: lively cafes, bakery, market, and plaza
    candidates = ['cafe', 'bakery', 'market', 'plaza', 'park', 'library'];
  } else if (hour >= 11.5 && hour < 16.5) {
    // Midday: town plaza, clinic, library, market, cafe
    candidates = ['plaza', 'clinic', 'library', 'market', 'cafe', 'bakery'];
  } else {
    // Afternoon & evening: park, cafe, plaza, market, and heading home
    candidates = ['park', 'cafe', 'plaza', 'market', 'bakery', resident.homeId];
  }

  // Slight social bias: add locations where other residents currently hang out
  const socialSpots = allResidents
    .filter((other) => other.id !== resident.id && other.targetLocationId !== resident.currentLocationId)
    .map((other) => other.targetLocationId);
  if (hour >= 6 && hour < 22 && socialSpots.length > 0 && rng() < 0.35) {
    const pickedSocial = socialSpots[Math.floor(rng() * socialSpots.length)];
    if (pickedSocial) return pickedSocial;
  }

  const varied = candidates.filter((loc) => loc !== resident.currentLocationId);
  const pool = varied.length > 0 ? varied : candidates;
  return pool[Math.floor(rng() * pool.length)];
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
