import { useEffect, useState } from 'react';
import { Mic, PhoneCall } from 'lucide-react';
import { LiveCallPanel, type LiveWorldContext } from './LiveCallPanel';
import { WORLD_LOCATIONS, getLocationById } from '../world/config';
import { isEnterableLocation } from '../world/interiors';
import { formatBeliefLabel, formatWorldClock } from '../world/simulation';
import type { ExecutedAction, LocationId, PlayerMode, Resident } from '../world/types';

interface ResidentDrawerProps {
  resident: Resident;
  allResidents: Resident[];
  playerMode: PlayerMode;
  worldContext: LiveWorldContext;
  autoStartVoice?: boolean;
  busy: boolean;
  onClose: () => void;
  onFocus: (id: string) => void;
  onSendMessage: (
    message: string,
    actionType: 'talk' | 'gift' | 'invite_cafe' | 'share_secret' | 'joke' | 'reveal_god' | 'show_miracle',
    miracleDesc?: string
  ) => Promise<void>;
  onLiveSpeech: (residentId: string, text: string) => void;
  onCommitLiveTurn: (residentId: string, role: 'player' | 'resident', text: string) => void;
  onExecuteLiveAction: (residentId: string, action: ExecutedAction) => string;
  onLiveCallEnded: (residentId: string, exchangeCount: number) => void;
  onUpdateResident: (updated: Resident, logText?: string) => void;
  onInjectMemory: (residentId: string, memoryText: string, source: 'life' | 'god') => void;
  onDeleteMemory: (residentId: string, memoryId: string) => void;
  onWipeGodAwareness: (residentId: string) => void;
  onForceConverse: (aId: string, bId: string) => void;
  onDeleteResident: (residentId: string) => void;
  onEnterBuilding?: (locationId: LocationId) => void;
}

type DrawerTab = 'chat' | 'mind' | 'edit';

