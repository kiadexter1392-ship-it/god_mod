import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  Backpack,
  Camera,
  DoorOpen,
  Eye,
  LogOut,
  Mic,
  Network,
  Store,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { BagAndAlbumModal } from './components/BagAndAlbumModal';
import { CloudSyncButton, type SyncStatus } from './components/CloudSyncButton';
import { CoopModal, type CoopChatMessage } from './components/CoopModal';
import { GodPanel, type PanelTab } from './components/GodPanel';
import { MarketModal } from './components/MarketModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ResidentDrawer } from './components/ResidentDrawer';
import { VirtualJoystick } from './components/VirtualJoystick';
import { WorldLabelsOverlay } from './components/WorldLabelsOverlay';
import {
  computeWorldSyncHash,
  deletePhotoFromCloud,
  ensureUserProfile,
  loadPhotosFromCloud,
  loadWorldFromCloud,
  saveWorldToCloud,
  subscribeToCloudWorld,
  uploadPhotoToCloud,
} from './lib/cloudSync';
import { auth, googleProvider } from './lib/firebase';
import {
  SEASON_LABELS,
  WEATHER_LABELS,
  WORLD_LOCATIONS,
  WORLD_STORAGE_KEY,
  createInitialWorldState,
  getLocationById,
} from './world/config';
import {
  broadcastWorldEvent,
  checkServerHealth,
  generateNewResident,
  giveItemToResident,
  runAutonomousTick,
  sendChatToResident,
} from './world/api';
import { TownAudioEngine } from './world/audio';
import {
  DEFAULT_PLAYER_MONEY,
  RANDOM_TOWN_ODDITIES,
  applyEventToEconomy,
  buyFromShop,
  createInitialShops,
  listItemOnStall,
  removeItemFromStall,
  restockShopsForNewDay,
  tryResidentBuyFromStall,
} from './world/economy';
import { LivingWorldEngine, type PeerProjection } from './world/engine';
import { isEnterableLocation } from './world/interiors';
import {
  addCapturedPhoto,
  addInventoryItem,
  addOrMergeRumor,
  advanceWorldClock,
  appendLog,
  applyGoalUpdate,
  applyRelationshipDelta,
  createMemoryItem,
  deserializeWorld,
  distance2D,
  findNearestResident,
  formatWorldClock,
  isNightTime,
  isResidentAtTarget,
  pickNextAutonomousDestination,
  pushMemory,
  removeInventoryItem,
  serializeWorld,
  spreadRumorBetween,
  stepResidentMovement,
  updateRelationEdge,
  upsertSocialGroup,
  wipeGodAwareness,
} from './world/simulation';
import type {
  CapturedPhoto,
  ChatMessage,
  ExecutedAction,
  InventoryItem,
  LocationId,
  PlayerAvatar,
  PlayerMode,
  RemotePeer,
  Resident,
  ResidentProjection,
  WorldSettings,
  WorldState,
} from './world/types';

function playShutterClick() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const bufferSize = Math.floor(ctx.sampleRate * 0.06);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.01));
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = 0.25;
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start();
    src.onended = () => void ctx.close();
  } catch {
    // Audio unavailable
  }
}

function loadInitialWorld(): WorldState {
  const saved = deserializeWorld(localStorage.getItem(WORLD_STORAGE_KEY));
  if (!saved) return createInitialWorldState();
  return {
    ...saved,
    player: {
      ...saved.player,
      money: typeof saved.player.money === 'number' ? saved.player.money : DEFAULT_PLAYER_MONEY,
    },
    shops: Array.isArray(saved.shops) && saved.shops.length > 0 ? saved.shops : createInitialShops(),
    playerStall: Array.isArray(saved.playerStall) ? saved.playerStall : [],
    residents: saved.residents.map((r) => ({
      ...r,
      speed: r.speed < 3.5 ? Math.min(4.5, Math.max(3.6, r.speed * 1.75)) : r.speed,
    })),
  };
}

