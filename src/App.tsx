import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { Mic } from 'lucide-react';
import { CloudSyncButton, type SyncStatus } from './components/CloudSyncButton';
import { GodPanel } from './components/GodPanel';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ResidentDrawer } from './components/ResidentDrawer';
import { VirtualJoystick } from './components/VirtualJoystick';
import { WorldLabelsOverlay } from './components/WorldLabelsOverlay';
import {
  computeWorldSyncHash,
  ensureUserProfile,
  loadWorldFromCloud,
  saveWorldToCloud,
  subscribeToCloudWorld,
} from './lib/cloudSync';
import { auth, googleProvider } from './lib/firebase';
import {
  SEASON_LABELS,
  WEATHER_LABELS,
  WORLD_STORAGE_KEY,
  createInitialWorldState,
  getLocationById,
} from './world/config';
import {
  broadcastWorldEvent,
  checkServerHealth,
  generateNewResident,
  runAutonomousTick,
  sendChatToResident,
} from './world/api';
import { LivingWorldEngine } from './world/engine';
import {
  advanceWorldClock,
  appendLog,
  applyRelationshipDelta,
  createMemoryItem,
  deserializeWorld,
  distance2D,
  findNearestResident,
  formatWorldClock,
  isResidentAtTarget,
  pickNextAutonomousDestination,
  pushMemory,
  serializeWorld,
  stepResidentMovement,
  wipeGodAwareness,
} from './world/simulation';
import type {
  ChatMessage,
  LocationId,
  PlayerAvatar,
  PlayerMode,
  Resident,
  ResidentProjection,
  WorldSettings,
  WorldState,
} from './world/types';