export function ResidentDrawer({
  resident,
  allResidents,
  playerMode,
  worldContext,
  autoStartVoice = false,
  busy,
  onClose,
  onFocus,
  onSendMessage,
  onLiveSpeech,
  onCommitLiveTurn,
  onExecuteLiveAction,
  onLiveCallEnded,
  onUpdateResident,
  onInjectMemory,
  onDeleteMemory,
  onWipeGodAwareness,
  onForceConverse,
  onDeleteResident,
  onEnterBuilding,
}: ResidentDrawerProps) {
  const [tab, setTab] = useState<DrawerTab>('chat');
  const [liveCallOpen, setLiveCallOpen] = useState<boolean>(autoStartVoice);
  const [autoStartPending, setAutoStartPending] = useState<boolean>(autoStartVoice);
  const [draft, setDraft] = useState('');
  const [memoryDraft, setMemoryDraft] = useState('');
  const [revealMiracle, setRevealMiracle] = useState('نور طلایی از آسمان می‌تابد و لحظه‌ای هوا ساکت می‌شود');
  const [showThoughtsInHuman, setShowThoughtsInHuman] = useState(false);
  const [partnerId, setPartnerId] = useState<string>(
    allResidents.find((r) => r.id !== resident.id)?.id ?? ''
  );

  useEffect(() => {
    setLiveCallOpen(autoStartVoice);
    setAutoStartPending(autoStartVoice);
    if (autoStartVoice) setTab('chat');
  }, [resident.id, autoStartVoice]);

  const showThoughts = playerMode === 'god' || showThoughtsInHuman;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    setDraft('');
    await onSendMessage(text, 'talk');
  };

  return (
    <div
      className="fixed inset-x-0 bottom-0 sm:inset-x-auto sm:top-[72px] sm:bottom-4 sm:right-4 z-30 w-full sm:w-[400px] max-h-[82dvh] sm:max-h-none flex flex-col rounded-t-2xl sm:rounded-2xl bg-[#131a23] text-[#f4f0e8] border border-[#2c3849] shadow-[0_18px_48px_rgba(0,0,0,0.48)]"
      dir="rtl"
      role="dialog"
      aria-label={`پروفایل و گفتگوی ${resident.name}`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 px-4 pt-3.5 pb-3 border-b border-[#263140]">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-base sm:text-lg font-bold truncate">{resident.name}</h2>
            <span className="text-xs text-[#a8b5c4] shrink-0">
              {resident.age} ساله
            </span>
          </div>
          <div className="text-xs text-[#a8b5c4] truncate mt-0.5">
            {resident.job} · {getLocationById(resident.currentLocationId).name} · {resident.mood}
          </div>
          <div className="text-[11px] text-[#e0a84b] mt-1 font-medium">
            {formatBeliefLabel(resident)}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setTab('chat');
              setAutoStartPending((prev) => (liveCallOpen ? prev : true));
              setLiveCallOpen((v) => !v);
            }}
            className={`cursor-pointer min-h-[38px] px-2.5 rounded-lg text-xs font-bold flex items-center gap-1 border transition-colors ${
              liveCallOpen
                ? 'bg-[#2f8465] border-[#5bd3a5] text-white'
                : 'bg-[#17302a] hover:bg-[#1f4239] border-[#2f8465]/80 text-[#9cf0ce]'
            }`}
            title="تماس صوتی زنده با این شخصیت"
          >
            <PhoneCall className="h-3.5 w-3.5" />
            <span>تماس زنده</span>
          </button>
          {onEnterBuilding && isEnterableLocation(resident.currentLocationId) && (
            <button
              type="button"
              onClick={() => {
                onEnterBuilding(resident.currentLocationId);
                onClose();
              }}
              className="cursor-pointer min-h-[38px] px-2.5 rounded-lg bg-[#2f3d52] hover:bg-[#3c4d66] text-xs font-semibold text-[#f5d388] border border-[#e0a84b]/40"
              title="ورود به داخل این ساختمان"
            >
              داخل
            </button>
          )}
          <button
            type="button"
            onClick={() => onFocus(resident.id)}
            className="cursor-pointer min-h-[38px] px-2.5 rounded-lg bg-[#1d2735] hover:bg-[#263345] text-xs font-semibold text-[#dce4ee] border border-[#2f3d52]"
            title="تمرکز دوربین"
          >
            مکان
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="cursor-pointer min-h-[38px] min-w-[38px] rounded-lg bg-[#1d2735] hover:bg-[#263345] text-base font-bold text-[#dce4ee] border border-[#2f3d52]"
          >
            ×
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-3 gap-1 p-2 border-b border-[#263140] bg-[#10161e]">
        {([
          ['chat', 'گفتگو'],
          ['mind', 'ذهن و حافظه'],
          ['edit', 'ویرایش کامل'],
        ] as Array<[DrawerTab, string]>).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`cursor-pointer min-h-[38px] rounded-lg text-xs font-bold transition-colors ${
              tab === key
                ? 'bg-[#e0a84b] text-[#141b24]'
                : 'text-[#aeb9c6] hover:text-[#f4f0e8] hover:bg-[#1a2431]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
        {tab === 'chat' && (
          <>
            {playerMode === 'human' && (
              <div className="flex items-center justify-between text-xs text-[#aeb9c6] pb-1">
                <span>در حالت انسان هستید؛ {resident.name} شما را یک فرد عادی می‌بیند.</span>
                <button
                  type="button"
                  onClick={() => setShowThoughtsInHuman((v) => !v)}
                  className="cursor-pointer text-[#e0a84b] font-semibold shrink-0 mr-2"
                >
                  {showThoughtsInHuman ? 'مخفی کردن ذهن' : 'خواندن ذهن'}
                </button>
              </div>
            )}

            {liveCallOpen && (
              <LiveCallPanel
                key={resident.id}
                resident={resident}
                playerMode={playerMode}
                worldContext={worldContext}
                autoStart={autoStartPending}
                onLiveSpeech={onLiveSpeech}
                onCommitTurn={onCommitLiveTurn}
                onExecuteAction={onExecuteLiveAction}
                onCallEnded={onLiveCallEnded}
                onCloseCall={() => {
                  setLiveCallOpen(false);
                  setAutoStartPending(false);
                }}
              />
            )}

            {/* Real Active Goal Card */}
            {resident.activeGoal && (
              <div className="rounded-xl bg-[#162230] border border-[#2f455e] p-2.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-bold text-[#9fd4ff]">هدف واقعی الان</span>
                  <span dir="ltr" className="font-mono-num text-[10px] text-[#cfe7ff]">
                    {resident.activeGoal.progress}%
                  </span>
                </div>
                <div className="text-xs font-bold text-[#f4f0e8]">{resident.activeGoal.title}</div>
                <div className="text-[11px] text-[#a9bdd1] leading-snug">
                  {resident.activeGoal.reason} · مقصد: {getLocationById(resident.activeGoal.destinationId).name}
                </div>
                <div className="h-1.5 rounded-full bg-[#0c141d] overflow-hidden" dir="ltr">
                  <div
                    className="h-full bg-[#5cb8ff] transition-all duration-300"
                    style={{ width: `${resident.activeGoal.progress}%` }}
                  />
                </div>
              </div>
            )}

            {/* Current live thought card */}
            {showThoughts && (
              <div className="rounded-xl bg-[#1a2330] border border-[#2d3b4e] p-3">
                <div className="text-[11px] font-bold text-[#e0a84b]">فکر درونی همین لحظه</div>
                <p className="mt-1 text-xs leading-relaxed text-[#e6e1d6]">
                  «{resident.innerThought}»
                </p>
                <div className="mt-1.5 text-[11px] text-[#98a7b8]">{resident.actionLabel}</div>
              </div>
            )}

            {/* Conversation messages */}
            <div className="space-y-2.5">
              {resident.chatHistory.length === 0 ? (
                <div className="text-center py-6 text-xs text-[#9aa8b8]">
                  هنوز با {resident.name} صحبت نکرده‌اید. مثل یک انسان عادی سلام کنید و ببینید چطور واکنش نشان می‌دهد.
                </div>
              ) : (
                resident.chatHistory.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-xl px-3 py-2.5 text-xs leading-relaxed ${
                      m.role === 'player'
                        ? 'bg-[#255948] text-[#f4f7f5] mr-5'
                        : m.role === 'miracle'
                          ? 'bg-[#46361a] text-[#fbe3aa] border border-[#e0a84b]/50'
                          : 'bg-[#1b2431] text-[#f0ebe2] ml-3 border border-[#2a3647]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] opacity-75 mb-1">
                      <span className="font-bold">{m.speakerName}</span>
                      <span dir="ltr" className="font-mono-num">{m.timeLabel}</span>
                    </div>
                    <p>{m.text}</p>
                    {m.photoDataUrl && (
                      <img
                        src={m.photoDataUrl}
                        alt="عکس گرفته‌شده در بام‌شهر"
                        className="mt-2 w-full rounded-lg border border-white/15 object-cover max-h-48"
                      />
                    )}
                    {m.executedActionLabel && (
                      <div className="mt-1.5 text-[11px] font-bold text-[#8ef0c2]">
                        {m.executedActionLabel}
                      </div>
                    )}
                    {m.action && (
                      <div className="mt-1 text-[11px] italic opacity-75">({m.action})</div>
                    )}
                    {showThoughts && m.innerThought && (
                      <div className="mt-1.5 pt-1.5 border-t border-white/10 text-[11px] text-[#f0ca7d]">
                        ذهن: «{m.innerThought}»
                      </div>
                    )}
                  </div>
                ))
              )}
              {busy && (
                <div className="text-xs text-[#e0a84b] text-center py-2">
                  {resident.name} در حال فکر کردن و پاسخ دادن...
                </div>
              )}
            </div>

            {/* Quick Human Interactions */}
            <div className="pt-2 border-t border-[#263140] space-y-2">
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onSendMessage('سلام! چطوری؟ امروز چطور می‌گذره؟', 'talk')}
                  className="cursor-pointer min-h-[34px] px-2.5 rounded-lg bg-[#1d2735] hover:bg-[#273446] text-[11px] font-semibold border border-[#2f3d52] disabled:opacity-50"
                >
                  سلام و احوال‌پرسی
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onSendMessage('این هدیه کوچک رو برای تو آوردم، امیدوارم خوشت بیاد.', 'gift')}
                  className="cursor-pointer min-h-[34px] px-2.5 rounded-lg bg-[#1d2735] hover:bg-[#273446] text-[11px] font-semibold border border-[#2f3d52] disabled:opacity-50"
                >
                  دادن هدیه
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onSendMessage('دوست داری با هم بریم کافه آفتاب یه قهوه بخوریم؟', 'invite_cafe')}
                  className="cursor-pointer min-h-[34px] px-2.5 rounded-lg bg-[#1d2735] hover:bg-[#273446] text-[11px] font-semibold border border-[#2f3d52] disabled:opacity-50"
                >
                  دعوت به کافه
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onSendMessage('بهت یه شوخی بگم تا کمی حال و هوات عوض بشه!', 'joke')}
                  className="cursor-pointer min-h-[34px] px-2.5 rounded-lg bg-[#1d2735] hover:bg-[#273446] text-[11px] font-semibold border border-[#2f3d52] disabled:opacity-50"
                >
                  شوخی کردن
                </button>
              </div>

              {/* Reveal Godhood / Show Miracle Controls */}
              <div className="rounded-xl bg-[#241e13] border border-[#e0a84b]/40 p-2.5 space-y-2">
                <div className="text-[11px] font-bold text-[#f2cb77]">قدرت آشکارسازی و معجزه</div>
                <input
                  type="text"
                  value={revealMiracle}
                  onChange={(e) => setRevealMiracle(e.target.value)}
                  placeholder="توضیح معجزه‌ای که جلوی او رخ می‌دهد..."
                  className="w-full rounded-lg bg-[#131922] border border-[#3a3326] px-2.5 py-1.5 text-xs text-[#f4f0e8] focus:outline-none focus:border-[#e0a84b]"
                />
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onSendMessage('ببین چه اتفاقی می‌افتد...', 'show_miracle', revealMiracle)}
                    className="cursor-pointer flex-1 min-h-[36px] px-2.5 rounded-lg bg-[#3b301c] hover:bg-[#4e3f23] text-[#f9dc98] text-[11px] font-bold border border-[#e0a84b]/50 disabled:opacity-50"
                  >
                    نشان دادن معجزه
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      onSendMessage(
                        'باید حقیقت بزرگی را به تو بگویم: من خالق و خدای این دنیا هستم و به شکل یک انسان به اینجا آمده‌ام.',
                        'reveal_god',
                        revealMiracle
                      )
                    }
                    className="cursor-pointer flex-1 min-h-[36px] px-2.5 rounded-lg bg-[#e0a84b] hover:bg-[#ebb65e] text-[#141b24] text-[11px] font-bold disabled:opacity-50"
                  >
                    آشکار کردن خدا بودن
                  </button>
                </div>
              </div>
            </div>
          </>
        )}

        {tab === 'mind' && (
          <div className="space-y-3">
            {/* Core Meters */}
            <div className="grid grid-cols-2 gap-2.5">
              {[
                ['دوستی با شما', resident.playerRelation.friendship, '#3a9d78'],
                ['اعتماد به شما', resident.playerRelation.trust, '#5293c4'],
                ['شک و تردید', resident.playerRelation.suspicion, '#e0a84b'],
                ['ترس', resident.playerRelation.fear, '#c85346'],
                ['شادی', resident.happiness, '#4fb286'],
                ['انرژی', resident.energy, '#6ea1c9'],
              ].map(([label, val, color]) => (
                <div key={String(label)} className="rounded-lg bg-[#19222e] p-2.5 border border-[#2a3647]">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#aeb9c6]">{label}</span>
                    <span dir="ltr" className="font-mono-num font-bold">{val}%</span>
                  </div>
                  <div className="mt-1.5 h-1.5 rounded-full bg-[#0f151d] overflow-hidden" dir="ltr">
                    <div className="h-full" style={{ width: `${val}%`, backgroundColor: String(color) }} />
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-xl bg-[#19222e] p-3 border border-[#2a3647] space-y-1.5 text-xs">
              <div className="text-[11px] font-bold text-[#e0a84b]">باور درباره واقعیت</div>
              <p className="text-[#eae5db] leading-relaxed">{resident.beliefAboutReality}</p>
              <div className="pt-1 text-[11px] text-[#98a7b8]">
                نگاه به شما: {resident.playerRelation.summary}
              </div>
              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => onWipeGodAwareness(resident.id)}
                  className="cursor-pointer min-h-[36px] px-3 rounded-lg bg-[#2a3444] hover:bg-[#354257] text-[11px] font-bold text-[#f0ebe2]"
                >
                  پاک کردن خاطره الهی (بازگشت به حالت عادی)
                </button>
              </div>
            </div>

            {/* Inject Memory */}
            <div className="rounded-xl bg-[#19222e] p-3 border border-[#2a3647] space-y-2">
              <div className="text-[11px] font-bold text-[#e0a84b]">کاشتن خاطره در ذهن</div>
              <input
                type="text"
                value={memoryDraft}
                onChange={(e) => setMemoryDraft(e.target.value)}
                placeholder="مثلاً: من و آرش بهترین دوستان دوران کودکی هستیم..."
                className="w-full rounded-lg bg-[#10161f] border border-[#2e3c50] px-2.5 py-2 text-xs text-[#f4f0e8] focus:outline-none focus:border-[#e0a84b]"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (!memoryDraft.trim()) return;
                    onInjectMemory(resident.id, memoryDraft.trim(), 'life');
                    setMemoryDraft('');
                  }}
                  className="cursor-pointer flex-1 min-h-[36px] rounded-lg bg-[#2f8465] hover:bg-[#369875] text-xs font-bold text-white"
                >
                  ثبت به عنوان خاطره عادی
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!memoryDraft.trim()) return;
                    onInjectMemory(resident.id, memoryDraft.trim(), 'god');
                    setMemoryDraft('');
                  }}
                  className="cursor-pointer flex-1 min-h-[36px] rounded-lg bg-[#4e3d1e] hover:bg-[#614c25] text-xs font-bold text-[#f9d991]"
                >
                  الهام آسمانی
                </button>
              </div>
            </div>

            {/* Memories List */}
            <div className="space-y-1.5">
              <div className="text-xs font-bold text-[#cfd8e3]">خاطره‌های ثبت‌شده ({resident.memories.length})</div>
              {resident.memories.slice().reverse().map((m) => (
                <div key={m.id} className="flex items-start justify-between gap-2 rounded-lg bg-[#17202b] border border-[#263242] p-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="text-[#eae5db] leading-relaxed">{m.text}</p>
                    <div className="text-[10px] text-[#8c9cad] mt-1">
                      روز {m.day} · {formatWorldClock(m.timeMinutes)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteMemory(resident.id, m.id)}
                    aria-label="حذف خاطره"
                    className="cursor-pointer text-[#c86458] hover:text-[#f07d70] px-1.5 text-sm font-bold"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>

            {/* Relations with other residents */}
            <div className="space-y-1.5">
              <div className="text-xs font-bold text-[#cfd8e3]">روابط با دیگران</div>
              {allResidents
                .filter((other) => other.id !== resident.id)
                .map((other) => {
                  const rel = resident.relations[other.id];
                  return (
                    <div key={other.id} className="flex items-center justify-between gap-2 rounded-lg bg-[#17202b] border border-[#263242] px-3 py-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-bold text-[#eae5db]">{other.name}</div>
                        <div className="text-[11px] text-[#96a4b5] truncate">{rel?.note || 'آشنای همشهری'}</div>
                      </div>
                      <span dir="ltr" className="font-mono-num font-bold text-[#e0a84b]">
                        {rel?.score ?? 40}
                      </span>
                    </div>
                  );
                })}
            </div>
          </div>
        )}

        {tab === 'edit' && (
          <div className="space-y-3 text-xs">
            <label className="block space-y-1">
              <span className="text-[#aeb9c6] font-semibold">نام</span>
              <input
                type="text"
                value={resident.name}
                onChange={(e) => onUpdateResident({ ...resident, name: e.target.value })}
                className="w-full rounded-lg bg-[#10161f] border border-[#2e3c50] px-3 py-2 text-[#f4f0e8]"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-[#aeb9c6] font-semibold">سن</span>
                <input
                  type="number"
                  min={12}
                  max={95}
                  value={resident.age}
                  onChange={(e) => onUpdateResident({ ...resident, age: Number(e.target.value) || 25 })}
                  className="w-full rounded-lg bg-[#10161f] border border-[#2e3c50] px-3 py-2 text-[#f4f0e8]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[#aeb9c6] font-semibold">پول ($)</span>
                <input
                  type="number"
                  value={resident.money}
                  onChange={(e) => onUpdateResident({ ...resident, money: Number(e.target.value) || 0 })}
                  className="w-full rounded-lg bg-[#10161f] border border-[#2e3c50] px-3 py-2 text-[#f4f0e8]"
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-[#aeb9c6] font-semibold">شغل</span>
              <input
                type="text"
                value={resident.job}
                onChange={(e) => onUpdateResident({ ...resident, job: e.target.value })}
                className="w-full rounded-lg bg-[#10161f] border border-[#2e3c50] px-3 py-2 text-[#f4f0e8]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[#aeb9c6] font-semibold">شخصیت</span>
              <textarea
                rows={2}
                value={resident.personality}
                onChange={(e) => onUpdateResident({ ...resident, personality: e.target.value })}
                className="w-full rounded-lg bg-[#10161f] border border-[#2e3c50] px-3 py-2 text-[#f4f0e8]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[#aeb9c6] font-semibold">هدف اصلی زندگی</span>
              <input
                type="text"
                value={resident.coreGoal}
                onChange={(e) => onUpdateResident({ ...resident, coreGoal: e.target.value })}
                className="w-full rounded-lg bg-[#10161f] border border-[#2e3c50] px-3 py-2 text-[#f4f0e8]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[#aeb9c6] font-semibold">انتقال فوری (تلپورت) به مکان</span>
              <select
                value={resident.targetLocationId}
                onChange={(e) => {
                  const id = e.target.value as LocationId;
                  const loc = getLocationById(id);
                  onUpdateResident(
                    {
                      ...resident,
                      currentLocationId: id,
                      targetLocationId: id,
                      x: loc.x + (Math.random() - 0.5) * 3,
                      z: loc.z + (Math.random() - 0.5) * 3,
                    },
                    `${resident.name} به ${loc.name} منتقل شد.`
                  );
                }}
                className="w-full rounded-lg bg-[#10161f] border border-[#2e3c50] px-3 py-2 text-[#f4f0e8]"
              >
                {WORLD_LOCATIONS.map((loc) => (
                  <option key={loc.id} value={loc.id}>{loc.name}</option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-[#aeb9c6]">شادی: {resident.happiness}%</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={resident.happiness}
                  onChange={(e) => onUpdateResident({ ...resident, happiness: Number(e.target.value) })}
                  className="w-full accent-[#e0a84b]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[#aeb9c6]">انرژی: {resident.energy}%</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={resident.energy}
                  onChange={(e) => onUpdateResident({ ...resident, energy: Number(e.target.value) })}
                  className="w-full accent-[#3a9d78]"
                />
              </label>
            </div>

            <div className="rounded-xl bg-[#19222e] p-3 border border-[#2a3647] space-y-2">
              <div className="font-bold text-[#e0a84b]">شروع گفتگوی خودکار با یک ساکن دیگر</div>
              <div className="flex gap-2">
                <select
                  value={partnerId}
                  onChange={(e) => setPartnerId(e.target.value)}
                  className="flex-1 rounded-lg bg-[#10161f] border border-[#2e3c50] px-2.5 py-2 text-[#f4f0e8]"
                >
                  {allResidents
                    .filter((r) => r.id !== resident.id)
                    .map((r) => (
                      <option key={r.id} value={r.id}>{r.name}</option>
                    ))}
                </select>
                <button
                  type="button"
                  disabled={!partnerId || busy}
                  onClick={() => onForceConverse(resident.id, partnerId)}
                  className="cursor-pointer px-3 rounded-lg bg-[#2f8465] hover:bg-[#389b77] text-white font-bold disabled:opacity-50"
                >
                  گفتگو
                </button>
              </div>
            </div>

            <div className="pt-2 border-t border-[#263140] flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() =>
                  onUpdateResident(
                    {
                      ...resident,
                      believesPlayerIsGod: !resident.believesPlayerIsGod,
                    },
                    `${resident.name}: باور به خدا بودن شما ${!resident.believesPlayerIsGod ? 'فعال' : 'غیرفعال'} شد.`
                  )
                }
                className="cursor-pointer min-h-[38px] px-3 rounded-lg bg-[#3c311c] text-[#f8d78f] font-bold"
              >
                {resident.believesPlayerIsGod ? 'باور به خدایی: فعال' : 'باور به خدایی: خاموش'}
              </button>
              <button
                type="button"
                onClick={() => onDeleteResident(resident.id)}
                className="cursor-pointer min-h-[38px] px-3 rounded-lg bg-[#4a2220] hover:bg-[#5e2a28] text-[#ffd4cf] font-bold"
              >
                حذف از شهر
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Chat Composer (pinned on chat tab) */}
      {tab === 'chat' && (
        <form onSubmit={handleSubmit} className="p-3 border-t border-[#263140] bg-[#10161e] flex gap-2 rounded-b-2xl">
          <button
            type="button"
            onClick={() => {
              setAutoStartPending(true);
              setLiveCallOpen(true);
            }}
            title={`صحبت صوتی زنده با ${resident.name}`}
            aria-label={`صحبت صوتی زنده با ${resident.name}`}
            className={`cursor-pointer min-h-[44px] min-w-[44px] rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
              liveCallOpen
                ? 'bg-[#2f8465] border-[#5bd3a5] text-white'
                : 'bg-[#17302a] hover:bg-[#1f4239] border-[#2f8465]/80 text-[#9cf0ce]'
            }`}
          >
            <Mic className="h-4 w-4" />
          </button>
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={`پیام به ${resident.name}...`}
            disabled={busy}
            className="flex-1 min-h-[44px] rounded-xl bg-[#18212d] border border-[#2f3d52] px-3.5 text-sm text-[#f4f0e8] placeholder-[#7f8f9f] focus:outline-none focus:border-[#e0a84b]"
          />
          <button
            type="submit"
            disabled={busy || !draft.trim()}
            className="cursor-pointer min-h-[44px] px-4 rounded-xl bg-[#2f8465] hover:bg-[#389b77] text-sm font-bold text-white disabled:opacity-50"
          >
            ارسال
          </button>
        </form>
      )}
    </div>
  );
}
