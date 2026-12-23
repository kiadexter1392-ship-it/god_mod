import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, PhoneOff, Volume2 } from 'lucide-react';
import { SEASON_LABELS, WEATHER_LABELS, getLocationById } from '../world/config';
import { formatWorldClock } from '../world/simulation';
import type { ExecutedAction, PlayerAvatar, PlayerMode, Resident, WorldSettings } from '../world/types';

export interface LiveWorldContext {
  townName: string;
  settings: WorldSettings;
  player: PlayerAvatar;
  recentEvents: string[];
}

interface LiveCallPanelProps {
  resident: Resident;
  playerMode: PlayerMode;
  worldContext: LiveWorldContext;
  autoStart?: boolean;
  onLiveSpeech: (residentId: string, text: string) => void;
  onCommitTurn: (residentId: string, role: 'player' | 'resident', text: string) => void;
  onExecuteAction: (residentId: string, action: ExecutedAction) => string;
  onCallEnded: (residentId: string, exchangeCount: number) => void;
  onCloseCall: () => void;
}

const VOICE_OPTIONS = [
  { id: 'Kore', label: 'کوره (ملایم و زنانه)' },
  { id: 'Zephyr', label: 'زفیر (گرم و آرام)' },
  { id: 'Puck', label: 'پاک (پرانرژی)' },
  { id: 'Charon', label: 'کارون (عمیق و مردانه)' },
  { id: 'Fenrir', label: 'فنریر (رسا و مردانه)' },
];

const FEMALE_HINT_NAMES = ['سارا', 'نگار', 'پریسا', 'مریم', 'زهرا', 'نازنین', 'مهسا', 'مینا', 'الهام', 'لیلا', 'هستی', 'رها', 'یاس', 'شیما', 'آرزو', 'فرناز', 'نرگس', 'النا'];

function guessDefaultVoice(resident: Resident): string {
  const firstName = resident.name.trim().split(/\s+/)[0] ?? '';
  if (FEMALE_HINT_NAMES.some((f) => firstName.includes(f))) {
    return resident.id.charCodeAt(0) % 2 === 0 ? 'Kore' : 'Zephyr';
  }
  const maleVoices = ['Charon', 'Fenrir', 'Puck'];
  const hash = resident.name.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  return maleVoices[hash % maleVoices.length];
}

function uint8ToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function float32ToPcm16Base64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i += 1) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return uint8ToBase64(new Uint8Array(int16.buffer));
}

const PCM_WORKLET_CODE = `
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Int16Array(640); // 40ms @ 16kHz
    this.pos = 0;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      const s = Math.max(-1, Math.min(1, ch[i]));
      this.buf[this.pos++] = s < 0 ? s * 0x8000 : s * 0x7fff;
      if (this.pos >= this.buf.length) {
        const out = this.buf.slice(0);
        this.port.postMessage(out.buffer, [out.buffer]);
        this.pos = 0;
      }
    }
    return true;
  }
}
registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
`;

function base64Pcm24ToAudioBuffer(ctx: AudioContext, base64: string): AudioBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const audioBuffer = ctx.createBuffer(1, int16.length, 24000);
  const channel = audioBuffer.getChannelData(0);
  for (let i = 0; i < int16.length; i += 1) {
    channel[i] = int16[i] / 0x8000;
  }
  return audioBuffer;
}