function loadInitialWorld(): WorldState {
  const saved = deserializeWorld(localStorage.getItem(WORLD_STORAGE_KEY));
  if (!saved) return createInitialWorldState();
  return {
    ...saved,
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
  const [projections, setProjections] = useState<ResidentProjection[]>([]);
  const [chatBusy, setChatBusy] = useState<boolean>(false);
  const [tickBusy, setTickBusy] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [hasServerKey, setHasServerKey] = useState<boolean>(true);
  const [isTouchDevice, setIsTouchDevice] = useState<boolean>(false);
  const nextMoveAtRef = useRef<Record<string, number>>({});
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
        return;
      }

      setSyncStatus('saving');
      try {
        await ensureUserProfile(user);
        const remote = await loadWorldFromCloud(user);
        if (remote) {
          lastSavedHashRef.current = computeWorldSyncHash(remote.world);
          lastCloudWriteMsRef.current = remote.updatedAtMs;
          setWorld(remote.world);
          setLastSyncedLabel(formatWorldClock(remote.world.settings.timeMinutes));
          setSyncStatus('synced');
        } else {
          const ts = await saveWorldToCloud(user, worldRef.current);
          lastSavedHashRef.current = computeWorldSyncHash(worldRef.current);
          lastCloudWriteMsRef.current = ts;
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
          setWorld(remoteWorld);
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
    });
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Sync latest React state into Three.js engine
  useEffect(() => {
    engineRef.current?.syncWorld(world, playerMode, selectedResidentId);
  }, [world, playerMode, selectedResidentId]);

  // Fast living simulation loop (clock + brisk resident roaming + non-stop autonomous schedule)
  useEffect(() => {
    const dt = 0.12;
    const id = window.setInterval(() => {
      const now = Date.now();
      setWorld((prev) => {
        const nextSettings = advanceWorldClock(prev.settings, dt);
        const nextResidents = prev.residents.map((r) => {
          let current = stepResidentMovement(r, dt, nextSettings.freezeAllResidents, nextSettings.gravity);
          if (!nextSettings.freezeAllResidents && isResidentAtTarget(current)) {
            const readyAt = nextMoveAtRef.current[current.id];
            if (!readyAt) {
              // Brief natural stop before heading to a new spot
              nextMoveAtRef.current[current.id] = now + 2600 + Math.random() * 2800;
            } else if (now >= readyAt) {
              const nextDest = pickNextAutonomousDestination(current, prev.residents, nextSettings.timeMinutes);
              const nextLoc = getLocationById(nextDest);
              nextMoveAtRef.current[current.id] = 0;
              current = {
                ...current,
                targetLocationId: nextDest,
                actionLabel: `در حال رفتن به ${nextLoc.name}`,
              };
            }
          } else if (nextMoveAtRef.current[current.id]) {
            nextMoveAtRef.current[current.id] = 0;
          }
          return current;
        });
        return { ...prev, settings: nextSettings, residents: nextResidents };
      });
    }, 120);
    return () => window.clearInterval(id);
  }, []);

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
          },
          resident,
          partner
        );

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
                const currScore = nextRelations[partner.id]?.score ?? 50;
                nextRelations[partner.id] = {
                  score: Math.max(-100, Math.min(100, currScore + (res.relationDelta ?? 0))),
                  note: res.relationNote || nextRelations[partner.id]?.note || 'گفتگو کردند',
                };
              }
              return {
                ...updated,
                relations: nextRelations,
                innerThought: res.innerThought || updated.innerThought,
                lastSpeech: res.speech || updated.lastSpeech,
                speechTimer: res.speech ? 8.5 : updated.speechTimer,
                lastThoughtAt: Date.now(),
                memories: res.memoryToAdd
                  ? pushMemory(updated.memories, createMemoryItem(res.memoryToAdd, day, time, partner ? 'resident' : 'life', 5))
                  : updated.memories,
              };
            }
            if (partner && r.id === partner.id && res.partnerSpeech) {
              return {
                ...r,
                lastSpeech: res.partnerSpeech,
                speechTimer: 8.5,
                lastThoughtAt: Date.now(),
                memories: res.partnerMemoryToAdd
                  ? pushMemory(r.memories, createMemoryItem(res.partnerMemoryToAdd, day, time, 'resident', 5))
                  : r.memories,
              };
            }
            return r;
          });

          const nextLogs = appendLog(prev.logs, {
            day,
            timeMinutes: time,
            type: partner && res.partnerSpeech ? 'conversation' : 'thought',
            actorName: resident!.name,
            secondaryName: partner && res.partnerSpeech ? partner.name : undefined,
            text:
              partner && res.partnerSpeech
                ? `«${res.speech}» — ${partner.name}: «${res.partnerSpeech}»`
                : res.speech
                  ? `«${res.speech}»`
                  : res.action,
            innerThought: res.innerThought,
          });
          return { ...prev, residents: nextResidents, logs: nextLogs };
        });

        if (forcedAId && forcedBId) {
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
      return { ...prev, settings: nextSettings, logs: nextLogs, recentEvents: nextEvents };
    });
  }, []);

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
          },
          resident: { ...resident, chatHistory: [...resident.chatHistory, userEntry] },
          message,
          actionType,
          playerMode,
          miracleDescription,
        });

        const botEntry: ChatMessage = {
          id: `msg-r-${Date.now()}`,
          role: 'resident',
          speakerName: resident.name,
          text: reply.reply,
          innerThought: reply.innerThought,
          action: reply.action,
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
              destinationId: reply.destinationId,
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
    [selectedResidentId, chatBusy, playerMode, showToast]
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

          return {
            ...prev,
            residents: nextResidents,
            logs: nextLogs,
            recentEvents: [...prev.recentEvents.slice(-5), text],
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
    showToast('دنیا از نو ساخته شد.');
  }, [showToast]);

  const handleJoystickChange = useCallback((vec: { x: number; y: number }) => {
    engineRef.current?.setJoystickVector(vec.x, vec.y);
  }, []);

  const selectedResident = world.residents.find((r) => r.id === selectedResidentId) ?? null;
  const nearestResident =
    playerMode === 'human'
      ? findNearestResident(world.residents, world.player.x, world.player.z, 6.2)
      : null;

  return (
    <main className="relative h-[100dvh] w-screen overflow-hidden bg-[#16202b] select-none" dir="rtl">
      {/* Dedicated isolated WebGL canvas host */}
      <div ref={canvasHostRef} className="absolute inset-0" />

      {/* Semantic Overhead Name Tags & Live Speech Bubbles */}
      <WorldLabelsOverlay
        projections={projections}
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

      {/* Subtle Transient Toast */}
      {toast && !errorMsg && (
        <div className="fixed top-16 sm:top-20 left-1/2 -translate-x-1/2 z-30 rounded-xl bg-[#131a23]/94 border border-[#e0a84b]/60 px-4 py-2 text-xs font-bold text-[#f7dca1] max-w-[90vw] text-center">
          {toast}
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
                className="cursor-pointer min-h-[40px] sm:min-h-[42px] px-3 sm:px-3.5 rounded-xl bg-[#e0a84b] hover:bg-[#ebb65e] text-[#141b24] text-[11px] sm:text-xs font-bold whitespace-nowrap disabled:opacity-50"
              >
                <span className="sm:hidden">{tickBusy ? 'تفکر...' : 'لحظه AI'}</span>
                <span className="hidden sm:inline">{tickBusy ? 'در حال تفکر...' : 'لحظه زندگی (AI)'}</span>
              </button>
              <button
                type="button"
                onClick={() => setGodPanelOpen(true)}
                className="cursor-pointer min-h-[40px] sm:min-h-[42px] px-3 sm:px-3.5 rounded-xl bg-[#1d2735] hover:bg-[#273549] text-[#f4f0e8] text-[11px] sm:text-xs font-bold whitespace-nowrap border border-[#2f3d52]"
              >
                <span className="sm:hidden">معجزه</span>
                <span className="hidden sm:inline">معجزه و رویداد</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (world.residents[0]) {
                    setAutoStartVoice(false);
                    setSelectedResidentId(world.residents[0].id);
                  }
                }}
                className="cursor-pointer min-h-[40px] sm:min-h-[42px] px-3 sm:px-3.5 rounded-xl bg-[#1d2735] hover:bg-[#273549] text-[#f4f0e8] text-[11px] sm:text-xs font-bold whitespace-nowrap border border-[#2f3d52]"
              >
                ساکنان ({world.residents.length})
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
                    با جویستیک، کلیدهای WASD یا کلیک روی زمین حرکت کنید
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
          onTriggerAutoTick={() => triggerAutonomousTick()}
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
          onSendMessage={handleSendMessage}
          onLiveSpeech={handleLiveSpeech}
          onCommitLiveTurn={handleCommitLiveTurn}
          onLiveCallEnded={handleLiveCallEnded}
          onUpdateResident={handleUpdateResident}
          onInjectMemory={handleInjectMemory}
          onDeleteMemory={handleDeleteMemory}
          onWipeGodAwareness={handleWipeGodAwareness}
          onForceConverse={(a, b) => void triggerAutonomousTick(a, b)}
          onDeleteResident={handleDeleteResident}
        />
      )}
    </main>
  );
}
