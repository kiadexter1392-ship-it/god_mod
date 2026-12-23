import type { User } from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import type { CapturedPhoto, WorldState } from '../world/types';
import { OperationType, db, handleFirestoreError } from './firebase';

const WORLD_DOC_ID = 'main';
const SCHEMA_VERSION = 1;

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

function clampString(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val.trim() : fallback;
  return s.slice(0, maxLen);
}

export function computeWorldSyncHash(world: WorldState): string {
  const residentSig = world.residents
    .map(
      (r) =>
        `${r.id}:${r.mood}:${r.targetLocationId}:${r.memories.length}:${r.chatHistory.length}:${r.believesPlayerIsGod ? 1 : 0}:${r.knowsAiOrSimulation ? 1 : 0}:${r.playerRelation.friendship}:${r.playerRelation.trust}:${r.happiness}:${r.innerThought.slice(0, 24)}`
    )
    .join('|');
  const s = world.settings;
  return [
    world.townName,
    s.day,
    Math.floor(s.timeMinutes / 5),
    s.weather,
    s.season,
    s.gravity,
    s.temperatureC,
    String(s.lightsOn),
    s.timeSpeed,
    s.autoAiEnabled ? 1 : 0,
    s.freezeAllResidents ? 1 : 0,
    world.player.name,
    world.player.job,
    world.player.money ?? 650,
    world.player.inventory?.length ?? 0,
    world.shops?.map((sh) => `${sh.id}:${sh.supply}:${sh.products.map((p) => p.stock).join(',')}`).join(';') ?? '',
    world.playerStall?.map((st) => `${st.id}:${st.price}`).join(',') ?? '',
    world.rumors?.length ?? 0,
    world.groups?.length ?? 0,
    world.logs.length,
    world.recentEvents.length,
    residentSig,
  ].join('~');
}

function buildWorldPayload(ownerId: string, world: WorldState) {
  const safeTimeMinutes = ((world.settings.timeMinutes % 1440) + 1440) % 1440;
  const safeDay = Math.max(1, Math.min(100000, Math.floor(world.settings.day || 1)));
  const safeResidents = world.residents.slice(0, 30).map((r) =>
    stripUndefined({
      ...r,
      innerThought: clampString(r.innerThought, 450),
      lastSpeech: clampString(r.lastSpeech, 500),
      memories: r.memories.slice(-18).map((m) => ({ ...m, text: clampString(m.text, 260) })),
      chatHistory: r.chatHistory.slice(-24).map(({ photoDataUrl: _photo, ...c }) =>
        stripUndefined({ ...c, text: clampString(c.text, 600) })
      ),
    })
  );
  const safeLogs = world.logs.slice(0, 60).map((l) =>
    stripUndefined({
      ...l,
      text: clampString(l.text, 500),
      innerThought: l.innerThought ? clampString(l.innerThought, 360) : undefined,
    })
  );
  const safeRecentEvents = world.recentEvents
    .slice(-10)
    .map((e) => clampString(e, 400))
    .filter(Boolean);

  const safeSettings = stripUndefined({
    day: safeDay,
    timeMinutes: safeTimeMinutes,
    timeSpeed: world.settings.timeSpeed,
    weather: world.settings.weather,
    season: world.settings.season,
    temperatureC: world.settings.temperatureC,
    gravity: world.settings.gravity,
    lightsOn: world.settings.lightsOn,
    autoAiEnabled: world.settings.autoAiEnabled,
    freezeAllResidents: world.settings.freezeAllResidents,
    activeShake: 0,
    activeFlash: 0,
    activeMeteor: 0,
  });

  const safePlayer = stripUndefined({
    name: clampString(world.player.name, 60, 'آرش'),
    job: clampString(world.player.job, 80, 'تازه‌وارد'),
    bio: clampString(world.player.bio, 300),
    shirt: world.player.shirt,
    pants: world.player.pants,
    hair: world.player.hair,
    skin: world.player.skin,
    x: Number.isFinite(world.player.x) ? world.player.x : -1.8,
    z: Number.isFinite(world.player.z) ? world.player.z : 7.1,
    heading: Number.isFinite(world.player.heading) ? world.player.heading : 0.15,
    targetX: null,
    targetZ: null,
    visibleInWorld: Boolean(world.player.visibleInWorld),
    auraHidden: Boolean(world.player.auraHidden),
    money: typeof world.player.money === 'number' && Number.isFinite(world.player.money) ? Math.max(0, Math.round(world.player.money)) : 650,
    inventory: Array.isArray(world.player.inventory)
      ? world.player.inventory.slice(0, 16).map((it) =>
          stripUndefined({
            ...it,
            name: clampString(it.name, 60),
            description: clampString(it.description, 160),
          })
        )
      : [],
  });

  const safeRumors = Array.isArray(world.rumors)
    ? world.rumors.slice(0, 16).map((rm) =>
        stripUndefined({
          ...rm,
          text: clampString(rm.text, 240),
          originName: clampString(rm.originName, 60),
          knownBy: Array.isArray(rm.knownBy) ? rm.knownBy.slice(0, 20) : [],
        })
      )
    : [];
  const safeGroups = Array.isArray(world.groups)
    ? world.groups.slice(0, 10).map((gr) =>
        stripUndefined({
          ...gr,
          name: clampString(gr.name, 60),
          description: clampString(gr.description, 200),
          memberIds: Array.isArray(gr.memberIds) ? gr.memberIds.slice(0, 15) : [],
        })
      )
    : [];
  const safeShops = Array.isArray(world.shops)
    ? world.shops.slice(0, 10).map((sh) =>
        stripUndefined({
          ...sh,
          name: clampString(sh.name, 60),
          ownerName: clampString(sh.ownerName, 60),
          reason: sh.reason ? clampString(sh.reason, 200) : undefined,
          products: Array.isArray(sh.products)
            ? sh.products.slice(0, 12).map((p) =>
                stripUndefined({
                  ...p,
                  name: clampString(p.name, 60),
                  description: clampString(p.description, 160),
                })
              )
            : [],
        })
      )
    : [];
  const safeStall = Array.isArray(world.playerStall)
    ? world.playerStall.slice(0, 16).map((st) =>
        stripUndefined({
          ...st,
          name: clampString(st.name, 60),
          description: clampString(st.description, 160),
        })
      )
    : [];

  return {
    ownerId,
    schemaVersion: SCHEMA_VERSION,
    townName: clampString(world.townName, 60, 'بام‌شهر'),
    day: safeDay,
    timeMinutes: safeTimeMinutes,
    residentCount: safeResidents.length,
    settings: safeSettings,
    player: safePlayer,
    recentEvents: safeRecentEvents,
    residents: safeResidents,
    logs: safeLogs,
    rumors: safeRumors,
    groups: safeGroups,
    shops: safeShops,
    playerStall: safeStall,
  };
}