export function LiveCallPanel({
  resident,
  playerMode,
  worldContext,
  autoStart = false,
  onLiveSpeech,
  onCommitTurn,
  onExecuteAction,
  onCallEnded,
  onCloseCall,
}: LiveCallPanelProps) {
  const [voice, setVoice] = useState<string>(() => guessDefaultVoice(resident));
  const [status, setStatus] = useState<'idle' | 'connecting' | 'live' | 'error'>('idle');
  const [muted, setMuted] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [liveUserDraft, setLiveUserDraft] = useState('');
  const [liveModelDraft, setLiveModelDraft] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<AudioNode | null>(null);
  const workletUrlRef = useRef<string | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const mutedRef = useRef<boolean>(false);
  const userDraftRef = useRef<string>('');
  const modelDraftRef = useRef<string>('');
  const lastLiveSpeechPushRef = useRef<number>(0);
  const lastDraftUiPushRef = useRef<number>(0);
  const exchangeCountRef = useRef<number>(0);
  const callActiveRef = useRef<boolean>(false);
  const autoStartedRef = useRef<boolean>(false);

  const residentRef = useRef<Resident>(resident);
  residentRef.current = resident;
  const worldContextRef = useRef<LiveWorldContext>(worldContext);
  worldContextRef.current = worldContext;
  const onLiveSpeechRef = useRef(onLiveSpeech);
  onLiveSpeechRef.current = onLiveSpeech;
  const onCommitTurnRef = useRef(onCommitTurn);
  onCommitTurnRef.current = onCommitTurn;
  const onExecuteActionRef = useRef(onExecuteAction);
  onExecuteActionRef.current = onExecuteAction;
  const onCallEndedRef = useRef(onCallEnded);
  onCallEndedRef.current = onCallEnded;

  mutedRef.current = muted;

  const flushUserDraft = useCallback(() => {
    const text = userDraftRef.current.trim();
    if (!text) return;
    userDraftRef.current = '';
    setLiveUserDraft('');
    exchangeCountRef.current += 1;
    onCommitTurnRef.current(residentRef.current.id, 'player', text);
  }, []);

  const flushModelDraft = useCallback(() => {
    const text = modelDraftRef.current.trim();
    if (!text) return;
    modelDraftRef.current = '';
    setLiveModelDraft('');
    exchangeCountRef.current += 1;
    onCommitTurnRef.current(residentRef.current.id, 'resident', text);
  }, []);

  const stopResources = useCallback(() => {
    try {
      processorRef.current?.disconnect();
    } catch {
      // Ignore
    }
    processorRef.current = null;
    if (workletUrlRef.current) {
      URL.revokeObjectURL(workletUrlRef.current);
      workletUrlRef.current = null;
    }

    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }

    try {
      void inputCtxRef.current?.close();
    } catch {
      // Ignore
    }
    inputCtxRef.current = null;

    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // Ignore
      }
    }
    activeSourcesRef.current.clear();

    try {
      void outputCtxRef.current?.close();
    } catch {
      // Ignore
    }
    outputCtxRef.current = null;

    const ws = wsRef.current;
    wsRef.current = null;
    if (ws) {
      try {
        ws.close();
      } catch {
        // Ignore
      }
    }
    setIsSpeaking(false);
  }, []);

  const endCall = useCallback(
    (notifyClose = false) => {
      const wasActive = callActiveRef.current;
      callActiveRef.current = false;
      flushUserDraft();
      flushModelDraft();
      stopResources();
      setStatus('idle');
      if (wasActive && exchangeCountRef.current > 0) {
        onCallEndedRef.current(residentRef.current.id, exchangeCountRef.current);
      }
      exchangeCountRef.current = 0;
      if (notifyClose) {
        onCloseCall();
      }
    },
    [flushUserDraft, flushModelDraft, stopResources, onCloseCall]
  );

  const startCall = useCallback(async () => {
    stopResources();
    setErrorMsg(null);
    userDraftRef.current = '';
    modelDraftRef.current = '';
    exchangeCountRef.current = 0;
    setLiveUserDraft('');
    setLiveModelDraft('');
    setStatus('connecting');
    callActiveRef.current = true;

    const res = residentRef.current;
    const wc = worldContextRef.current;
    const loc = getLocationById(res.currentLocationId);

    try {
      // Create AudioContexts immediately inside click gesture for lowest startup latency
      const inputCtx = new AudioContext({ sampleRate: 16000, latencyHint: 'interactive' });
      const outputCtx = new AudioContext({ sampleRate: 24000, latencyHint: 'interactive' });
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;
      void inputCtx.resume();
      void outputCtx.resume();

      // Open WebSocket & request microphone IN PARALLEL (cuts connect time ~2x)
      const micPromise = navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          sampleRate: 16000,
          channelCount: 1,
        },
      });

      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(`${proto}://${location.host}/api/live`);
      wsRef.current = ws;

      let micReadyStream: MediaStream | null = null;
      let serverReady = false;
      let captureStarted = false;

      const startMicCapture = async () => {
        if (captureStarted || !serverReady || !micReadyStream || !callActiveRef.current) return;
        captureStarted = true;
        setStatus('live');
        const source = inputCtx.createMediaStreamSource(micReadyStream);

        if (inputCtx.audioWorklet) {
          try {
            const url = URL.createObjectURL(new Blob([PCM_WORKLET_CODE], { type: 'application/javascript' }));
            workletUrlRef.current = url;
            await inputCtx.audioWorklet.addModule(url);
            if (!callActiveRef.current || ws.readyState !== WebSocket.OPEN) return;
            const node = new AudioWorkletNode(inputCtx, 'pcm-capture-processor');
            node.port.onmessage = (ev: MessageEvent<ArrayBuffer>) => {
              if (ws.readyState !== WebSocket.OPEN || mutedRef.current) return;
              ws.send(JSON.stringify({ audio: uint8ToBase64(new Uint8Array(ev.data)) }));
            };
            processorRef.current = node;
            source.connect(node);
            return;
          } catch {
            // Fall through to low-buffer ScriptProcessor fallback
          }
        }

        const processor = inputCtx.createScriptProcessor(1024, 1, 1);
        processorRef.current = processor;
        processor.onaudioprocess = (e) => {
          if (ws.readyState !== WebSocket.OPEN || mutedRef.current) return;
          const base64 = float32ToPcm16Base64(e.inputBuffer.getChannelData(0));
          ws.send(JSON.stringify({ audio: base64 }));
        };
        source.connect(processor);
        processor.connect(inputCtx.destination);
      };

      micPromise
        .then((stream) => {
          if (!callActiveRef.current) {
            for (const t of stream.getTracks()) t.stop();
            return;
          }
          streamRef.current = stream;
          micReadyStream = stream;
          void startMicCapture();
        })
        .catch((err) => {
          if (!callActiveRef.current) return;
          setErrorMsg(
            err instanceof Error && /denied|permission/i.test(err.message)
              ? 'دسترسی میکروفون رد شد. لطفاً اجازه میکروفون را در مرورگر فعال کنید.'
              : 'دسترسی به میکروفون انجام نشد.'
          );
          callActiveRef.current = false;
          stopResources();
          setStatus('error');
        });

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'init',
            voice,
            speakerName: res.name,
            age: res.age,
            job: res.job,
            personality: res.personality,
            bio: res.bio,
            coreGoal: res.coreGoal,
            activeGoal: res.activeGoal
              ? {
                  title: res.activeGoal.title,
                  reason: res.activeGoal.reason,
                  progress: res.activeGoal.progress,
                  destinationId: res.activeGoal.destinationId,
                  status: res.activeGoal.status,
                }
              : null,
            mood: res.mood,
            actionLabel: res.actionLabel,
            locationName: loc.name,
            beliefAboutReality: res.beliefAboutReality,
            believesPlayerIsGod: res.believesPlayerIsGod,
            knowsAiOrSimulation: res.knowsAiOrSimulation,
            relationSummary: res.playerRelation.summary,
            friendship: res.playerRelation.friendship,
            trust: res.playerRelation.trust,
            suspicion: res.playerRelation.suspicion,
            fear: res.playerRelation.fear,
            playerName: wc.player.name || 'غریبه',
            playerMode,
            memories: res.memories.slice(-4).map((m) => m.text),
            recentChat: res.chatHistory.slice(-4).map((m) => ({
              speaker: m.speakerName,
              text: m.text,
            })),
            worldContext: {
              townName: wc.townName,
              day: wc.settings.day,
              timeLabel: formatWorldClock(wc.settings.timeMinutes),
              season: SEASON_LABELS[wc.settings.season],
              weather: WEATHER_LABELS[wc.settings.weather],
              gravity: wc.settings.gravity,
              recentEvents: wc.recentEvents.slice(-2),
            },
          })
        );
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            ready?: boolean;
            audio?: string;
            inputTranscript?: string;
            outputTranscript?: string;
            toolCall?: { id: string; name: string; args?: Record<string, unknown> };
            turnComplete?: boolean;
            interrupted?: boolean;
            error?: string;
            closed?: boolean;
          };

          if (msg.toolCall && msg.toolCall.id && msg.toolCall.name) {
            const args = msg.toolCall.args ?? {};
            const action: ExecutedAction = {
              type: msg.toolCall.name as ExecutedAction['type'],
              destinationId: typeof args.destinationId === 'string' ? (args.destinationId as ExecutedAction['destinationId']) : undefined,
              itemName: typeof args.itemName === 'string' ? args.itemName : undefined,
              itemDesc: typeof args.itemDesc === 'string' ? args.itemDesc : undefined,
              itemKind: typeof args.itemKind === 'string' ? (args.itemKind as ExecutedAction['itemKind']) : undefined,
              photoCaption: typeof args.caption === 'string' ? args.caption : undefined,
              goalReason: typeof args.reason === 'string' ? args.reason : undefined,
            };
            const resultText = onExecuteActionRef.current(residentRef.current.id, action);
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  type: 'toolResponse',
                  id: msg.toolCall.id,
                  name: msg.toolCall.name,
                  result: resultText,
                })
              );
            }
          }

          if (msg.error) {
            setErrorMsg(msg.error);
            flushUserDraft();
            flushModelDraft();
            callActiveRef.current = false;
            stopResources();
            setStatus('error');
            return;
          }

          if (msg.ready) {
            serverReady = true;
            void startMicCapture();
          }

          const nowMs = performance.now();
          if (msg.inputTranscript) {
            const chunk = msg.inputTranscript.trim();
            if (chunk) {
              if (modelDraftRef.current.trim()) flushModelDraft();
              userDraftRef.current = `${userDraftRef.current} ${chunk}`.trim();
              if (nowMs - lastDraftUiPushRef.current > 80) {
                lastDraftUiPushRef.current = nowMs;
                setLiveUserDraft(userDraftRef.current);
              }
            }
          }

          if (msg.outputTranscript) {
            const chunk = msg.outputTranscript.trim();
            if (chunk) {
              if (userDraftRef.current.trim()) flushUserDraft();
              modelDraftRef.current = `${modelDraftRef.current} ${chunk}`.trim();
              if (nowMs - lastDraftUiPushRef.current > 80) {
                lastDraftUiPushRef.current = nowMs;
                setLiveModelDraft(modelDraftRef.current);
              }
              if (nowMs - lastLiveSpeechPushRef.current > 240) {
                lastLiveSpeechPushRef.current = nowMs;
                onLiveSpeechRef.current(residentRef.current.id, modelDraftRef.current);
              }
            }
          }

          if (msg.turnComplete) {
            if (modelDraftRef.current.trim()) {
              onLiveSpeechRef.current(residentRef.current.id, modelDraftRef.current.trim());
            }
            flushUserDraft();
            flushModelDraft();
          }

          if (msg.interrupted) {
            for (const src of activeSourcesRef.current) {
              try {
                src.stop();
              } catch {
                // Ignore
              }
            }
            activeSourcesRef.current.clear();
            if (outputCtxRef.current) {
              nextStartTimeRef.current = outputCtxRef.current.currentTime;
            }
            flushModelDraft();
            setIsSpeaking(false);
          }

          if (msg.audio && outputCtxRef.current) {
            const ctx = outputCtxRef.current;
            if (ctx.state === 'suspended') void ctx.resume();
            const buffer = base64Pcm24ToAudioBuffer(ctx, msg.audio);
            const src = ctx.createBufferSource();
            src.buffer = buffer;
            src.connect(ctx.destination);
            const startAt = Math.max(nextStartTimeRef.current, ctx.currentTime);
            src.start(startAt);
            nextStartTimeRef.current = startAt + buffer.duration;
            activeSourcesRef.current.add(src);
            if (activeSourcesRef.current.size === 1) setIsSpeaking(true);
            src.onended = () => {
              activeSourcesRef.current.delete(src);
              if (activeSourcesRef.current.size === 0) setIsSpeaking(false);
            };
          }

          if (msg.closed) {
            endCall(false);
          }
        } catch {
          // Ignore malformed WS frame
        }
      };

      ws.onerror = () => {
        setErrorMsg('اتصال صوتی زنده با سرور برقرار نشد.');
        flushUserDraft();
        flushModelDraft();
        callActiveRef.current = false;
        stopResources();
        setStatus('error');
      };

      ws.onclose = () => {
        if (wsRef.current === ws) {
          endCall(false);
        }
      };
    } catch (err) {
      setErrorMsg(
        err instanceof Error && /denied|permission/i.test(err.message)
          ? 'دسترسی میکروفون رد شد. لطفاً اجازه میکروفون را در مرورگر فعال کنید.'
          : 'شروع گفتگوی صوتی زنده انجام نشد.'
      );
      callActiveRef.current = false;
      stopResources();
      setStatus('error');
    }
  }, [voice, playerMode, stopResources, flushUserDraft, flushModelDraft, endCall]);

  useEffect(() => {
    if (autoStart && !autoStartedRef.current) {
      autoStartedRef.current = true;
      void startCall();
    }
  }, [autoStart, startCall]);

  useEffect(() => {
    return () => {
      const hadExchanges = callActiveRef.current && exchangeCountRef.current > 0;
      callActiveRef.current = false;
      const uText = userDraftRef.current.trim();
      const mText = modelDraftRef.current.trim();
      userDraftRef.current = '';
      modelDraftRef.current = '';
      if (uText) onCommitTurnRef.current(residentRef.current.id, 'player', uText);
      if (mText) onCommitTurnRef.current(residentRef.current.id, 'resident', mText);
      stopResources();
      if (hadExchanges || uText || mText) {
        onCallEndedRef.current(residentRef.current.id, Math.max(1, exchangeCountRef.current));
      }
    };
  }, [stopResources]);

  return (
    <div className="rounded-2xl border border-[#2f8465]/60 bg-[#10201d] p-3 space-y-2.5 text-xs text-[#f4f0e8]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`h-2.5 w-2.5 rounded-full shrink-0 ${
              status === 'live'
                ? isSpeaking
                  ? 'bg-[#e0a84b] animate-ping'
                  : muted
                    ? 'bg-[#8d99a6]'
                    : 'bg-[#3cd08f] animate-pulse'
                : status === 'connecting'
                  ? 'bg-[#e0a84b] animate-pulse'
                  : 'bg-[#5c6d7e]'
            }`}
          />
          <span className="font-bold truncate text-[#e8fff6]">
            {status === 'live'
              ? isSpeaking
                ? `${resident.name} در حال صحبت است...`
                : muted
                  ? 'میکروفون بی‌صداست'
                  : `تماس زنده با ${resident.name}`
              : status === 'connecting'
                ? `در حال اتصال به ${resident.name}...`
                : `گفتگوی صوتی زنده با ${resident.name}`}
          </span>
        </div>

        <button
          type="button"
          onClick={() => endCall(true)}
          className="cursor-pointer rounded-lg px-2 py-1 text-[11px] font-bold text-[#ffb9b0] hover:bg-[#3a1f1c]"
        >
          بستن
        </button>
      </div>

      {/* Live audio bars */}
      {status === 'live' && (
        <div className="flex items-center justify-center gap-1 h-5">
          {[0, 1, 2, 3, 4, 5, 6].map((idx) => (
            <span
              key={idx}
              className={`w-1 rounded-full transition-all duration-150 ${
                isSpeaking
                  ? 'bg-[#e0a84b] animate-pulse'
                  : muted
                    ? 'bg-[#465766] h-1.5'
                    : 'bg-[#3cd08f] animate-pulse'
              }`}
              style={{
                height: isSpeaking
                  ? `${10 + ((idx * 7) % 10)}px`
                  : muted
                    ? '5px'
                    : `${6 + ((idx * 5) % 8)}px`,
                animationDelay: `${idx * 90}ms`,
              }}
            />
          ))}
        </div>
      )}

      {/* Voice selector (when idle/error) */}
      {(status === 'idle' || status === 'error') && (
        <label className="flex items-center justify-between gap-2 text-[11px]">
          <span className="text-[#9ec5b9] flex items-center gap-1 shrink-0">
            <Volume2 className="h-3.5 w-3.5" />
            لحن صدا:
          </span>
          <select
            value={voice}
            onChange={(e) => setVoice(e.target.value)}
            className="flex-1 rounded-lg bg-[#0c1715] border border-[#285046] px-2.5 py-1.5 text-[11px] text-[#f4f0e8]"
          >
            {VOICE_OPTIONS.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
      )}

      {/* Live subtitles */}
      {(liveUserDraft || liveModelDraft) && (
        <div className="space-y-1.5 text-[11px] leading-relaxed">
          {liveUserDraft && (
            <div className="rounded-lg bg-[#214e41]/90 px-2.5 py-1.5 text-[#ecfff7]">
              <span className="font-bold opacity-80">شما: </span>
              {liveUserDraft}
            </div>
          )}
          {liveModelDraft && (
            <div className="rounded-lg bg-[#1c2635]/95 px-2.5 py-1.5 text-[#f7f2e8] border border-[#e0a84b]/40">
              <span className="font-bold text-[#e0a84b]">{resident.name}: </span>
              {liveModelDraft}
            </div>
          )}
        </div>
      )}

      {errorMsg && (
        <div className="rounded-lg border border-[#c85346] bg-[#4a1e1b] px-2.5 py-1.5 text-[11px] text-[#ffe3df]">
          {errorMsg}
        </div>
      )}

      {/* Action buttons */}
      <div className="flex items-center gap-2">
        {status === 'live' ? (
          <>
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              className={`cursor-pointer flex-1 min-h-[40px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border ${
                muted
                  ? 'bg-[#2a3440] border-[#4b5d70] text-[#cfd8e3]'
                  : 'bg-[#1a3a33] border-[#2f8465] text-[#caffea]'
              }`}
            >
              {muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              {muted ? 'وصل میکروفون' : 'بی‌صدا کردن'}
            </button>
            <button
              type="button"
              onClick={() => endCall(false)}
              className="cursor-pointer flex-1 min-h-[40px] rounded-xl bg-[#b84336] hover:bg-[#ce4d3e] text-white text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <PhoneOff className="h-4 w-4" />
              پایان تماس
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={status === 'connecting'}
            onClick={() => void startCall()}
            className="cursor-pointer w-full min-h-[42px] rounded-xl bg-[#2f8465] hover:bg-[#389b77] text-white text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <Mic className="h-4 w-4" />
            {status === 'connecting' ? 'در حال برقراری تماس...' : `شروع مکالمه صوتی با ${resident.name}`}
          </button>
        )}
      </div>

      {status === 'live' && (
        <div className="text-[10px] text-[#9ec5b9] text-center">
          مستقیماً به فارسی صحبت کنید — متن گفتگو در تاریخچه همین شخصیت ذخیره می‌شود
        </div>
      )}
    </div>
  );
}