export default function App() {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<LivingWorldEngine | null>(null);

  const [world, setWorld] = useState<WorldState>(() => loadInitialWorld());
  const worldRef = useRef<WorldState>(world);
  worldRef.current = world;

  const [playerMode, setPlayerMode] = useState<PlayerMode>('god');
  const [selectedResidentId, setSelectedResidentId] = useState<string | null>(null);
  const [autoStartVoice, setAutoStartVoice] = useState<boolean>(false);
  const [godPanelOpen, setGodPanelOpen] = useState<boolean>(false);
  const [godPanelTab, setGodPanelTab] = useState<PanelTab>('world');
  const [activeInterior, setActiveInterior] = useState<LocationId | null>(null);
  const [bagOpen, setBagOpen] = useState<boolean>(false);
  const [bagInitialTab, setBagInitialTab] = useState<'bag' | 'photos'>('photos');
  const [givingBusy, setGivingBusy] = useState<boolean>(false);
  const [cloudPhotoIds, setCloudPhotoIds] = useState<Set<string>>(() => new Set());
  const [cameraFlash, setCameraFlash] = useState<boolean>(false);
  const [recentPhoto, setRecentPhoto] = useState<CapturedPhoto | null>(null);
  const [projections, setProjections] = useState<ResidentProjection[]>([]);
  const [peerProjections, setPeerProjections] = useState<PeerProjection[]>([]);
  const [chatBusy, setChatBusy] = useState<boolean>(false);
  const [tickBusy, setTickBusy] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [hasServerKey, setHasServerKey] = useState<boolean>(true);
  const [isTouchDevice, setIsTouchDevice] = useState<boolean>(false);

  // Audio, First-Person Camera, Market/Stall, and Co-op Invite Room state
  const audioRef = useRef<TownAudioEngine | null>(null);
  const [audioEnabled, setAudioEnabled] = useState<boolean>(false);
  const [cameraMode, setCameraMode] = useState<'third' | 'first'>('third');
  const [marketOpen, setMarketOpen] = useState<boolean>(false);
  const [marketInitialTab, setMarketInitialTab] = useState<'shops' | 'stall'>('shops');
  const [coopOpen, setCoopOpen] = useState<boolean>(false);
  const [coopRoomId, setCoopRoomId] = useState<string | null>(() => {
    try {
      const code = new URLSearchParams(window.location.search).get('room') ?? '';
      const clean = code.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 16);
      return clean.length >= 3 ? clean : null;
    } catch {
      return null;
    }
  });
  const [coopConnected, setCoopConnected] = useState<boolean>(false);
  const [remotePeers, setRemotePeers] = useState<RemotePeer[]>([]);
  const [coopMessages, setCoopMessages] = useState<CoopChatMessage[]>([]);
  const coopWsRef = useRef<WebSocket | null>(null);
  const coopSelfIdRef = useRef<string>(`p-${Math.random().toString(36).slice(2, 10)}`);
  const peerChatTimersRef = useRef<Record<string, number>>({});
  const lastDaySeenRef = useRef<number>(world.settings.day);

  const nextMoveAtRef = useRef<Record<string, number>>({});
  const lastGuideCalloutRef = useRef<number>(0);
  const arrivingGuideRef = useRef<boolean>(false);
  const dialogueTimersRef = useRef<number[]>([]);
  const tickBusyRef = useRef<boolean>(false);
  tickBusyRef.current = tickBusy;
  const selectedResidentIdRef = useRef<string | null>(null);
  selectedResidentIdRef.current = selectedResidentId;

  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('offline');
  const [lastSyncedLabel, setLastSyncedLabel] = useState<string | null>(null);
  const lastSavedHashRef = useRef<string>('');
  const lastCloudWriteMsRef = useRef<number>(0);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 4000);
  }, []);

  useEffect(() => {
    const coarse = window.matchMedia?.('(pointer: coarse)').matches;
    setIsTouchDevice(Boolean(coarse || navigator.maxTouchPoints > 0));
  }, []);

  useEffect(() => {
    checkServerHealth()
      .then((h) => {
        setHasServerKey(h.hasKey);
        if (!h.hasKey) {
          setErrorMsg('کلید Gemini API در تنظیمات سرور تعریف نشده است. برای تفکر واقعی ساکنان آن را در Settings > Secrets قرار دهید.');
        }
      })
      .catch(() => {
        // Keep running; errors surface on real requests
      });
  }, []);

  // Persist world snapshots to localStorage
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(WORLD_STORAGE_KEY, serializeWorld(world));
      } catch {
        // Ignore quota errors
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [world]);

  // Firebase Auth readiness gate + initial load + real-time cross-device subscription
  useEffect(() => {
    let unsubSnapshot: (() => void) | null = null;
    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      if (unsubSnapshot) {
        unsubSnapshot();
        unsubSnapshot = null;
      }
      setCloudUser(user);
      setAuthReady(true);
      if (!user) {
        setSyncStatus('offline');
        setLastSyncedLabel(null);
        setCloudPhotoIds(new Set());
        return;
      }

      setSyncStatus('saving');
      try {
        await ensureUserProfile(user);
        const [remote, remotePhotos] = await Promise.all([
          loadWorldFromCloud(user),
          loadPhotosFromCloud(user),
        ]);
        if (remotePhotos.length > 0) {
          setCloudPhotoIds(new Set(remotePhotos.map((p) => p.id)));
        }
        const mergePhotos = (local: CapturedPhoto[] = []): CapturedPhoto[] => {
          const map = new Map<string, CapturedPhoto>();
          for (const p of remotePhotos) map.set(p.id, p);
          for (const p of local) if (!map.has(p.id)) map.set(p.id, p);
          return Array.from(map.values())
            .sort((a, b) => (b.day * 1440 + b.timeMinutes) - (a.day * 1440 + a.timeMinutes))
            .slice(0, 24);
        };
        if (remote) {
          lastSavedHashRef.current = computeWorldSyncHash(remote.world);
          lastCloudWriteMsRef.current = remote.updatedAtMs;
          setWorld((prev) => ({ ...remote.world, photos: mergePhotos(prev.photos) }));
          setLastSyncedLabel(formatWorldClock(remote.world.settings.timeMinutes));
          setSyncStatus('synced');
        } else {
          const ts = await saveWorldToCloud(user, worldRef.current);
          lastSavedHashRef.current = computeWorldSyncHash(worldRef.current);
          lastCloudWriteMsRef.current = ts;
          if (remotePhotos.length > 0) {
            setWorld((prev) => ({ ...prev, photos: mergePhotos(prev.photos) }));
          }
          setLastSyncedLabel(formatWorldClock(worldRef.current.settings.timeMinutes));
          setSyncStatus('synced');
        }

        unsubSnapshot = subscribeToCloudWorld(user, (remoteWorld, updatedAtMs) => {
          if (updatedAtMs > 0 && updatedAtMs <= lastCloudWriteMsRef.current + 1500) {
            return;
          }
          const remoteHash = computeWorldSyncHash(remoteWorld);
          if (remoteHash === lastSavedHashRef.current) return;
          lastSavedHashRef.current = remoteHash;
          lastCloudWriteMsRef.current = updatedAtMs;
          setWorld((prev) => ({ ...remoteWorld, photos: prev.photos ?? [] }));
          setLastSyncedLabel(formatWorldClock(remoteWorld.settings.timeMinutes));
          setSyncStatus('synced');
        });
      } catch (err) {
        console.error(err);
        setSyncStatus('error');
        setErrorMsg('خطا در اتصال به فضای ذخیره ابری. لطفاً دوباره تلاش کنید.');
      }
    });

    return () => {
      if (unsubSnapshot) unsubSnapshot();
      unsubAuth();
    };
  }, []);

  // Quota-safe debounced cloud auto-save (skips no-op writes & never writes on animation ticks)
  useEffect(() => {
    if (!cloudUser) return;
    const timer = window.setInterval(async () => {
      const current = worldRef.current;
      const hash = computeWorldSyncHash(current);
      if (hash === lastSavedHashRef.current) return;
      setSyncStatus('saving');
      try {
        const ts = await saveWorldToCloud(cloudUser, current);
        lastSavedHashRef.current = hash;
        lastCloudWriteMsRef.current = ts;
        setLastSyncedLabel(formatWorldClock(current.settings.timeMinutes));
        setSyncStatus('synced');
      } catch {
        setSyncStatus('error');
      }
    }, 8000);
    return () => window.clearInterval(timer);
  }, [cloudUser]);

  const handleCloudSignIn = useCallback(async () => {
    try {
      setErrorMsg(null);
      await signInWithPopup(auth, googleProvider);
      showToast('وارد حساب گوگل شدید؛ دنیای شما ابری ذخیره می‌شود.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!/popup-closed-by-user/i.test(msg)) {
        setErrorMsg('ورود با گوگل انجام نشد. لطفاً دوباره امتحان کنید.');
      }
    }
  }, [showToast]);

  const handleCloudSignOut = useCallback(async () => {
    await signOut(auth);
    showToast('از حساب ابری خارج شدید؛ ذخیره محلی فعال است.');
  }, [showToast]);

  const handleManualCloudSave = useCallback(async () => {
    if (!cloudUser) return;
    setSyncStatus('saving');
    try {
      const ts = await saveWorldToCloud(cloudUser, worldRef.current);
      lastSavedHashRef.current = computeWorldSyncHash(worldRef.current);
      lastCloudWriteMsRef.current = ts;
      setLastSyncedLabel(formatWorldClock(worldRef.current.settings.timeMinutes));
      setSyncStatus('synced');
      showToast('دنیا در فضای ابری ذخیره شد.');
    } catch {
      setSyncStatus('error');
      setErrorMsg('ذخیره ابری انجام نشد.');
    }
  }, [cloudUser, showToast]);

  const handleManualCloudLoad = useCallback(async () => {
    if (!cloudUser) return;
    setSyncStatus('saving');
    try {
      const remote = await loadWorldFromCloud(cloudUser);
      if (remote) {
        lastSavedHashRef.current = computeWorldSyncHash(remote.world);
        lastCloudWriteMsRef.current = remote.updatedAtMs;
        setWorld(remote.world);
        setLastSyncedLabel(formatWorldClock(remote.world.settings.timeMinutes));
        setSyncStatus('synced');
        showToast('آخرین نسخه ابری بارگذاری شد.');
      } else {
        setSyncStatus('idle');
        showToast('هنوز نسخه ابری ذخیره نشده است.');
      }
    } catch {
      setSyncStatus('error');
      setErrorMsg('بارگذاری از ابر انجام نشد.');
    }
  }, [cloudUser, showToast]);

  // Mount Three.js living town once
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;
    const engine = new LivingWorldEngine(host, worldRef.current, {
      onSelectResident: (id) => {
        setSelectedResidentId(id);
        setGodPanelOpen(false);
      },
      onMovePlayerTarget: (x, z) => {
        setWorld((prev) => ({
          ...prev,
          player: { ...prev.player, targetX: x, targetZ: z },
        }));
      },
      onPlayerMoveTick: (x, z, heading) => {
        worldRef.current.player.x = x;
        worldRef.current.player.z = z;
        worldRef.current.player.heading = heading;
      },
      onProjections: (items) => setProjections(items),
      onPeerProjections: (items) => setPeerProjections(items),
      onThunder: () => audioRef.current?.playThunder(),
    });
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Procedural ambient town audio engine lifecycle
  useEffect(() => {
    const audio = new TownAudioEngine();
    audioRef.current = audio;
    return () => {
      audio.dispose();
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    audioRef.current?.setEnabled(audioEnabled);
  }, [audioEnabled]);

  useEffect(() => {
    audioRef.current?.updateState(
      world.settings.weather,
      Boolean(activeInterior),
      isNightTime(world.settings)
    );
  }, [world.settings.weather, world.settings.timeMinutes, activeInterior]);

  // Sync latest React state into Three.js engine
  useEffect(() => {
    engineRef.current?.syncWorld(world, playerMode, selectedResidentId);
  }, [world, playerMode, selectedResidentId]);

  useEffect(() => {
    engineRef.current?.setCameraMode(cameraMode);
  }, [cameraMode]);

  useEffect(() => {
    engineRef.current?.syncRemotePeers(remotePeers);
  }, [remotePeers]);

  // Switch between BamShahr exterior and furnished 3D building interiors
  useEffect(() => {
    engineRef.current?.setActiveInterior(activeInterior);
  }, [activeInterior]);

  // Real-time Co-op WebSocket room connection when ?room= is active
  const sendCoopPatch = useCallback((patch: Record<string, unknown>) => {
    const ws = coopWsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'world:patch', patch }));
    }
  }, []);

  useEffect(() => {
    if (!coopRoomId) {
      setCoopConnected(false);
      setRemotePeers([]);
      setPeerProjections([]);
      return;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/api/coop`);
    coopWsRef.current = ws;

    ws.onopen = () => {
      const snap = worldRef.current;
      ws.send(
        JSON.stringify({
          type: 'join',
          roomId: coopRoomId,
          peerId: coopSelfIdRef.current,
          name: snap.player.name || 'دوست بام‌شهر',
          shirt: snap.player.shirt || '#3c8bd4',
          x: snap.player.x,
          z: snap.player.z,
          heading: snap.player.heading,
          interiorId: null,
        })
      );
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        if (msg.type === 'coop:welcome') {
          setCoopConnected(true);
          const peers = Array.isArray(msg.peers) ? (msg.peers as RemotePeer[]) : [];
          setRemotePeers(peers);
          const chatList = Array.isArray(msg.chat) ? msg.chat : [];
          setCoopMessages(
            chatList.map((c: Record<string, unknown>) => ({
              id: String(c.id ?? Date.now()),
              senderName: String(c.senderName ?? 'دوست'),
              text: String(c.text ?? ''),
              isSelf: c.senderId === coopSelfIdRef.current,
              ts: Number(c.ts ?? Date.now()),
            }))
          );
          if (msg.sharedPatch && typeof msg.sharedPatch === 'object') {
            const sp = msg.sharedPatch as Record<string, unknown>;
            if (Object.keys(sp).length > 0) {
              setWorld((prev) => ({
                ...prev,
                ...(sp.settings ? { settings: { ...prev.settings, ...(sp.settings as Partial<WorldSettings>) } } : {}),
                ...(Array.isArray(sp.recentEvents) ? { recentEvents: sp.recentEvents as string[] } : {}),
                ...(Array.isArray(sp.rumors) ? { rumors: sp.rumors as WorldState['rumors'] } : {}),
                ...(Array.isArray(sp.shops) ? { shops: sp.shops as WorldState['shops'] } : {}),
                ...(Array.isArray(sp.playerStall) ? { playerStall: sp.playerStall as WorldState['playerStall'] } : {}),
              }));
            }
          }
          showToast(`به اتاق مشترک ${coopRoomId} متصل شدید.`);
        } else if (msg.type === 'user:joined' && msg.peer) {
          const p = msg.peer as RemotePeer;
          setRemotePeers((prev) => [...prev.filter((x) => x.id !== p.id), p]);
          showToast(`${p.name} وارد شهر شد!`);
        } else if (msg.type === 'user:moved') {
          const id = String(msg.id ?? '');
          setRemotePeers((prev) =>
            prev.map((p) =>
              p.id === id
                ? {
                    ...p,
                    x: Number(msg.x ?? p.x),
                    z: Number(msg.z ?? p.z),
                    heading: Number(msg.heading ?? p.heading),
                    interiorId: (msg.interiorId as LocationId | null) ?? null,
                  }
                : p
            )
          );
        } else if (msg.type === 'user:left') {
          const id = String(msg.id ?? '');
          setRemotePeers((prev) => prev.filter((p) => p.id !== id));
        } else if (msg.type === 'coop:chat' && msg.message) {
          const c = msg.message as Record<string, unknown>;
          const senderId = String(c.senderId ?? '');
          const text = String(c.text ?? '');
          setCoopMessages((prev) => [
            ...prev.slice(-39),
            {
              id: String(c.id ?? Date.now()),
              senderName: String(c.senderName ?? 'دوست'),
              text,
              isSelf: senderId === coopSelfIdRef.current,
              ts: Number(c.ts ?? Date.now()),
            },
          ]);
          if (senderId && senderId !== coopSelfIdRef.current) {
            setRemotePeers((prev) => prev.map((p) => (p.id === senderId ? { ...p, lastChat: text } : p)));
            if (peerChatTimersRef.current[senderId]) {
              window.clearTimeout(peerChatTimersRef.current[senderId]);
            }
            peerChatTimersRef.current[senderId] = window.setTimeout(() => {
              setRemotePeers((prev) => prev.map((p) => (p.id === senderId ? { ...p, lastChat: '' } : p)));
            }, 6000);
          }
        } else if (msg.type === 'world:patch' && msg.patch && typeof msg.patch === 'object') {
          const sp = msg.patch as Record<string, unknown>;
          setWorld((prev) => ({
            ...prev,
            ...(sp.settings ? { settings: { ...prev.settings, ...(sp.settings as Partial<WorldSettings>) } } : {}),
            ...(Array.isArray(sp.recentEvents) ? { recentEvents: sp.recentEvents as string[] } : {}),
            ...(Array.isArray(sp.rumors) ? { rumors: sp.rumors as WorldState['rumors'] } : {}),
            ...(Array.isArray(sp.shops) ? { shops: sp.shops as WorldState['shops'] } : {}),
            ...(Array.isArray(sp.playerStall) ? { playerStall: sp.playerStall as WorldState['playerStall'] } : {}),
          }));
        }
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onclose = () => {
      setCoopConnected(false);
    };

    const moveTimer = window.setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN) return;
      const p = worldRef.current.player;
      ws.send(
        JSON.stringify({
          type: 'move',
          x: p.x,
          z: p.z,
          heading: p.heading,
          interiorId: activeInterior,
        })
      );
    }, 110);

    return () => {
      window.clearInterval(moveTimer);
      ws.close();
      coopWsRef.current = null;
    };
  }, [coopRoomId, activeInterior, showToast]);

  // Cleanup any queued multi-turn dialogue playback timers on unmount
  useEffect(() => {
    return () => {
      for (const t of dialogueTimersRef.current) window.clearTimeout(t);
      dialogueTimersRef.current = [];
      for (const t of Object.values(peerChatTimersRef.current)) window.clearTimeout(t);
    };
  }, []);

  // Fast living simulation loop (clock + goal-driven movement + real lead/follow/wait physics)
  useEffect(() => {
    const dt = 0.12;
    const id = window.setInterval(() => {
      const now = Date.now();
      let arrivedGuide: { residentId: string; destinationId: LocationId; reason: string } | null = null;

      setWorld((prev) => {
        const nextSettings = advanceWorldClock(prev.settings, dt);
        const guide = prev.activeGuide ?? null;
        let nextGuide = guide;
        const activeChatId = selectedResidentIdRef.current;

        const nextResidents = prev.residents.map((r) => {
          // 1) Active Lead Guide ("دنبالم بیا"): guide walks ahead & ACTUALLY waits if player falls behind
          if (guide && guide.mode === 'lead' && guide.residentId === r.id) {
            const dest = getLocationById(guide.destinationId);
            const playerDistToGuide = distance2D(prev.player.x, prev.player.z, r.x, r.z);
            const guideDistToDest = distance2D(r.x, r.z, dest.x, dest.z);
            const playerDistToDest = distance2D(prev.player.x, prev.player.z, dest.x, dest.z);

            if (guideDistToDest <= Math.max(3.2, dest.radius * 0.55) && playerDistToDest <= Math.max(6.2, dest.radius * 0.9)) {
              arrivedGuide = {
                residentId: r.id,
                destinationId: guide.destinationId,
                reason: guide.reason,
              };
              nextGuide = null;
              return {
                ...r,
                currentLocationId: guide.destinationId,
                targetLocationId: guide.destinationId,
                activityState: 'waiting_player' as const,
                actionLabel: `به ${dest.name} رسید و منتظر توست`,
                speechTimer: Math.max(0, r.speechTimer - dt),
              };
            }

            if (playerDistToGuide > 7.5) {
              const calloutDue = now - lastGuideCalloutRef.current > 8000;
              if (calloutDue) lastGuideCalloutRef.current = now;
              return stepResidentMovement(
                {
                  ...r,
                  targetLocationId: guide.destinationId,
                  activityState: 'leading_player',
                  heading: Math.atan2(prev.player.x - r.x, prev.player.z - r.z),
                  ...(calloutDue
                    ? { lastSpeech: `بیا دیگه، دارم سمت ${dest.name} می‌رم!`, speechTimer: 4.5 }
                    : {}),
                },
                dt,
                nextSettings.freezeAllResidents,
                nextSettings.gravity,
                { holdPosition: true }
              );
            }

            return stepResidentMovement(
              {
                ...r,
                targetLocationId: guide.destinationId,
                activityState: 'leading_player',
                actionLabel: `در حال راهنمایی تو به ${dest.name}`,
              },
              dt,
              nextSettings.freezeAllResidents,
              nextSettings.gravity,
              { customTarget: { x: dest.x, z: dest.z, stopRadius: 2.2 }, speedScale: 0.92 }
            );
          }

          // 2) Active Follow Mode: resident actually walks with/behind player
          if (guide && guide.mode === 'follow' && guide.residentId === r.id) {
            return stepResidentMovement(
              {
                ...r,
                activityState: 'following_player',
                actionLabel: `همراه تو در حال حرکت است`,
              },
              dt,
              nextSettings.freezeAllResidents,
              nextSettings.gravity,
              {
                customTarget: { x: prev.player.x, z: prev.player.z, stopRadius: 2.8 },
                speedScale: 1.05,
              }
            );
          }

          // 3) Waiting for player or actively chatting in drawer: hold position & face player
          if (r.activityState === 'waiting_player' || r.id === activeChatId) {
            const pDist = distance2D(r.x, r.z, prev.player.x, prev.player.z);
            const heading = pDist < 12 ? Math.atan2(prev.player.x - r.x, prev.player.z - r.z) : r.heading;
            return stepResidentMovement(
              { ...r, heading },
              dt,
              nextSettings.freezeAllResidents,
              nextSettings.gravity,
              { holdPosition: true }
            );
          }

          // 4) Normal goal-driven autonomous movement
          let current = stepResidentMovement(r, dt, nextSettings.freezeAllResidents, nextSettings.gravity);
          if (!nextSettings.freezeAllResidents && isResidentAtTarget(current)) {
            const readyAt = nextMoveAtRef.current[current.id];
            if (!readyAt) {
              nextMoveAtRef.current[current.id] = now + 5200 + Math.random() * 4200;
            } else if (now >= readyAt) {
              const nextDest = pickNextAutonomousDestination(current, prev.residents, nextSettings.timeMinutes);
              nextMoveAtRef.current[current.id] = 0;
              if (nextDest !== current.targetLocationId) {
                const nextLoc = getLocationById(nextDest);
                current = {
                  ...current,
                  targetLocationId: nextDest,
                  activityState: 'walking',
                  actionLabel: current.activeGoal?.title
                    ? `برای «${current.activeGoal.title}» به ${nextLoc.name} می‌رود`
                    : `در حال رفتن به ${nextLoc.name}`,
                };
              }
            }
          } else if (nextMoveAtRef.current[current.id]) {
            nextMoveAtRef.current[current.id] = 0;
          }
          return current;
        });

        let nextShops = prev.shops;
        let nextRumors = prev.rumors ?? [];
        let nextLogs = prev.logs;
        if (nextSettings.day > lastDaySeenRef.current) {
          lastDaySeenRef.current = nextSettings.day;
          nextShops = restockShopsForNewDay(prev.shops, nextSettings.weather);
          if (Math.random() < 0.42 && prev.residents.length > 0) {
            const oddity = RANDOM_TOWN_ODDITIES[Math.floor(Math.random() * RANDOM_TOWN_ODDITIES.length)];
            const witness = prev.residents[Math.floor(Math.random() * prev.residents.length)];
            nextRumors = addOrMergeRumor(nextRumors, {
              text: oddity,
              originName: witness.name,
              kind: 'secret',
              credibility: 68,
              intensity: 6,
              knownBy: [witness.id],
              day: nextSettings.day,
              timeMinutes: nextSettings.timeMinutes,
            });
            nextLogs = appendLog(nextLogs, {
              day: nextSettings.day,
              timeMinutes: nextSettings.timeMinutes,
              type: 'rumor',
              actorName: witness.name,
              text: `اتفاق عجیب صبحگاهی: ${oddity}`,
            });
          }
        }

        return {
          ...prev,
          settings: nextSettings,
          residents: nextResidents,
          activeGuide: nextGuide,
          shops: nextShops,
          rumors: nextRumors,
          logs: nextLogs,
        };
      });

      if (arrivedGuide && !arrivingGuideRef.current) {
        const info = arrivedGuide as { residentId: string; destinationId: LocationId; reason: string };
        const destName = getLocationById(info.destinationId).name;
        arrivingGuideRef.current = true;
        showToast(`به ${destName} رسیدید!`);
        setSelectedResidentId(info.residentId);
        // Trigger a real arrival follow-up via Gemini API so the resident fulfills their promise!
        window.setTimeout(() => {
          const snap = worldRef.current;
          const res = snap.residents.find((x) => x.id === info.residentId);
          if (!res) {
            arrivingGuideRef.current = false;
            return;
          }
          void sendChatToResident({
            world: {
              townName: snap.townName,
              settings: snap.settings,
              player: snap.player,
              recentEvents: snap.recentEvents,
            },
            resident: res,
            message: `با هم رسیدیم به ${destName}. (دلیل آمدن: ${info.reason || 'کاری که گفتی'}). همین الان کار عملی که قول داده بودی را انجام بده!`,
            actionType: 'talk',
            playerMode: 'human',
          })
            .then((reply) => {
              const executed = reply.executedAction;
              let actionLabel: string | undefined;
              let photoDataUrl: string | undefined;
              if (executed && executed.type !== 'none') {
                const outcome = executeActionRef.current(res.id, executed);
                actionLabel = outcome.label;
                photoDataUrl = outcome.photoDataUrl;
              }
              const botMsg: ChatMessage = {
                id: `msg-arr-${Date.now()}`,
                role: 'resident',
                speakerName: res.name,
                text: reply.reply,
                innerThought: reply.innerThought,
                action: reply.action,
                executedActionLabel: actionLabel,
                photoDataUrl,
                timeLabel: formatWorldClock(worldRef.current.settings.timeMinutes),
              };
              setWorld((p) => ({
                ...p,
                residents: p.residents.map((rr) =>
                  rr.id === res.id
                    ? {
                        ...rr,
                        innerThought: reply.innerThought || rr.innerThought,
                        lastSpeech: reply.reply,
                        speechTimer: 9,
                        chatHistory: [...rr.chatHistory, botMsg],
                      }
                    : rr
                ),
              }));
            })
            .catch(() => {
              // Silent fallback if arrival call hits rate limit
            })
            .finally(() => {
              arrivingGuideRef.current = false;
            });
        }, 350);
      }
    }, 120);
    return () => window.clearInterval(id);
  }, [showToast]);

  const triggerAutonomousTick = useCallback(
    async (forcedAId?: string, forcedBId?: string) => {
      if (tickBusyRef.current || !hasServerKey) return;
      const snapshot = worldRef.current;
      if (snapshot.residents.length === 0) return;

      let resident: Resident | undefined;
      let partner: Resident | undefined;
      if (forcedAId && forcedBId) {
        resident = snapshot.residents.find((r) => r.id === forcedAId);
        partner = snapshot.residents.find((r) => r.id === forcedBId);
      } else {
        // Avoid disturbing the resident currently open in the player's chat drawer
        const activeId = selectedResidentIdRef.current;
        const eligible = snapshot.residents.filter((r) => r.id !== activeId);
        const pool = eligible.length > 0 ? eligible : snapshot.residents;
        resident = [...pool].sort((a, b) => a.lastThoughtAt - b.lastThoughtAt)[0];
        if (resident) {
          partner = snapshot.residents.find(
            (other) =>
              other.id !== resident!.id &&
              other.id !== activeId &&
              distance2D(resident!.x, resident!.z, other.x, other.z) < 12
          );
        }
      }
      if (!resident) return;

      tickBusyRef.current = true;
      setTickBusy(true);
      if (forcedAId && forcedBId) setErrorMsg(null);
      try {
        const res = await runAutonomousTick(
          {
            townName: snapshot.townName,
            settings: snapshot.settings,
            player: snapshot.player,
            recentEvents: snapshot.recentEvents,
            rumors: snapshot.rumors,
            groups: snapshot.groups,
          },
          resident,
          partner
        );

        const turns =
          partner && Array.isArray(res.dialogueTurns) && res.dialogueTurns.length > 0
            ? res.dialogueTurns
            : partner && res.partnerSpeech
              ? [
                  { speakerId: resident.id, text: res.speech },
                  { speakerId: partner.id, text: res.partnerSpeech },
                ]
              : [];

        const firstTurnSpeaker = turns[0]?.speakerId;
        const firstTurnText = turns[0]?.text ?? res.speech;

        setWorld((prev) => {
          const day = prev.settings.day;
          const time = prev.settings.timeMinutes;
          const nextResidents = prev.residents.map((r) => {
            if (r.id === resident!.id) {
              const updated = applyRelationshipDelta(r, {
                happinessDelta: res.happinessDelta,
                energyDelta: res.energyDelta,
                mood: res.mood,
                actionLabel: res.action,
                destinationId: res.destinationId,
              });
              const nextRelations = { ...updated.relations };
              if (partner && res.partnerId) {
                nextRelations[partner.id] = updateRelationEdge(
                  nextRelations[partner.id],
                  res.relationDelta ?? 0,
                  res.relationNote,
                  res.trustDelta ?? 0,
                  res.suspicionDelta ?? 0
                );
              }
              return {
                ...updated,
                relations: nextRelations,
                activeGoal: applyGoalUpdate(updated.activeGoal, res.goalUpdate, res.destinationId),
                innerThought: res.innerThought || updated.innerThought,
                lastSpeech: firstTurnSpeaker === resident!.id || !firstTurnSpeaker ? (firstTurnText || updated.lastSpeech) : updated.lastSpeech,
                speechTimer: firstTurnText ? 8.5 : updated.speechTimer,
                lastThoughtAt: Date.now(),
                memories: res.memoryToAdd
                  ? pushMemory(updated.memories, createMemoryItem(res.memoryToAdd, day, time, partner ? 'resident' : 'life', 5))
                  : updated.memories,
              };
            }
            if (partner && r.id === partner.id) {
              const nextRelations = { ...r.relations };
              nextRelations[resident!.id] = updateRelationEdge(
                nextRelations[resident!.id],
                Math.round((res.relationDelta ?? 0) * 0.85),
                res.relationNote,
                Math.round((res.trustDelta ?? 0) * 0.85),
                Math.round((res.suspicionDelta ?? 0) * 0.85)
              );
              return {
                ...r,
                relations: nextRelations,
                lastSpeech:
                  firstTurnSpeaker === partner.id
                    ? firstTurnText
                    : turns.length === 0 && res.partnerSpeech
                      ? res.partnerSpeech
                      : r.lastSpeech,
                speechTimer: firstTurnSpeaker === partner.id || (turns.length === 0 && res.partnerSpeech) ? 8.5 : r.speechTimer,
                lastThoughtAt: Date.now(),
                memories: res.partnerMemoryToAdd
                  ? pushMemory(r.memories, createMemoryItem(res.partnerMemoryToAdd, day, time, 'resident', 5))
                  : r.memories,
              };
            }
            return r;
          });

          let nextRumors = prev.rumors ?? [];
          let nextGroups = prev.groups ?? [];
          let nextLogs = prev.logs;

          if (partner && res.rumorSpreadId) {
            const targetRumor = nextRumors.find((rm) => rm.id === res.rumorSpreadId);
            if (targetRumor && !targetRumor.knownBy.includes(partner.id)) {
              nextRumors = spreadRumorBetween(nextRumors, res.rumorSpreadId, partner.id);
              nextLogs = appendLog(nextLogs, {
                day,
                timeMinutes: time,
                type: 'rumor',
                actorName: resident!.name,
                secondaryName: partner.name,
                text: `شایعه به گوش ${partner.name} رسید: «${targetRumor.text}»`,
              });
            }
          }

          if (res.rumorToCreate?.text?.trim()) {
            const knownBy = partner ? [resident!.id, partner.id] : [resident!.id];
            nextRumors = addOrMergeRumor(nextRumors, {
              text: res.rumorToCreate.text,
              originName: resident!.name,
              kind: res.rumorToCreate.kind,
              credibility: res.rumorToCreate.credibility,
              intensity: res.rumorToCreate.intensity,
              knownBy,
              day,
              timeMinutes: time,
            });
            nextLogs = appendLog(nextLogs, {
              day,
              timeMinutes: time,
              type: 'rumor',
              actorName: resident!.name,
              text: `شایعه جدید در شهر: «${res.rumorToCreate.text}»`,
            });
          }

          if (res.groupUpdate?.name?.trim() && res.groupUpdate.memberIds.length >= 2) {
            nextGroups = upsertSocialGroup(nextGroups, {
              name: res.groupUpdate.name,
              description: res.groupUpdate.description,
              mood: res.groupUpdate.mood,
              memberIds: res.groupUpdate.memberIds,
              day,
            });
            nextLogs = appendLog(nextLogs, {
              day,
              timeMinutes: time,
              type: 'group',
              actorName: resident!.name,
              text: `گروه/ائتلاف «${res.groupUpdate.name}» شکل گرفت یا تغییر کرد: ${res.groupUpdate.description}`,
            });
          }

          if (partner && res.conflictFlag) {
            nextLogs = appendLog(nextLogs, {
              day,
              timeMinutes: time,
              type: 'conflict',
              actorName: resident!.name,
              secondaryName: partner.name,
              text: `تنش و اختلاف میان ${resident!.name} و ${partner.name}! (${res.relationNote || res.speech})`,
            });
          }

          const transcript =
            turns.length > 0
              ? turns
                  .map((t) => {
                    const name = t.speakerId === partner?.id ? partner.name : resident!.name;
                    return `${name}: «${t.text}»`;
                  })
                  .join(' · ')
              : res.speech
                ? `«${res.speech}»`
                : res.action;

          nextLogs = appendLog(nextLogs, {
            day,
            timeMinutes: time,
            type: partner && turns.length > 0 ? 'conversation' : 'thought',
            actorName: resident!.name,
            secondaryName: partner && turns.length > 0 ? partner.name : undefined,
            text: transcript,
            innerThought: res.innerThought,
          });

          return {
            ...prev,
            residents: nextResidents,
            logs: nextLogs,
            rumors: nextRumors,
            groups: nextGroups,
          };
        });

        // Animate golden 3D arc & step through multi-turn dialogue sequentially
        if (partner && turns.length > 0) {
          for (const t of dialogueTimersRef.current) window.clearTimeout(t);
          dialogueTimersRef.current = [];
          engineRef.current?.setActiveConversationPair(resident.id, partner.id);

          turns.slice(1).forEach((turn, idx) => {
            const timerId = window.setTimeout(() => {
              setWorld((prev) => ({
                ...prev,
                residents: prev.residents.map((r) =>
                  r.id === turn.speakerId ? { ...r, lastSpeech: turn.text, speechTimer: 6.5 } : r
                ),
              }));
            }, (idx + 1) * 3200);
            dialogueTimersRef.current.push(timerId);
          });

          const clearId = window.setTimeout(() => {
            engineRef.current?.setActiveConversationPair(null, null);
          }, turns.length * 3200 + 1800);
          dialogueTimersRef.current.push(clearId);
        }

        if (partner && res.conflictFlag) {
          showToast(`تنش بین ${resident.name} و ${partner.name}!`);
        } else if (res.groupUpdate?.name) {
          showToast(`گروه «${res.groupUpdate.name}» در بام‌شهر فعال شد.`);
        } else if (forcedAId && forcedBId) {
          showToast(`گفتگوی ${resident.name} و ${partner?.name ?? ''} انجام شد.`);
        }
      } catch (err) {
        if (forcedAId && forcedBId) {
          const msg = err instanceof Error ? err.message : 'خطا در تفکر خودکار ساکنان';
          setErrorMsg(msg);
        }
      } finally {
        tickBusyRef.current = false;
        setTickBusy(false);
      }
    },
    [hasServerKey, showToast]
  );

  // Fast autonomous AI Heartbeat (every 9 seconds, non-blocking to player chat)
  useEffect(() => {
    if (!world.settings.autoAiEnabled || world.settings.freezeAllResidents || !hasServerKey) return;
    const initial = window.setTimeout(() => {
      if (!tickBusyRef.current) void triggerAutonomousTick();
    }, 2200);
    const id = window.setInterval(() => {
      if (!tickBusyRef.current) {
        void triggerAutonomousTick();
      }
    }, 9000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(id);
    };
  }, [world.settings.autoAiEnabled, world.settings.freezeAllResidents, hasServerKey, triggerAutonomousTick]);

  const handleUpdateSettings = useCallback((patch: Partial<WorldSettings>, logText?: string) => {
    setWorld((prev) => {
      const nextSettings = { ...prev.settings, ...patch };
      const nextLogs = logText
        ? appendLog(prev.logs, {
            day: prev.settings.day,
            timeMinutes: prev.settings.timeMinutes,
            type: 'god_edit',
            actorName: 'قدرت خدا',
            text: logText,
          })
        : prev.logs;
      const nextEvents = logText ? [...prev.recentEvents.slice(-5), logText] : prev.recentEvents;
      const nextWorld = { ...prev, settings: nextSettings, logs: nextLogs, recentEvents: nextEvents };
      sendCoopPatch({ settings: nextSettings, recentEvents: nextEvents });
      return nextWorld;
    });
  }, [sendCoopPatch]);

  const handleUpdatePlayer = useCallback((patch: Partial<PlayerAvatar>) => {
    setWorld((prev) => ({ ...prev, player: { ...prev.player, ...patch } }));
  }, []);

  const handleUpdateResident = useCallback((updated: Resident, logText?: string) => {
    setWorld((prev) => ({
      ...prev,
      residents: prev.residents.map((r) => (r.id === updated.id ? updated : r)),
      logs: logText
        ? appendLog(prev.logs, {
            day: prev.settings.day,
            timeMinutes: prev.settings.timeMinutes,
            type: 'god_edit',
            actorName: 'قدرت خدا',
            text: logText,
          })
        : prev.logs,
    }));
  }, []);

  const handleInjectMemory = useCallback((residentId: string, memoryText: string, source: 'life' | 'god') => {
    setWorld((prev) => {
      const target = prev.residents.find((r) => r.id === residentId);
      if (!target) return prev;
      const mem = createMemoryItem(memoryText, prev.settings.day, prev.settings.timeMinutes, source, 8);
      return {
        ...prev,
        residents: prev.residents.map((r) =>
          r.id === residentId ? { ...r, memories: pushMemory(r.memories, mem) } : r
        ),
        logs: appendLog(prev.logs, {
          day: prev.settings.day,
          timeMinutes: prev.settings.timeMinutes,
          type: 'god_edit',
          actorName: target.name,
          text: `خاطره جدید در ذهن ثبت شد: «${memoryText}»`,
        }),
      };
    });
    showToast('خاطره در ذهن ثبت شد.');
  }, [showToast]);

  const handleDeleteMemory = useCallback((residentId: string, memoryId: string) => {
    setWorld((prev) => ({
      ...prev,
      residents: prev.residents.map((r) =>
        r.id === residentId ? { ...r, memories: r.memories.filter((m) => m.id !== memoryId) } : r
      ),
    }));
  }, []);

  const handleWipeGodAwareness = useCallback((residentId: string) => {
    setWorld((prev) => {
      const target = prev.residents.find((r) => r.id === residentId);
      if (!target) return prev;
      return {
        ...prev,
        residents: prev.residents.map((r) =>
          r.id === residentId ? wipeGodAwareness(r, prev.settings.day, prev.settings.timeMinutes) : r
        ),
        logs: appendLog(prev.logs, {
          day: prev.settings.day,
          timeMinutes: prev.settings.timeMinutes,
          type: 'god_edit',
          actorName: target.name,
          text: 'خاطره الهی پاک شد؛ او دوباره شما را یک انسان عادی می‌بیند.',
        }),
      };
    });
    showToast('حافظه الهی پاک شد.');
  }, [showToast]);

  const handleDeleteResident = useCallback((residentId: string) => {
    setWorld((prev) => ({
      ...prev,
      residents: prev.residents.filter((r) => r.id !== residentId),
    }));
    setSelectedResidentId(null);
    showToast('ساکن از شهر حذف شد.');
  }, [showToast]);

  const executeResidentAction = useCallback(
    (residentId: string, action: ExecutedAction): { label?: string; photoDataUrl?: string; summary: string } => {
      const snap = worldRef.current;
      const res = snap.residents.find((r) => r.id === residentId);
      if (!res || !action || action.type === 'none') {
        return { summary: 'کاری انجام نشد.' };
      }
      const day = snap.settings.day;
      const time = snap.settings.timeMinutes;

      switch (action.type) {
        case 'take_photo': {
          playShutterClick();
          setCameraFlash(true);
          window.setTimeout(() => setCameraFlash(false), 260);
          const dataUrl = engineRef.current?.captureResidentPhoto(residentId) ?? '';
          const locName = getLocationById(res.currentLocationId).name;
          const caption = action.photoCaption?.trim() || `عکس گرفته‌شده توسط ${res.name} در ${locName}`;
          if (dataUrl) {
            const newPhoto: CapturedPhoto = {
              id: `photo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              dataUrl,
              caption,
              photographerId: res.id,
              photographerName: res.name,
              locationName: locName,
              day,
              timeMinutes: time,
            };
            setRecentPhoto(newPhoto);
            if (cloudUser) {
              uploadPhotoToCloud(cloudUser, newPhoto)
                .then(() => {
                  setCloudPhotoIds((prev) => new Set(prev).add(newPhoto.id));
                })
                .catch(() => {
                  // Photo remains saved locally
                });
            }
            setWorld((prev) => ({
              ...prev,
              photos: addCapturedPhoto(prev.photos, {
                id: newPhoto.id,
                dataUrl: newPhoto.dataUrl,
                caption: newPhoto.caption,
                photographerId: newPhoto.photographerId,
                photographerName: newPhoto.photographerName,
                locationName: newPhoto.locationName,
                day: newPhoto.day,
                timeMinutes: newPhoto.timeMinutes,
              }),
              player: {
                ...prev.player,
                inventory: addInventoryItem(prev.player.inventory, {
                  name: `عکس: ${caption.slice(0, 32)}`,
                  description: `ثبت‌شده با دوربین ${res.name} در ${locName}.`,
                  fromName: res.name,
                  day,
                  timeMinutes: time,
                  kind: 'photo',
                }),
              },
              residents: prev.residents.map((rr) =>
                rr.id === residentId && rr.activeGoal
                  ? {
                      ...rr,
                      activityState: 'waiting_player',
                      activeGoal: applyGoalUpdate(
                        rr.activeGoal,
                        { progress: Math.min(100, rr.activeGoal.progress + 35) },
                        rr.currentLocationId
                      ),
                    }
                  : rr
              ),
              logs: appendLog(prev.logs, {
                day,
                timeMinutes: time,
                type: 'event',
                actorName: res.name,
                text: `واقعاً با دوربین عکس گرفت: «${caption}»`,
              }),
            }));
            showToast(`${res.name} واقعاً از شما عکس گرفت!`);
            return {
              label: `عکس گرفته شد و در آلبوم ذخیره شد`,
              photoDataUrl: dataUrl,
              summary: `عکس واقعی از بازیکن گرفته شد و در آلبوم عکس ذخیره شد (${caption}).`,
            };
          }
          return { summary: 'دوربین آماده نبود.' };
        }

        case 'lead_player': {
          const destId = action.destinationId ?? 'plaza';
          const dest = getLocationById(destId);
          const reason = action.goalReason?.trim() || `همراهی با ${res.name}`;
          setWorld((prev) => ({
            ...prev,
            activeGuide: {
              residentId: res.id,
              destinationId: destId,
              reason,
              mode: 'lead',
            },
            residents: prev.residents.map((rr) =>
              rr.id === res.id
                ? {
                    ...rr,
                    targetLocationId: destId,
                    activityState: 'leading_player',
                    actionLabel: `در حال راهنمایی شما به ${dest.name}`,
                  }
                : rr
            ),
          }));
          showToast(`${res.name}: دنبالم بیا سمت ${dest.name}`);
          return {
            label: `در حال راهنمایی شما به ${dest.name}`,
            summary: `راهنمایی به سمت ${dest.name} شروع شد؛ اگر بازیکن عقب بماند صبر می‌کنی.`,
          };
        }

        case 'follow_player': {
          setWorld((prev) => ({
            ...prev,
            activeGuide: {
              residentId: res.id,
              destinationId: res.currentLocationId,
              reason: action.goalReason?.trim() || `همراهی با ${prev.player.name}`,
              mode: 'follow',
            },
            residents: prev.residents.map((rr) =>
              rr.id === res.id ? { ...rr, activityState: 'following_player' } : rr
            ),
          }));
          showToast(`${res.name} اکنون همراه شما می‌آید.`);
          return {
            label: `در حال همراهی با شما`,
            summary: 'همراهی با بازیکن فعال شد.',
          };
        }

        case 'give_item': {
          const itemName = action.itemName?.trim() || 'هدیه کوچک';
          const itemDesc = action.itemDesc?.trim() || `توسط ${res.name} به شما داده شد.`;
          const itemKind = action.itemKind ?? 'item';
          setWorld((prev) => ({
            ...prev,
            player: {
              ...prev.player,
              inventory: addInventoryItem(prev.player.inventory, {
                name: itemName,
                description: itemDesc,
                fromName: res.name,
                day,
                timeMinutes: time,
                kind: itemKind,
              }),
            },
            logs: appendLog(prev.logs, {
              day,
              timeMinutes: time,
              type: 'event',
              actorName: res.name,
              text: `«${itemName}» را به ${prev.player.name} تحویل داد.`,
            }),
          }));
          showToast(`دریافت کردید: ${itemName}`);
          return {
            label: `در کوله‌پشتی قرار گرفت: ${itemName}`,
            summary: `شیء «${itemName}» به کوله‌پشتی بازیکن تحویل داده شد.`,
          };
        }

        case 'trade_money': {
          const delta = action.moneyDelta ?? 0;
          if (!delta) return { summary: 'تراکنشی انجام نشد.' };
          setWorld((prev) => ({
            ...prev,
            player: {
              ...prev.player,
              money: Math.max(0, (prev.player.money ?? DEFAULT_PLAYER_MONEY) + delta),
            },
            residents: prev.residents.map((rr) =>
              rr.id === res.id ? { ...rr, money: Math.max(0, rr.money - delta) } : rr
            ),
          }));
          const label = delta > 0 ? `${delta} سکه به شما پرداخت شد` : `${Math.abs(delta)} سکه بابت معامله پرداختید`;
          showToast(label);
          return { label, summary: label };
        }

        case 'start_goal': {
          if (!action.goalTitle) return { summary: 'هدفی ثبت نشد.' };
          const destId = action.destinationId ?? res.currentLocationId;
          setWorld((prev) => ({
            ...prev,
            residents: prev.residents.map((rr) =>
              rr.id === res.id
                ? {
                    ...rr,
                    targetLocationId: destId,
                    activityState: 'working',
                    activeGoal: {
                      title: action.goalTitle!,
                      reason: action.goalReason || '',
                      destinationId: destId,
                      progress: action.goalProgress ?? 10,
                      status: 'active',
                    },
                  }
                : rr
            ),
          }));
          return {
            label: `هدف جدید: ${action.goalTitle}`,
            summary: `هدف واقعی جدید ثبت شد: ${action.goalTitle}`,
          };
        }

        case 'wait_here': {
          setWorld((prev) => ({
            ...prev,
            residents: prev.residents.map((rr) =>
              rr.id === res.id ? { ...rr, activityState: 'waiting_player' } : rr
            ),
          }));
          return {
            label: 'سر جایش منتظر شما می‌ماند',
            summary: 'شخصیت سر جایش ایستاد و منتظر شماست.',
          };
        }

        case 'walk_to': {
          const destId = action.destinationId ?? res.currentLocationId;
          const dest = getLocationById(destId);
          setWorld((prev) => ({
            ...prev,
            residents: prev.residents.map((rr) =>
              rr.id === res.id
                ? {
                    ...rr,
                    targetLocationId: destId,
                    activityState: 'walking',
                    actionLabel: action.goalReason || `در حال رفتن به ${dest.name}`,
                  }
                : rr
            ),
          }));
          return {
            label: `حرکت به سمت ${dest.name}`,
            summary: `شروع حرکت به سمت ${dest.name}.`,
          };
        }

        default:
          return { summary: 'کاری انجام نشد.' };
      }
    },
    [showToast]
  );

  const executeActionRef = useRef(executeResidentAction);
  executeActionRef.current = executeResidentAction;

  const handleSendMessage = useCallback(
    async (
      message: string,
      actionType: 'talk' | 'gift' | 'invite_cafe' | 'share_secret' | 'joke' | 'reveal_god' | 'show_miracle',
      miracleDescription?: string
    ) => {
      const snapshot = worldRef.current;
      const resident = snapshot.residents.find((r) => r.id === selectedResidentId);
      if (!resident || chatBusy) return;

      const timeLabel = formatWorldClock(snapshot.settings.timeMinutes);
      const userEntry: ChatMessage = {
        id: `msg-u-${Date.now()}`,
        role: actionType === 'show_miracle' || actionType === 'reveal_god' ? 'miracle' : 'player',
        speakerName: snapshot.player.name || 'شما',
        text: actionType === 'show_miracle' && miracleDescription ? `[معجزه] ${miracleDescription}` : message,
        timeLabel,
      };

      setWorld((prev) => ({
        ...prev,
        residents: prev.residents.map((r) =>
          r.id === resident.id ? { ...r, chatHistory: [...r.chatHistory, userEntry] } : r
        ),
        settings:
          actionType === 'show_miracle' || actionType === 'reveal_god'
            ? { ...prev.settings, activeFlash: 0.9 }
            : prev.settings,
      }));

      setChatBusy(true);
      setErrorMsg(null);
      try {
        const reply = await sendChatToResident({
          world: {
            townName: snapshot.townName,
            settings: snapshot.settings,
            player: snapshot.player,
            recentEvents: snapshot.recentEvents,
            rumors: snapshot.rumors,
            groups: snapshot.groups,
          },
          resident: { ...resident, chatHistory: [...resident.chatHistory, userEntry] },
          message,
          actionType,
          playerMode,
          miracleDescription,
        });

        let executedLabel: string | undefined;
        let photoDataUrl: string | undefined;
        if (reply.executedAction && reply.executedAction.type !== 'none') {
          const outcome = executeResidentAction(resident.id, reply.executedAction);
          executedLabel = outcome.label;
          photoDataUrl = outcome.photoDataUrl;
        }

        const botEntry: ChatMessage = {
          id: `msg-r-${Date.now()}`,
          role: 'resident',
          speakerName: resident.name,
          text: reply.reply,
          innerThought: reply.innerThought,
          action: reply.action,
          executedActionLabel: executedLabel,
          photoDataUrl,
          timeLabel: formatWorldClock(worldRef.current.settings.timeMinutes),
        };

        setWorld((prev) => {
          const day = prev.settings.day;
          const time = prev.settings.timeMinutes;
          const nextResidents = prev.residents.map((r) => {
            if (r.id !== resident.id) return r;
            const updated = applyRelationshipDelta(r, {
              happinessDelta: reply.happinessDelta,
              trustDelta: reply.trustDelta,
              friendshipDelta: reply.friendshipDelta,
              fearDelta: reply.fearDelta,
              suspicionDelta: reply.suspicionDelta,
              believesPlayerIsGod: reply.believesPlayerIsGod,
              knowsAiOrSimulation: reply.knowsAiOrSimulation,
              relationSummary: reply.relationSummary,
              mood: reply.mood,
              actionLabel: reply.action,
              destinationId:
                reply.executedAction?.type === 'wait_here' || reply.executedAction?.type === 'take_photo'
                  ? r.targetLocationId
                  : reply.destinationId,
            });
            return {
              ...updated,
              innerThought: reply.innerThought || updated.innerThought,
              lastSpeech: reply.reply,
              speechTimer: 9,
              lastThoughtAt: Date.now(),
              chatHistory: [...r.chatHistory, botEntry],
              memories: reply.memoryToAdd
                ? pushMemory(
                    updated.memories,
                    createMemoryItem(
                      reply.memoryToAdd,
                      day,
                      time,
                      actionType === 'reveal_god' || actionType === 'show_miracle' ? 'god' : 'player',
                      actionType === 'reveal_god' ? 10 : 7
                    )
                  )
                : updated.memories,
            };
          });

          return {
            ...prev,
            residents: nextResidents,
            logs: appendLog(prev.logs, {
              day,
              timeMinutes: time,
              type: actionType === 'reveal_god' ? 'reveal' : 'player_chat',
              actorName: resident.name,
              text: reply.reply,
              innerThought: reply.innerThought,
            }),
          };
        });

        if (reply.believesPlayerIsGod && !resident.believesPlayerIsGod) {
          showToast(`${resident.name} اکنون باور دارد شما خدا هستید!`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'خطا در دریافت پاسخ هوش مصنوعی';
        setErrorMsg(msg);
      } finally {
        setChatBusy(false);
      }
    },
    [selectedResidentId, chatBusy, playerMode, showToast, executeResidentAction]
  );

  const handleLiveSpeech = useCallback((residentId: string, text: string) => {
    const clean = text.trim();
    if (!clean) return;
    setWorld((prev) => ({
      ...prev,
      residents: prev.residents.map((r) =>
        r.id === residentId ? { ...r, lastSpeech: clean, speechTimer: 8 } : r
      ),
    }));
  }, []);

  const handleCommitLiveTurn = useCallback(
    (residentId: string, role: 'player' | 'resident', text: string) => {
      const clean = text.trim();
      if (!clean) return;
      setWorld((prev) => {
        const target = prev.residents.find((r) => r.id === residentId);
        if (!target) return prev;
        const entry: ChatMessage = {
          id: `live-${role}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role,
          speakerName: role === 'player' ? prev.player.name || 'شما' : target.name,
          text: clean,
          timeLabel: formatWorldClock(prev.settings.timeMinutes),
        };
        return {
          ...prev,
          residents: prev.residents.map((r) =>
            r.id === residentId
              ? {
                  ...r,
                  chatHistory: [...r.chatHistory.slice(-49), entry],
                  ...(role === 'resident' ? { lastSpeech: clean, speechTimer: 8 } : {}),
                }
              : r
          ),
          logs:
            role === 'resident'
              ? appendLog(prev.logs, {
                  day: prev.settings.day,
                  timeMinutes: prev.settings.timeMinutes,
                  type: 'player_chat',
                  actorName: target.name,
                  text: `(تماس صوتی) ${clean}`,
                })
              : prev.logs,
        };
      });
    },
    []
  );

  const handleLiveCallEnded = useCallback(
    (residentId: string, exchangeCount: number) => {
      if (exchangeCount <= 0) return;
      setWorld((prev) => {
        const target = prev.residents.find((r) => r.id === residentId);
        if (!target) return prev;
        const mem = createMemoryItem(
          `با ${prev.player.name || 'یک همشهری'} گفتگوی صوتی زنده داشتم.`,
          prev.settings.day,
          prev.settings.timeMinutes,
          'player',
          7
        );
        return {
          ...prev,
          residents: prev.residents.map((r) =>
            r.id === residentId ? { ...r, memories: pushMemory(r.memories, mem) } : r
          ),
        };
      });
    },
    []
  );

  const handleTriggerEvent = useCallback(
    async (text: string, kind: 'event' | 'miracle' | 'sky_voice' | 'reveal_all') => {
      if (chatBusy) return;
      const snapshot = worldRef.current;
      setChatBusy(true);
      setErrorMsg(null);
      try {
        const result = await broadcastWorldEvent(
          {
            townName: snapshot.townName,
            settings: snapshot.settings,
            player: snapshot.player,
            recentEvents: snapshot.recentEvents,
          },
          snapshot.residents,
          text,
          kind
        );

        setWorld((prev) => {
          const day = prev.settings.day;
          const time = prev.settings.timeMinutes;
          const reactionMap = new Map(result.reactions.map((rx) => [rx.residentId, rx]));
          const nextResidents = prev.residents.map((r) => {
            const rx = reactionMap.get(r.id);
            if (!rx) return r;
            const updated = applyRelationshipDelta(r, {
              happinessDelta: rx.happinessDelta,
              trustDelta: rx.trustDelta,
              fearDelta: rx.fearDelta,
              suspicionDelta: rx.suspicionDelta,
              believesPlayerIsGod: rx.believesPlayerIsGod,
              mood: rx.mood,
              actionLabel: rx.action,
              destinationId: rx.destinationId,
            });
            return {
              ...updated,
              innerThought: rx.innerThought || updated.innerThought,
              lastSpeech: rx.speech || updated.lastSpeech,
              speechTimer: rx.speech ? 10 : updated.speechTimer,
              memories: rx.memoryToAdd
                ? pushMemory(updated.memories, createMemoryItem(rx.memoryToAdd, day, time, 'event', 9))
                : updated.memories,
            };
          });

          const nextLogs = [
            {
              id: `ev-${Date.now()}`,
              day,
              timeMinutes: time,
              type: kind === 'reveal_all' ? ('reveal' as const) : kind === 'miracle' ? ('miracle' as const) : ('event' as const),
              actorName: kind === 'sky_voice' ? 'صدای آسمان' : kind === 'reveal_all' ? 'آشکارسازی بزرگ' : 'رخداد جهان',
              text: `${text} — ${result.summary}`,
            },
            ...prev.logs,
          ].slice(0, 80);

          const nextRumors = addOrMergeRumor(prev.rumors, {
            text,
            originName: kind === 'sky_voice' ? 'صدای آسمان' : kind === 'reveal_all' ? 'آشکارسازی بزرگ' : 'اهالی میدان',
            kind: kind === 'event' ? 'gossip' : 'miracle',
            credibility: kind === 'event' ? 75 : 92,
            intensity: kind === 'event' ? 6 : 9,
            knownBy: prev.residents.map((r) => r.id),
            day,
            timeMinutes: time,
          });

          const nextShops = applyEventToEconomy(prev.shops, text, prev.settings.weather);
          const nextEvents = [...prev.recentEvents.slice(-5), text];
          sendCoopPatch({ recentEvents: nextEvents, rumors: nextRumors, shops: nextShops });

          return {
            ...prev,
            residents: nextResidents,
            logs: nextLogs,
            rumors: nextRumors,
            shops: nextShops,
            recentEvents: nextEvents,
          };
        });

        showToast('همه ساکنان واکنش نشان دادند.');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'خطا در اجرای رویداد در دنیا';
        setErrorMsg(msg);
      } finally {
        setChatBusy(false);
      }
    },
    [chatBusy, showToast]
  );

  const handleConsumeItem = useCallback(
    (item: InventoryItem) => {
      setWorld((prev) => ({
        ...prev,
        player: {
          ...prev.player,
          inventory: removeInventoryItem(prev.player.inventory, item.id),
        },
        logs: appendLog(prev.logs, {
          day: prev.settings.day,
          timeMinutes: prev.settings.timeMinutes,
          type: 'event',
          actorName: prev.player.name || 'شما',
          text: `${item.name} را مصرف کرد.`,
        }),
      }));
      showToast(`${item.name} مصرف شد.`);
    },
    [showToast]
  );

  const handleGiveItem = useCallback(
    async (item: InventoryItem, residentId: string) => {
      if (givingBusy) return;
      const snapshot = worldRef.current;
      const resident = snapshot.residents.find((r) => r.id === residentId);
      if (!resident) return;
      setGivingBusy(true);
      setErrorMsg(null);
      try {
        const reply = await giveItemToResident({
          world: {
            townName: snapshot.townName,
            settings: snapshot.settings,
            player: snapshot.player,
            recentEvents: snapshot.recentEvents,
            rumors: snapshot.rumors,
            groups: snapshot.groups,
          },
          resident,
          item,
          playerMode,
        });

        let executedLabel: string | undefined;
        let photoDataUrl: string | undefined;
        if (reply.executedAction && reply.executedAction.type !== 'none') {
          const outcome = executeResidentAction(resident.id, reply.executedAction);
          executedLabel = outcome.label;
          photoDataUrl = outcome.photoDataUrl;
        }

        const timeLabel = formatWorldClock(worldRef.current.settings.timeMinutes);
        const userEntry: ChatMessage = {
          id: `gift-p-${Date.now()}`,
          role: 'player',
          speakerName: snapshot.player.name || 'شما',
          text: `[تحویل شئ: ${item.name}]`,
          timeLabel,
        };
        const botEntry: ChatMessage = {
          id: `gift-r-${Date.now() + 1}`,
          role: 'resident',
          speakerName: resident.name,
          text: reply.reply,
          innerThought: reply.innerThought,
          action: reply.action,
          executedActionLabel: executedLabel,
          photoDataUrl,
          timeLabel,
        };

        setWorld((prev) => {
          const day = prev.settings.day;
          const time = prev.settings.timeMinutes;
          const nextRumors = reply.rumorToCreate?.text
            ? addOrMergeRumor(prev.rumors, {
                text: reply.rumorToCreate.text,
                originName: resident.name,
                kind: reply.rumorToCreate.kind,
                credibility: reply.rumorToCreate.credibility,
                knownBy: [resident.id],
                day,
                timeMinutes: time,
              })
            : prev.rumors;

          return {
            ...prev,
            rumors: nextRumors,
            player: {
              ...prev.player,
              inventory: removeInventoryItem(prev.player.inventory, item.id),
            },
            residents: prev.residents.map((r) => {
              if (r.id !== resident.id) return r;
              const updated = applyRelationshipDelta(r, {
                happinessDelta: reply.happinessDelta,
                trustDelta: reply.trustDelta,
                friendshipDelta: reply.friendshipDelta,
                suspicionDelta: reply.suspicionDelta,
                mood: reply.mood,
                actionLabel: reply.action,
                relationSummary: reply.relationSummary,
              });
              return {
                ...updated,
                activeGoal: applyGoalUpdate(updated.activeGoal, reply.goalUpdate, updated.targetLocationId),
                innerThought: reply.innerThought || updated.innerThought,
                lastSpeech: reply.reply,
                speechTimer: 9,
                lastThoughtAt: Date.now(),
                chatHistory: [...r.chatHistory.slice(-46), userEntry, botEntry],
                memories: reply.memoryToAdd
                  ? pushMemory(updated.memories, createMemoryItem(reply.memoryToAdd, day, time, 'player', 7))
                  : updated.memories,
              };
            }),
            logs: appendLog(prev.logs, {
              day,
              timeMinutes: time,
              type: 'player_chat',
              actorName: resident.name,
              text: `${prev.player.name || 'شما'} «${item.name}» را به ${resident.name} داد: «${reply.reply}»`,
              innerThought: reply.innerThought,
            }),
          };
        });

        setBagOpen(false);
        setSelectedResidentId(resident.id);
        showToast(`${item.name} به ${resident.name} تحویل داده شد!`);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'خطا در تحویل شئ');
      } finally {
        setGivingBusy(false);
      }
    },
    [givingBusy, playerMode, executeResidentAction, showToast]
  );

  const handleDeletePhoto = useCallback(
    (photoId: string) => {
      setWorld((prev) => ({
        ...prev,
        photos: (prev.photos ?? []).filter((p) => p.id !== photoId),
      }));
      setCloudPhotoIds((prev) => {
        const next = new Set(prev);
        next.delete(photoId);
        return next;
      });
      if (cloudUser) {
        void deletePhotoFromCloud(cloudUser, photoId);
      }
      showToast('عکس از آلبوم حذف شد.');
    },
    [cloudUser, showToast]
  );

  const handleGenerateResident = useCallback(
    async (hint: string) => {
      if (chatBusy) return;
      setChatBusy(true);
      setErrorMsg(null);
      try {
        const data = await generateNewResident(
          hint,
          worldRef.current.residents.map((r) => r.name)
        );
        const loc = getLocationById(data.locationId);
        const newResident: Resident = {
          id: `res-${Date.now()}`,
          name: data.name,
          age: data.age,
          job: data.job,
          appearance: {
            skin: '#e7bd99',
            hair: data.hairColor,
            shirt: data.shirtColor,
            pants: data.pantsColor,
            accent: '#e0a84b',
          },
          personality: data.personality,
          bio: data.bio,
          coreGoal: data.coreGoal,
          beliefAboutReality: 'یک انسان واقعی که در بام‌شهر زندگی می‌کند.',
          homeId: (data.locationId as LocationId) || 'plaza',
          currentLocationId: (data.locationId as LocationId) || 'plaza',
          targetLocationId: 'plaza',
          x: loc.x + (Math.random() - 0.5) * 4,
          z: loc.z + (Math.random() - 0.5) * 4,
          heading: 0,
          speed: 3.9,
          mood: data.mood,
          energy: 82,
          hunger: 30,
          happiness: 75,
          money: 350,
          innerThought: data.innerThought,
          lastSpeech: 'سلام! چه شهر آرام و زیبایی!',
          speechTimer: 8,
          actionLabel: data.actionLabel,
          believesPlayerIsGod: false,
          knowsAiOrSimulation: false,
          playerRelation: {
            trust: 40,
            friendship: 30,
            fear: 0,
            suspicion: 0,
            summary: 'تازه به شهر آمده و شما را یک همسایه عادی می‌بیند.',
          },
          relations: {},
          memories: [],
          chatHistory: [],
          lastThoughtAt: Date.now(),
        };

        setWorld((prev) => ({
          ...prev,
          residents: [...prev.residents, newResident],
          logs: appendLog(prev.logs, {
            day: prev.settings.day,
            timeMinutes: prev.settings.timeMinutes,
            type: 'god_edit',
            actorName: newResident.name,
            text: `ساکن جدید به بام‌شهر پیوست: ${newResident.name} (${newResident.job}).`,
          }),
        }));
        setSelectedResidentId(newResident.id);
        setGodPanelOpen(false);
        showToast(`${newResident.name} به بام‌شهر اضافه شد.`);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'خطا در خلق ساکن جدید');
      } finally {
        setChatBusy(false);
      }
    },
    [chatBusy, showToast]
  );

  const handleExportWorld = useCallback(() => {
    const blob = new Blob([serializeWorld(worldRef.current)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bamshahr-day-${worldRef.current.settings.day}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('فایل پشتیبان دنیا دانلود شد.');
  }, [showToast]);

  const handleResetWorld = useCallback(() => {
    const fresh = createInitialWorldState();
    setWorld(fresh);
    localStorage.removeItem(WORLD_STORAGE_KEY);
    setSelectedResidentId(null);
    setActiveInterior(null);
    setCloudPhotoIds(new Set());
    showToast('دنیا از نو ساخته شد.');
  }, [showToast]);

  const handleJoystickChange = useCallback((vec: { x: number; y: number }) => {
    engineRef.current?.setJoystickVector(vec.x, vec.y);
  }, []);

  // Periodic stall sales: autonomous residents buy player-listed items
  useEffect(() => {
    const id = window.setInterval(() => {
      if ((worldRef.current.playerStall?.length ?? 0) === 0) return;
      const outcome = tryResidentBuyFromStall(worldRef.current);
      if (outcome.buyerName && outcome.itemName) {
        setWorld(outcome.world);
        sendCoopPatch({ playerStall: outcome.world.playerStall });
        showToast(`${outcome.buyerName} «${outcome.itemName}» را به قیمت ${outcome.price} سکه از غرفه شما خرید!`);
      }
    }, 18000);
    return () => window.clearInterval(id);
  }, [sendCoopPatch, showToast]);

  const handleBuyFromShop = useCallback(
    (shopId: string, productId: string) => {
      const outcome = buyFromShop(worldRef.current, shopId, productId);
      if (!outcome.ok) {
        showToast(outcome.error);
        return;
      }
      setWorld(outcome.world);
      sendCoopPatch({ shops: outcome.world.shops });
      showToast(`«${outcome.itemName}» به قیمت ${outcome.price} سکه خریداری شد.`);
    },
    [sendCoopPatch, showToast]
  );

  const handleListStallItem = useCallback(
    (item: InventoryItem, price: number) => {
      const next = listItemOnStall(worldRef.current, item, price);
      setWorld(next);
      sendCoopPatch({ playerStall: next.playerStall });
      showToast(`«${item.name}» در غرفه شما گذاشته شد.`);
    },
    [sendCoopPatch, showToast]
  );

  const handleRemoveStallItem = useCallback(
    (stallItemId: string) => {
      const next = removeItemFromStall(worldRef.current, stallItemId);
      setWorld(next);
      sendCoopPatch({ playerStall: next.playerStall });
      showToast('کالا به کوله‌پشتی بازگردانده شد.');
    },
    [sendCoopPatch, showToast]
  );

  const handleCreateOrJoinRoom = useCallback(
    (roomId: string) => {
      const clean = roomId.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 16);
      if (clean.length < 3) return;
      setCoopRoomId(clean);
      try {
        const url = new URL(window.location.href);
        url.searchParams.set('room', clean);
        window.history.replaceState({}, '', url.toString());
      } catch {
        // Ignore history restrictions
      }
    },
    []
  );

  const handleLeaveRoom = useCallback(() => {
    setCoopRoomId(null);
    setCoopMessages([]);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('room');
      window.history.replaceState({}, '', url.toString());
    } catch {
      // Ignore history restrictions
    }
    showToast('از اتاق مشترک خارج شدید.');
  }, [showToast]);

  const handleSendCoopChat = useCallback((text: string) => {
    const ws = coopWsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'chat', text }));
    }
  }, []);

  const selectedResident = world.residents.find((r) => r.id === selectedResidentId) ?? null;
  const nearestResident =
    playerMode === 'human'
      ? findNearestResident(
          activeInterior
            ? world.residents.filter((r) => r.currentLocationId === activeInterior)
            : world.residents,
          world.player.x,
          world.player.z,
          6.2
        )
      : null;
  const nearbyEnterableLocation =
    playerMode === 'human' && !activeInterior
      ? WORLD_LOCATIONS.find(
          (loc) =>
            isEnterableLocation(loc.id) &&
            distance2D(world.player.x, world.player.z, loc.x, loc.z) <= loc.radius + 3.2
        ) ?? null
      : null;

  return (
    <main className="relative h-[100dvh] w-screen overflow-hidden bg-[#16202b] select-none" dir="rtl">
      {/* Dedicated isolated WebGL canvas host */}
      <div ref={canvasHostRef} className="absolute inset-0" />

      {/* Semantic Overhead Name Tags & Live Speech Bubbles */}
      <WorldLabelsOverlay
        projections={projections}
        peerProjections={peerProjections}
        playerMode={playerMode}
        onSelect={(id) => {
          setSelectedResidentId(id);
          setGodPanelOpen(false);
        }}
      />

      {/* Minimal Top Bar (< 15% mobile height) */}
      <header className="fixed top-0 inset-x-0 z-20 p-2 sm:p-4 flex items-center justify-between gap-1.5 sm:gap-2 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2.5 rounded-xl bg-[#131a23] border border-[#2c3849] px-2.5 sm:px-3 py-1.5 sm:py-2 text-[#f4f0e8] shadow-md min-w-0 shrink">
          <span className="font-bold text-xs sm:text-base whitespace-nowrap truncate">{world.townName}</span>
          <span className="text-[#5e6f82] text-xs">|</span>
          <span className="text-[11px] sm:text-xs text-[#cfd8e3] whitespace-nowrap">
            <span className="hidden sm:inline">روز {world.settings.day} · </span>
            <span dir="ltr" className="font-mono-num">{formatWorldClock(world.settings.timeMinutes)}</span>
          </span>
          <span className="hidden md:inline text-[11px] text-[#a8b5c4] whitespace-nowrap">
            · {SEASON_LABELS[world.settings.season]} · {WEATHER_LABELS[world.settings.weather]}
          </span>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Bag & Photo Album Button */}
          <button
            type="button"
            onClick={() => {
              setBagInitialTab((world.photos?.length ?? 0) > 0 ? 'photos' : 'bag');
              setBagOpen(true);
            }}
            title="کوله‌پشتی و آلبوم عکس"
            aria-label="کوله‌پشتی و آلبوم عکس"
            className="cursor-pointer min-h-[36px] sm:min-h-[38px] px-2 sm:px-2.5 rounded-xl bg-[#131a23] hover:bg-[#1d2735] border border-[#3a4a60] text-[#dce4ee] text-xs font-bold flex items-center gap-1 shadow-md"
          >
            {(world.photos?.length ?? 0) > 0 ? (
              <Camera className="h-3.5 w-3.5 text-[#f2c15a]" />
            ) : (
              <Backpack className="h-3.5 w-3.5 text-[#9fd4ff]" />
            )}
            <span dir="ltr" className="font-mono-num text-[11px]">
              {(world.player.inventory?.length ?? 0) + (world.photos?.length ?? 0)}
            </span>
          </button>

          <CloudSyncButton
            user={cloudUser}
            authReady={authReady}
            syncStatus={syncStatus}
            lastSyncedLabel={lastSyncedLabel}
            onSignIn={() => void handleCloudSignIn()}
            onSignOut={() => void handleCloudSignOut()}
            onManualSave={() => void handleManualCloudSave()}
            onManualLoad={() => void handleManualCloudLoad()}
          />
          <div className="hidden lg:block">
            <PWAInstallButton />
          </div>

          {/* God / Human Mode Toggle */}
          <div className="flex items-center rounded-xl bg-[#131a23] border border-[#2c3849] p-0.5 shadow-md">
            <button
              type="button"
              onClick={() => setPlayerMode('god')}
              className={`cursor-pointer min-h-[34px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-lg text-[11px] sm:text-xs font-bold whitespace-nowrap transition-colors ${
                playerMode === 'god' ? 'bg-[#e0a84b] text-[#141b24]' : 'text-[#aeb9c6] hover:text-white'
              }`}
            >
              خدا
            </button>
            <button
              type="button"
              onClick={() => {
                setPlayerMode('human');
                showToast(`به شکل ${world.player.name} وارد شهر شدید.`);
              }}
              className={`cursor-pointer min-h-[34px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-lg text-[11px] sm:text-xs font-bold whitespace-nowrap transition-colors ${
                playerMode === 'human' ? 'bg-[#2f8465] text-white' : 'text-[#aeb9c6] hover:text-white'
              }`}
            >
              انسان
            </button>
          </div>

          {/* Total Control Panel Button */}
          <button
            type="button"
            onClick={() => {
              setGodPanelOpen((v) => !v);
              if (!godPanelOpen) {
                setSelectedResidentId(null);
                setAutoStartVoice(false);
              }
            }}
            className="cursor-pointer min-h-[38px] sm:min-h-[42px] px-2.5 sm:px-3.5 rounded-xl bg-[#131a23]/92 hover:bg-[#1d2735] border border-[#e0a84b]/60 text-[#f5d388] text-[11px] sm:text-xs font-bold whitespace-nowrap shadow-md"
          >
            <span className="sm:hidden">کنترل</span>
            <span className="hidden sm:inline">پنل کنترل</span>
          </button>
        </div>
      </header>

      {/* Error Banner (never hides real API errors) */}
      {errorMsg && (
        <div className="fixed top-16 sm:top-20 left-1/2 -translate-x-1/2 z-40 w-[92vw] max-w-lg rounded-xl bg-[#4a1e1b] border border-[#c85346] px-4 py-2.5 text-xs text-[#ffe3df] flex items-center justify-between gap-3">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="cursor-pointer font-bold text-base leading-none px-1"
            aria-label="بستن پیام خطا"
          >
            ×
          </button>
        </div>
      )}

      {/* Camera Shutter Flash */}
      {cameraFlash && (
        <div className="fixed inset-0 z-50 bg-white/90 pointer-events-none transition-opacity duration-200" />
      )}

      {/* Active Lead / Follow Escort Navigation Banner */}
      {world.activeGuide && !errorMsg && (() => {
        const guideRes = world.residents.find((r) => r.id === world.activeGuide?.residentId);
        if (!guideRes) return null;
        const destName = getLocationById(world.activeGuide.destinationId).name;
        return (
          <div className="fixed top-[60px] sm:top-[72px] left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 rounded-xl bg-[#10241f] border border-[#3cd08f]/65 px-3 py-1.5 text-[11px] font-bold text-[#d8ffed] shadow-lg max-w-[92vw]">
            <span>
              {world.activeGuide.mode === 'lead'
                ? `${guideRes.name} در حال راهنمایی به «${destName}»`
                : `${guideRes.name} همراه شما می‌آید`}
            </span>
            <button
              type="button"
              onClick={() =>
                setWorld((prev) => ({
                  ...prev,
                  activeGuide: null,
                  residents: prev.residents.map((rr) =>
                    rr.id === guideRes.id ? { ...rr, activityState: 'working' } : rr
                  ),
                }))
              }
              className="cursor-pointer rounded-md bg-[#1d3e35] hover:bg-[#275246] px-1.5 py-0.5 text-[10px] text-[#fff]"
            >
              لغو
            </button>
          </div>
        );
      })()}

      {/* Polaroid Photo Captured Popup */}
      {recentPhoto && (
        <div className="fixed top-20 right-4 z-40 w-56 rounded-2xl bg-[#f7f4ee] text-[#1f2937] p-2 shadow-2xl border border-[#e5dfd3]">
          <button
            type="button"
            onClick={() => setRecentPhoto(null)}
            aria-label="بستن عکس"
            className="cursor-pointer absolute top-1 left-1 rounded-full bg-black/60 text-white p-1"
          >
            <X className="h-3 w-3" />
          </button>
          <img
            src={recentPhoto.dataUrl}
            alt={recentPhoto.caption}
            className="w-full h-32 object-cover rounded-xl bg-[#111827]"
          />
          <div className="mt-2 px-1 text-[11px] font-bold leading-snug">{recentPhoto.caption}</div>
          <div className="px-1 text-[10px] text-[#4b5563]">عکاس: {recentPhoto.photographerName}</div>
        </div>
      )}

      {/* Subtle Transient Toast */}
      {toast && !errorMsg && (
        <div
          className={`fixed ${
            activeInterior || world.activeGuide ? 'top-[108px] sm:top-[122px]' : 'top-16 sm:top-20'
          } left-1/2 -translate-x-1/2 z-30 rounded-xl bg-[#131a23]/94 border border-[#e0a84b]/60 px-4 py-2 text-xs font-bold text-[#f7dca1] max-w-[90vw] text-center shadow-lg`}
        >
          {toast}
        </div>
      )}

      {/* Enter / Exit 3D Building Interior Floating Pill */}
      {!godPanelOpen && !selectedResident && activeInterior && (
        <button
          type="button"
          onClick={() => {
            setActiveInterior(null);
            showToast('به فضای بیرونی بام‌شهر بازگشتید.');
          }}
          className="cursor-pointer fixed top-[58px] sm:top-[72px] left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 rounded-xl bg-[#2c2115] hover:bg-[#3d2d1b] border border-[#e0a84b]/70 px-3.5 py-2 text-xs font-bold text-[#f9dc98] shadow-lg"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>خروج از {getLocationById(activeInterior).name}</span>
        </button>
      )}
      {!godPanelOpen && !selectedResident && !activeInterior && nearbyEnterableLocation && (
        <button
          type="button"
          onClick={() => {
            setActiveInterior(nearbyEnterableLocation.id);
            showToast(`وارد ${nearbyEnterableLocation.name} شدید.`);
          }}
          className="cursor-pointer fixed bottom-24 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 rounded-xl bg-[#162721] hover:bg-[#1f372e] border border-[#49c593]/70 px-4 py-2 text-xs font-bold text-[#c9ffea] shadow-lg"
        >
          <DoorOpen className="h-4 w-4 text-[#6ef0bb]" />
          <span>ورود به {nearbyEnterableLocation.name}</span>
        </button>
      )}

      {/* Compact Side Utility Pills (Audio, Market, Co-op, 1P Camera) */}
      {!godPanelOpen && !selectedResident && (
        <div className="fixed top-[56px] sm:top-[72px] left-2 sm:left-4 z-20 flex flex-col items-start gap-1.5 pointer-events-auto">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setAudioEnabled((v) => !v)}
              title={audioEnabled ? 'قطع صدای محیط شهر' : 'فعال‌سازی صدای محیط شهر'}
              aria-label={audioEnabled ? 'قطع صدای محیط شهر' : 'فعال‌سازی صدای محیط شهر'}
              className={`cursor-pointer h-8 w-8 sm:h-9 sm:w-9 rounded-xl border flex items-center justify-center shadow-md ${
                audioEnabled
                  ? 'bg-[#173a31] border-[#44c995]/70 text-[#9cf0ce]'
                  : 'bg-[#131a23]/92 border-[#2f3d52] text-[#9fb0c4] hover:text-white'
              }`}
            >
              {audioEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => {
                setMarketInitialTab('shops');
                setMarketOpen(true);
              }}
              title="بازار و غرفه"
              className="cursor-pointer h-8 sm:h-9 px-2.5 rounded-xl bg-[#131a23]/92 hover:bg-[#1d2735] border border-[#e0a84b]/55 text-[#f7d88b] text-[11px] font-bold flex items-center gap-1 shadow-md"
            >
              <Store className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">بازار</span>
              <span dir="ltr" className="font-mono-num text-[10px]">
                {world.player.money ?? DEFAULT_PLAYER_MONEY}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setCoopOpen(true)}
              title="دعوت دوستان"
              className={`cursor-pointer h-8 sm:h-9 px-2.5 rounded-xl border text-[11px] font-bold flex items-center gap-1 shadow-md ${
                coopConnected
                  ? 'bg-[#153126] border-[#44c995]/75 text-[#9df3cf]'
                  : 'bg-[#131a23]/92 hover:bg-[#1d2735] border-[#32516b] text-[#9fd4ff]'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{coopConnected ? `آنلاین (${remotePeers.length + 1})` : 'دعوت'}</span>
              {coopConnected && (
                <span dir="ltr" className="sm:hidden font-mono-num text-[10px]">{remotePeers.length + 1}</span>
              )}
            </button>
          </div>
          {playerMode === 'human' && (
            <button
              type="button"
              onClick={() => {
                setCameraMode((m) => (m === 'third' ? 'first' : 'third'));
                showToast(cameraMode === 'third' ? 'دوربین اول‌شخص فعال شد؛ صفحه را بکشید تا اطراف را ببینید.' : 'دوربین سوم‌شخص فعال شد.');
              }}
              className={`cursor-pointer h-8 px-2.5 rounded-xl border text-[11px] font-bold flex items-center gap-1 shadow-md ${
                cameraMode === 'first'
                  ? 'bg-[#2f8465] border-[#7df0be]/70 text-white'
                  : 'bg-[#131a23]/92 border-[#344256] text-[#d6e0ea]'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              <span>{cameraMode === 'first' ? 'سوم‌شخص' : 'اول‌شخص'}</span>
            </button>
          )}
        </div>
      )}

      {/* Bottom Dock (when drawers are closed) */}
      {!godPanelOpen && !selectedResident && (
        <>
          {playerMode === 'god' ? (
            <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 rounded-2xl bg-[#131a23]/90 border border-[#2c3849] p-1.5 max-w-[96vw]">
              <button
                type="button"
                disabled={tickBusy}
                onClick={() => void triggerAutonomousTick()}
                className="cursor-pointer min-h-[40px] sm:min-h-[42px] px-2.5 sm:px-3.5 rounded-xl bg-[#e0a84b] hover:bg-[#ebb65e] text-[#141b24] text-[11px] sm:text-xs font-bold whitespace-nowrap disabled:opacity-50"
              >
                <span className="sm:hidden">{tickBusy ? 'تفکر...' : 'AI'}</span>
                <span className="hidden sm:inline">{tickBusy ? 'در حال تفکر...' : 'لحظه زندگی (AI)'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setGodPanelTab('social');
                  setGodPanelOpen(true);
                }}
                className="cursor-pointer min-h-[40px] sm:min-h-[42px] px-2.5 sm:px-3.5 rounded-xl bg-[#1a2936] hover:bg-[#24394c] text-[#9fd4ff] text-[11px] sm:text-xs font-bold whitespace-nowrap border border-[#32516b] flex items-center gap-1"
              >
                <Network className="h-3.5 w-3.5" />
                <span>روابط</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setGodPanelTab('events');
                  setGodPanelOpen(true);
                }}
                className="cursor-pointer min-h-[40px] sm:min-h-[42px] px-2.5 sm:px-3.5 rounded-xl bg-[#1d2735] hover:bg-[#273549] text-[#f4f0e8] text-[11px] sm:text-xs font-bold whitespace-nowrap border border-[#2f3d52]"
              >
                <span className="sm:hidden">معجزه</span>
                <span className="hidden sm:inline">معجزه و رویداد</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (activeInterior) {
                    setActiveInterior(null);
                  } else {
                    setActiveInterior('cafe');
                    showToast('وارد کافه آفتاب شدید.');
                  }
                }}
                className="cursor-pointer min-h-[40px] sm:min-h-[42px] px-2.5 sm:px-3 rounded-xl bg-[#1d2735] hover:bg-[#273549] text-[#f5d388] text-[11px] sm:text-xs font-bold whitespace-nowrap border border-[#e0a84b]/40 flex items-center gap-1"
              >
                <DoorOpen className="h-3.5 w-3.5" />
                <span className="sm:hidden">{activeInterior ? 'بیرون' : 'کافه'}</span>
                <span className="hidden sm:inline">{activeInterior ? 'خروج به شهر' : 'داخل کافه'}</span>
              </button>
            </div>
          ) : (
            <div className="fixed bottom-4 inset-x-4 z-20 flex items-end justify-between gap-3 pointer-events-none" dir="ltr">
              {/* Smooth 360° Analog Virtual Joystick on bottom-left */}
              <div className="pointer-events-auto">
                <VirtualJoystick onChange={handleJoystickChange} size={isTouchDevice ? 112 : 118} />
              </div>

              {/* Desktop hint or Talk-to-Nearest + 1-tap Live Voice button on right */}
              <div className="pointer-events-auto flex items-center gap-2 ml-auto" dir="rtl">
                {nearestResident ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setAutoStartVoice(true);
                        setSelectedResidentId(nearestResident.id);
                      }}
                      title={`تماس صوتی زنده با ${nearestResident.name}`}
                      aria-label={`تماس صوتی زنده با ${nearestResident.name}`}
                      className="cursor-pointer min-h-[48px] min-w-[48px] rounded-2xl bg-[#173a31] hover:bg-[#205144] text-[#9cf0ce] border border-[#3cd08f]/60 shadow-lg flex items-center justify-center"
                    >
                      <Mic className="h-5 w-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAutoStartVoice(false);
                        setSelectedResidentId(nearestResident.id);
                      }}
                      className="cursor-pointer min-h-[48px] px-5 rounded-2xl bg-[#2f8465] hover:bg-[#389b77] text-white text-sm font-bold border border-[#f8f5ef]/35 shadow-lg"
                    >
                      گفتگو با {nearestResident.name}
                    </button>
                  </>
                ) : (
                  <div className="hidden sm:block rounded-xl bg-[#131a23]/86 border border-[#2c3849] px-3.5 py-2 text-xs text-[#cfd8e3]">
                    {cameraMode === 'first'
                      ? 'با جویستیک/WASD حرکت کنید و صفحه را برای چرخش دوربین بکشید'
                      : 'با جویستیک، کلیدهای WASD یا کلیک روی زمین حرکت کنید'}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* God Total Control Panel */}
      {godPanelOpen && (
        <GodPanel
          world={world}
          busy={chatBusy}
          initialTab={godPanelTab}
          onClose={() => setGodPanelOpen(false)}
          onUpdateSettings={handleUpdateSettings}
          onUpdatePlayer={handleUpdatePlayer}
          onTriggerEvent={handleTriggerEvent}
          onSelectResident={(id) => {
            setSelectedResidentId(id);
            setGodPanelOpen(false);
            engineRef.current?.focusResident(id);
          }}
          onGenerateResident={handleGenerateResident}
          onTriggerAutoTick={(aId, bId) => triggerAutonomousTick(aId, bId)}
          onExportWorld={handleExportWorld}
          onResetWorld={handleResetWorld}
        />
      )}

      {/* Resident Chat / Live Voice / Mind / Full Edit Drawer */}
      {selectedResident && (
        <ResidentDrawer
          resident={selectedResident}
          allResidents={world.residents}
          playerMode={playerMode}
          worldContext={{
            townName: world.townName,
            settings: world.settings,
            player: world.player,
            recentEvents: world.recentEvents,
          }}
          autoStartVoice={autoStartVoice}
          busy={chatBusy}
          onClose={() => {
            setSelectedResidentId(null);
            setAutoStartVoice(false);
          }}
          onFocus={(id) => engineRef.current?.focusResident(id)}
          onEnterBuilding={(locId) => {
            setActiveInterior(locId);
            showToast(`وارد ${getLocationById(locId).name} شدید.`);
          }}
          onSendMessage={handleSendMessage}
          onLiveSpeech={handleLiveSpeech}
          onCommitLiveTurn={handleCommitLiveTurn}
          onExecuteLiveAction={(id, act) => executeResidentAction(id, act).summary}
          onLiveCallEnded={handleLiveCallEnded}
          onUpdateResident={handleUpdateResident}
          onInjectMemory={handleInjectMemory}
          onDeleteMemory={handleDeleteMemory}
          onWipeGodAwareness={handleWipeGodAwareness}
          onForceConverse={(a, b) => void triggerAutonomousTick(a, b)}
          onDeleteResident={handleDeleteResident}
        />
      )}

      {/* Player Bag & Real Photo Album Modal */}
      {bagOpen && (
        <BagAndAlbumModal
          inventory={world.player.inventory ?? []}
          photos={world.photos ?? []}
          residents={world.residents}
          nearestResidentId={nearestResident?.id ?? null}
          cloudPhotoIds={cloudPhotoIds}
          givingBusy={givingBusy}
          initialTab={bagInitialTab}
          onConsumeItem={handleConsumeItem}
          onGiveItem={handleGiveItem}
          onDeletePhoto={handleDeletePhoto}
          onClose={() => setBagOpen(false)}
        />
      )}

      {/* Dynamic Market & Player Stall Modal */}
      {marketOpen && (
        <MarketModal
          shops={world.shops ?? createInitialShops()}
          playerStall={world.playerStall ?? []}
          inventory={world.player.inventory ?? []}
          playerMoney={world.player.money ?? DEFAULT_PLAYER_MONEY}
          weather={world.settings.weather}
          season={world.settings.season}
          nearbyLocationId={activeInterior ?? nearbyEnterableLocation?.id ?? null}
          initialTab={marketInitialTab}
          onBuy={handleBuyFromShop}
          onListItem={handleListStallItem}
          onRemoveStallItem={handleRemoveStallItem}
          onClose={() => setMarketOpen(false)}
        />
      )}

      {/* Shared Multiplayer Invite-Link Modal */}
      {coopOpen && (
        <CoopModal
          roomId={coopRoomId}
          connected={coopConnected}
          peers={remotePeers}
          messages={coopMessages}
          playerName={world.player.name || 'شما'}
          onCreateOrJoinRoom={handleCreateOrJoinRoom}
          onLeaveRoom={handleLeaveRoom}
          onSendChat={handleSendCoopChat}
          onClose={() => setCoopOpen(false)}
        />
      )}
    </main>
  );
}