function docToWorldState(data: Record<string, unknown>): { world: WorldState; updatedAtMs: number } | null {
  if (!data || !Array.isArray(data.residents) || !data.settings || !data.player) {
    return null;
  }
  const updatedRaw = data.updatedAt;
  const updatedAtMs =
    updatedRaw instanceof Timestamp
      ? updatedRaw.toMillis()
      : typeof (updatedRaw as { toMillis?: () => number })?.toMillis === 'function'
        ? (updatedRaw as { toMillis: () => number }).toMillis()
        : 0;

  const world: WorldState = {
    version: 1,
    townName: typeof data.townName === 'string' && data.townName ? data.townName : 'بام‌شهر',
    settings: data.settings as WorldState['settings'],
    player: data.player as WorldState['player'],
    residents: (data.residents as WorldState['residents']).map((r) => ({
      ...r,
      speed: typeof r.speed === 'number' && r.speed < 3.5 ? 3.9 : r.speed,
    })),
    logs: Array.isArray(data.logs) ? (data.logs as WorldState['logs']) : [],
    recentEvents: Array.isArray(data.recentEvents) ? (data.recentEvents as string[]) : [],
    rumors: Array.isArray(data.rumors) ? (data.rumors as WorldState['rumors']) : [],
    groups: Array.isArray(data.groups) ? (data.groups as WorldState['groups']) : [],
    ...(Array.isArray(data.shops) && data.shops.length > 0 ? { shops: data.shops as WorldState['shops'] } : {}),
    ...(Array.isArray(data.playerStall) ? { playerStall: data.playerStall as WorldState['playerStall'] } : {}),
  };
  return { world, updatedAtMs };
}

export async function ensureUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}/private/profile`;
  const ref = doc(db, 'users', user.uid, 'private', 'profile');
  try {
    const snap = await getDoc(ref);
    const displayName = clampString(user.displayName || 'کاربر بام‌شهر', 100, 'کاربر بام‌شهر');
    const email = clampString(user.email || '', 160);
    const photoURL = clampString(user.photoURL || '', 500);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: user.uid,
        displayName,
        email,
        photoURL,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        email,
        photoURL,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveWorldToCloud(user: User, world: WorldState): Promise<number> {
  const path = `users/${user.uid}/worlds/${WORLD_DOC_ID}`;
  const ref = doc(db, 'users', user.uid, 'worlds', WORLD_DOC_ID);
  const payload = buildWorldPayload(user.uid, world);
  try {
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const { ownerId: _ignored, ...mutableFields } = payload;
      await updateDoc(ref, {
        ...mutableFields,
        updatedAt: serverTimestamp(),
      });
    }
    return Date.now();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadWorldFromCloud(
  user: User
): Promise<{ world: WorldState; updatedAtMs: number } | null> {
  const path = `users/${user.uid}/worlds/${WORLD_DOC_ID}`;
  const ref = doc(db, 'users', user.uid, 'worlds', WORLD_DOC_ID);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    return docToWorldState(snap.data() as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribeToCloudWorld(
  user: User,
  onRemoteWorld: (world: WorldState, updatedAtMs: number) => void
): Unsubscribe {
  const path = `users/${user.uid}/worlds/${WORLD_DOC_ID}`;
  const ref = doc(db, 'users', user.uid, 'worlds', WORLD_DOC_ID);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists() || snap.metadata.hasPendingWrites) return;
      const parsed = docToWorldState(snap.data() as Record<string, unknown>);
      if (parsed) {
        onRemoteWorld(parsed.world, parsed.updatedAtMs);
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

function sanitizePhotoId(id: string): string {
  const clean = id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  return clean || `photo-${Date.now()}`;
}

export async function uploadPhotoToCloud(user: User, photo: CapturedPhoto): Promise<void> {
  const safeId = sanitizePhotoId(photo.id);
  const path = `users/${user.uid}/worlds/${WORLD_DOC_ID}/photos/${safeId}`;
  const ref = doc(db, 'users', user.uid, 'worlds', WORLD_DOC_ID, 'photos', safeId);
  if (!photo.dataUrl || photo.dataUrl.length > 179000) return;
  try {
    await setDoc(ref, {
      ownerId: user.uid,
      caption: clampString(photo.caption, 200, 'عکس بام‌شهر'),
      photographerId: clampString(photo.photographerId, 80, 'resident'),
      photographerName: clampString(photo.photographerName, 80, 'ساکن شهر'),
      locationName: clampString(photo.locationName, 80, 'بام‌شهر'),
      dataUrl: photo.dataUrl,
      day: Math.max(1, Math.min(100000, Math.floor(photo.day || 1))),
      timeMinutes: ((photo.timeMinutes % 1440) + 1440) % 1440,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadPhotosFromCloud(user: User): Promise<CapturedPhoto[]> {
  const path = `users/${user.uid}/worlds/${WORLD_DOC_ID}/photos`;
  try {
    const q = query(
      collection(db, 'users', user.uid, 'worlds', WORLD_DOC_ID, 'photos'),
      where('ownerId', '==', user.uid),
      limit(24)
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        dataUrl: String(data.dataUrl ?? ''),
        caption: String(data.caption ?? 'عکس بام‌شهر'),
        photographerId: String(data.photographerId ?? 'resident'),
        photographerName: String(data.photographerName ?? 'ساکن شهر'),
        locationName: String(data.locationName ?? 'بام‌شهر'),
        day: Number(data.day ?? 1),
        timeMinutes: Number(data.timeMinutes ?? 570),
      };
    });
    return items.sort((a, b) => (b.day * 1440 + b.timeMinutes) - (a.day * 1440 + a.timeMinutes));
  } catch {
    return [];
  }
}

export async function deletePhotoFromCloud(user: User, photoId: string): Promise<void> {
  const safeId = sanitizePhotoId(photoId);
  const path = `users/${user.uid}/worlds/${WORLD_DOC_ID}/photos/${safeId}`;
  const ref = doc(db, 'users', user.uid, 'worlds', WORLD_DOC_ID, 'photos', safeId);
  try {
    await deleteDoc(ref);
  } catch {
    // Non-fatal delete if already removed
  }
}
