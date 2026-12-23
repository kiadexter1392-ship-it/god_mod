import { useEffect, useState } from 'react';
import {
  GRAVITY_LABELS,
  SEASON_LABELS,
  SEASON_TEMP_DEFAULTS,
  WEATHER_LABELS,
  getLocationById,
} from '../world/config';
import { SocialNetworkPanel } from './SocialNetworkPanel';
import { formatBeliefLabel, formatWorldClock } from '../world/simulation';
import type {
  GravityMode,
  PlayerAvatar,
  Resident,
  SeasonType,
  TimeSpeed,
  WeatherType,
  WorldSettings,
  WorldState,
} from '../world/types';

interface GodPanelProps {
  world: WorldState;
  busy: boolean;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<WorldSettings>, logText?: string) => void;
  onUpdatePlayer: (patch: Partial<PlayerAvatar>) => void;
  onTriggerEvent: (text: string, kind: 'event' | 'miracle' | 'sky_voice' | 'reveal_all') => Promise<void>;
  onSelectResident: (id: string) => void;
  onGenerateResident: (hint: string) => Promise<void>;
  onTriggerAutoTick: (aId?: string, bId?: string) => Promise<void>;
  onExportWorld: () => void;
  onResetWorld: () => void;
  initialTab?: PanelTab;
}

export type PanelTab = 'world' | 'social' | 'events' | 'residents' | 'logs';

export function GodPanel({
  world,
  busy,
  onClose,
  onUpdateSettings,
  onUpdatePlayer,
  onTriggerEvent,
  onSelectResident,
  onGenerateResident,
  onTriggerAutoTick,
  onExportWorld,
  onResetWorld,
  initialTab = 'world',
}: GodPanelProps) {
  const [tab, setTab] = useState<PanelTab>(initialTab);
  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);
  const [eventText, setEventText] = useState('');
  const [skyVoiceText, setSkyVoiceText] = useState('');
  const [newResidentHint, setNewResidentHint] = useState('');

  const { settings, residents, player, logs } = world;

  return (
    <div
      className="fixed inset-x-0 bottom-0 sm:inset-x-auto sm:top-[72px] sm:bottom-4 sm:left-4 z-30 w-full sm:w-[400px] max-h-[82dvh] sm:max-h-none flex flex-col rounded-t-2xl sm:rounded-2xl bg-[#131a23] text-[#f4f0e8] border border-[#2c3849] shadow-[0_18px_48px_rgba(0,0,0,0.48)]"
      dir="rtl"
      role="dialog"
      aria-label="پنل کنترل همه‌چیز"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3 px-4 pt-3.5 pb-3 border-b border-[#263140]">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-[#f4f0e8]">پنل کنترل همه‌چیز</h2>
          <p className="text-[11px] text-[#9aa8b8]">
            {world.townName} · روز {settings.day} ·{' '}
            <span dir="ltr" className="font-mono-num">{formatWorldClock(settings.timeMinutes)}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="بستن پنل"
          className="cursor-pointer min-h-[38px] min-w-[38px] rounded-lg bg-[#1d2735] hover:bg-[#263345] text-base font-bold text-[#dce4ee] border border-[#2f3d52]"
        >
          ×
        </button>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-5 gap-1 p-2 border-b border-[#263140] bg-[#10161e]">
        {([
          ['world', 'جهان'],
          ['social', 'روابط'],
          ['events', 'معجزه'],
          ['residents', 'ساکنان'],
          ['logs', 'وقایع'],
        ] as Array<[PanelTab, string]>).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`cursor-pointer min-h-[36px] rounded-lg text-[11px] font-bold transition-colors ${
              tab === key
                ? 'bg-[#e0a84b] text-[#141b24]'
                : 'text-[#aeb9c6] hover:text-[#f4f0e8] hover:bg-[#1a2431]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs">
        {tab === 'world' && (
          <>
            {/* Quick Atmosphere Mood Presets */}
            <div className="space-y-1.5">
              <span className="font-bold text-[#e0a84b] text-[11px]">حال‌وهوای سریع شهر</span>
              <div className="grid grid-cols-2 gap-1.5">
                {([
                  { label: 'صبح بهاری', patch: { timeMinutes: 9 * 60 + 15, season: 'spring' as const, weather: 'sunny' as const, temperatureC: 19, lightsOn: 'auto' as const } },
                  { label: 'غروب طلایی', patch: { timeMinutes: 18 * 60 + 50, season: 'autumn' as const, weather: 'cloudy' as const, temperatureC: 14, lightsOn: 'auto' as const } },
                  { label: 'شب پرستاره', patch: { timeMinutes: 22 * 60 + 30, season: 'summer' as const, weather: 'sunny' as const, temperatureC: 21, lightsOn: true } },
                  { label: 'باران شاعرانه', patch: { timeMinutes: 16 * 60 + 30, season: 'autumn' as const, weather: 'rainy' as const, temperatureC: 12, lightsOn: true } },
                ]).map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => onUpdateSettings(preset.patch, `حال‌وهوای شهر به «${preset.label}» تغییر کرد.`)}
                    className="cursor-pointer rounded-xl border border-[#2c3a4d] bg-[#192331] hover:bg-[#233247] py-2 px-2.5 text-[11px] font-bold text-[#dbe4ee]"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Time slider & speed */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#e0a84b]">زمان و سرعت دنیا</span>
                <span dir="ltr" className="font-mono-num text-sm font-bold">
                  {formatWorldClock(settings.timeMinutes)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1439}
                value={Math.floor(settings.timeMinutes)}
                onChange={(e) => onUpdateSettings({ timeMinutes: Number(e.target.value) })}
                className="w-full accent-[#e0a84b]"
              />
              <div className="grid grid-cols-4 gap-1.5">
                {([0, 1, 2, 5] as TimeSpeed[]).map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => onUpdateSettings({ timeSpeed: sp })}
                    className={`cursor-pointer min-h-[36px] rounded-lg font-bold border ${
                      settings.timeSpeed === sp
                        ? 'bg-[#e0a84b] text-[#141b24] border-[#e0a84b]'
                        : 'bg-[#1a2330] text-[#dce4ee] border-[#2c3a4d]'
                    }`}
                  >
                    {sp === 0 ? 'توقف' : `${sp}×`}
                  </button>
                ))}
              </div>
            </div>

            {/* Weather */}
            <div className="space-y-2">
              <div className="font-bold text-[#e0a84b]">آب‌وهوا</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(Object.keys(WEATHER_LABELS) as WeatherType[]).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() =>
                      onUpdateSettings(
                        { weather: w, activeFlash: w === 'stormy' ? 0.9 : 0 },
                        `هوای شهر به «${WEATHER_LABELS[w]}» تغییر کرد.`
                      )
                    }
                    className={`cursor-pointer min-h-[38px] rounded-lg font-bold border ${
                      settings.weather === w
                        ? 'bg-[#2f8465] text-white border-[#3ba37d]'
                        : 'bg-[#1a2330] text-[#dce4ee] border-[#2c3a4d]'
                    }`}
                  >
                    {WEATHER_LABELS[w]}
                  </button>
                ))}
              </div>
            </div>

            {/* Season & Temp */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#e0a84b]">فصل و دما</span>
                <span dir="ltr" className="font-mono-num font-bold">{settings.temperatureC}°C</span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {(Object.keys(SEASON_LABELS) as SeasonType[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() =>
                      onUpdateSettings(
                        { season: s, temperatureC: SEASON_TEMP_DEFAULTS[s] },
                        `فصل به «${SEASON_LABELS[s]}» تغییر یافت.`
                      )
                    }
                    className={`cursor-pointer min-h-[36px] rounded-lg font-bold border ${
                      settings.season === s
                        ? 'bg-[#e0a84b] text-[#141b24] border-[#e0a84b]'
                        : 'bg-[#1a2330] text-[#dce4ee] border-[#2c3a4d]'
                    }`}
                  >
                    {SEASON_LABELS[s]}
                  </button>
                ))}
              </div>
              <input
                type="range"
                min={-15}
                max={48}
                value={settings.temperatureC}
                onChange={(e) => onUpdateSettings({ temperatureC: Number(e.target.value) })}
                className="w-full accent-[#5293c4]"
              />
            </div>

            {/* Gravity & Physics */}
            <div className="space-y-2">
              <div className="font-bold text-[#e0a84b]">قوانین فیزیک و جاذبه</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(Object.keys(GRAVITY_LABELS) as GravityMode[]).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() =>
                      onUpdateSettings(
                        { gravity: g },
                        `جاذبه شهر روی «${GRAVITY_LABELS[g]}» تنظیم شد.`
                      )
                    }
                    className={`cursor-pointer min-h-[38px] rounded-lg font-bold border ${
                      settings.gravity === g
                        ? 'bg-[#6e52a0] text-white border-[#8d70c4]'
                        : 'bg-[#1a2330] text-[#dce4ee] border-[#2c3a4d]'
                    }`}
                  >
                    {GRAVITY_LABELS[g]}
                  </button>
                ))}
              </div>
            </div>

            {/* Lights & Mind Autonomy */}
            <div className="space-y-2 pt-2 border-t border-[#263140]">
              <div className="font-bold text-[#e0a84b]">چراغ‌های شهر و هوش ساکنان</div>
              <div className="grid grid-cols-3 gap-1.5">
                {([
                  ['auto', 'نور: خودکار'],
                  [true, 'نور: روشن'],
                  [false, 'نور: خاموش'],
                ] as Array<[boolean | 'auto', string]>).map(([val, lbl]) => (
                  <button
                    key={String(val)}
                    type="button"
                    onClick={() => onUpdateSettings({ lightsOn: val })}
                    className={`cursor-pointer min-h-[36px] rounded-lg font-semibold border ${
                      settings.lightsOn === val
                        ? 'bg-[#e0a84b] text-[#141b24] border-[#e0a84b]'
                        : 'bg-[#1a2330] text-[#dce4ee] border-[#2c3a4d]'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ autoAiEnabled: !settings.autoAiEnabled })}
                  className={`cursor-pointer min-h-[40px] rounded-lg font-bold border ${
                    settings.autoAiEnabled
                      ? 'bg-[#2f8465] text-white border-[#3da37d]'
                      : 'bg-[#1a2330] text-[#aeb9c6] border-[#2c3a4d]'
                  }`}
                >
                  تفکر خودکار: {settings.autoAiEnabled ? 'فعال' : 'متوقف'}
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ freezeAllResidents: !settings.freezeAllResidents })}
                  className={`cursor-pointer min-h-[40px] rounded-lg font-bold border ${
                    settings.freezeAllResidents
                      ? 'bg-[#a83e36] text-white border-[#cf5248]'
                      : 'bg-[#1a2330] text-[#dce4ee] border-[#2c3a4d]'
                  }`}
                >
                  حرکت ساکنان: {settings.freezeAllResidents ? 'یخ‌زده' : 'آزاد'}
                </button>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => onTriggerAutoTick()}
                className="cursor-pointer w-full min-h-[40px] rounded-lg bg-[#213042] hover:bg-[#2b3f57] font-bold text-[#f4f0e8] border border-[#344862] disabled:opacity-50"
              >
                {busy ? 'هوش مصنوعی در حال فکر...' : 'اجرای یک لحظه زندگی خودکار (AI)'}
              </button>
            </div>
          </>
        )}

        {tab === 'social' && (
          <SocialNetworkPanel
            residents={residents}
            rumors={world.rumors ?? []}
            groups={world.groups ?? []}
            busy={busy}
            onSelectResident={onSelectResident}
            onStartDialogue={(a, b) => onTriggerAutoTick(a, b)}
          />
        )}

        {tab === 'events' && (
          <div className="space-y-4">
            {/* Custom Event */}
            <div className="space-y-2">
              <div className="font-bold text-[#e0a84b]">رخداد دلخواه در دنیا</div>
              <p className="text-[11px] text-[#9aa8b8]">
                هر اتفاقی بنویسید؛ تک‌تک ساکنان با ذهن مستقل و هوش مصنوعی واکنش واقعی نشان می‌دهند.
              </p>
              <textarea
                rows={3}
                value={eventText}
                onChange={(e) => setEventText(e.target.value)}
                placeholder="مثلاً: وسط میدان یک صندوقچه طلایی قدیمی ظاهر شد..."
                className="w-full rounded-xl bg-[#10161f] border border-[#2e3c50] px-3 py-2 text-xs text-[#f4f0e8] focus:outline-none focus:border-[#e0a84b]"
              />
              <button
                type="button"
                disabled={busy || !eventText.trim()}
                onClick={async () => {
                  const t = eventText.trim();
                  setEventText('');
                  await onTriggerEvent(t, 'event');
                }}
                className="cursor-pointer w-full min-h-[42px] rounded-xl bg-[#e0a84b] hover:bg-[#ebb65e] text-[#141b24] font-bold disabled:opacity-50"
              >
                اجرای رخداد در بام‌شهر
              </button>
            </div>

            {/* Sky Voice */}
            <div className="space-y-2 pt-3 border-t border-[#263140]">
              <div className="font-bold text-[#e0a84b]">صدای آسمانی بر فراز شهر</div>
              <input
                type="text"
                value={skyVoiceText}
                onChange={(e) => setSkyVoiceText(e.target.value)}
                placeholder="پیامی که کل شهر از آسمان می‌شنوند..."
                className="w-full rounded-xl bg-[#10161f] border border-[#2e3c50] px-3 py-2 text-xs text-[#f4f0e8]"
              />
              <button
                type="button"
                disabled={busy || !skyVoiceText.trim()}
                onClick={async () => {
                  const t = skyVoiceText.trim();
                  setSkyVoiceText('');
                  await onTriggerEvent(t, 'sky_voice');
                }}
                className="cursor-pointer w-full min-h-[40px] rounded-xl bg-[#3c311c] hover:bg-[#4e3f23] text-[#f9dc98] font-bold border border-[#e0a84b]/50 disabled:opacity-50"
              >
                طنین صدا در آسمان
              </button>
            </div>

            {/* Instant Miracles */}
            <div className="space-y-2 pt-3 border-t border-[#263140]">
              <div className="font-bold text-[#e0a84b]">معجزات فوری</div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    onUpdateSettings({ weather: 'stormy', activeFlash: 1 });
                    onTriggerEvent('رعدوبرق شدید و طوفانی ناگهانی آسمان را شکافت!', 'miracle');
                  }}
                  className="cursor-pointer min-h-[42px] rounded-xl bg-[#1f2c3c] hover:bg-[#29394d] font-semibold border border-[#34465e] disabled:opacity-50"
                >
                  رعد و طوفان ناگهانی
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    onUpdateSettings({ weather: 'snowy', temperatureC: -2, season: 'winter' });
                    onTriggerEvent('در عرض چند ثانیه هوا یخ بست و برف سنگین شروع به باریدن کرد!', 'miracle');
                  }}
                  className="cursor-pointer min-h-[42px] rounded-xl bg-[#1f2c3c] hover:bg-[#29394d] font-semibold border border-[#34465e] disabled:opacity-50"
                >
                  برف ناگهانی
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    onUpdateSettings({ gravity: 'zero' });
                    onTriggerEvent('ناگهان جاذبه زمین ناپدید شد و همه روی هوا شناور شدند!', 'miracle');
                  }}
                  className="cursor-pointer min-h-[42px] rounded-xl bg-[#2a233d] hover:bg-[#372e50] font-semibold border border-[#524378] disabled:opacity-50"
                >
                  بی‌وزنی ناگهانی
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    onUpdateSettings({ activeShake: 1.4 });
                    onTriggerEvent('لرزش شدیدی زمین شهر را تکان داد و آب فواره موج برداشت.', 'miracle');
                  }}
                  className="cursor-pointer min-h-[42px] rounded-xl bg-[#382320] hover:bg-[#4b2f2b] font-semibold border border-[#6e3e37] disabled:opacity-50"
                >
                  زلزله خفیف
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    onUpdateSettings({ timeMinutes: 22 * 60, lightsOn: true });
                    onTriggerEvent('روز در یک چشم بر هم زدن به شب تاریک تبدیل شد!', 'miracle');
                  }}
                  className="cursor-pointer min-h-[42px] rounded-xl bg-[#1b2236] hover:bg-[#252f4a] font-semibold border border-[#334163] disabled:opacity-50"
                >
                  شب ناگهانی
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    onUpdateSettings({ weather: 'sunny', gravity: 'normal', season: 'spring', temperatureC: 20, lightsOn: 'auto' });
                    onTriggerEvent('آرامش و آفتاب لطیف دوباره بر بام‌شهر سایه انداخت.', 'miracle');
                  }}
                  className="cursor-pointer min-h-[42px] rounded-xl bg-[#1f352b] hover:bg-[#284438] font-semibold border border-[#35634f] disabled:opacity-50"
                >
                  بازگردانی آرامش
                </button>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onTriggerEvent(
                    'من خالق و خدای بام‌شهر هستم؛ تا امروز در میان شما مثل یک انسان زندگی می‌کردم و حالا حقیقت را به همه می‌گویم.',
                    'reveal_all'
                  )
                }
                className="cursor-pointer w-full min-h-[44px] rounded-xl bg-[#c83f33] hover:bg-[#da4b3e] text-white font-bold disabled:opacity-50"
              >
                آشکار کردن خدا بودن برای تمام شهر
              </button>
            </div>
          </div>
        )}

        {tab === 'residents' && (
          <div className="space-y-3">
            {/* Player Human Persona Customization */}
            <div className="rounded-xl bg-[#19222e] border border-[#2a3647] p-3 space-y-2">
              <div className="font-bold text-[#e0a84b]">هویت انسانی شما</div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={player.name}
                  onChange={(e) => onUpdatePlayer({ name: e.target.value })}
                  placeholder="نام انسانی"
                  className="rounded-lg bg-[#10161f] border border-[#2e3c50] px-2.5 py-1.5 text-[#f4f0e8]"
                />
                <input
                  type="text"
                  value={player.job}
                  onChange={(e) => onUpdatePlayer({ job: e.target.value })}
                  placeholder="شغل پوششی"
                  className="rounded-lg bg-[#10161f] border border-[#2e3c50] px-2.5 py-1.5 text-[#f4f0e8]"
                />
              </div>
              <button
                type="button"
                onClick={() => onUpdatePlayer({ auraHidden: !player.auraHidden })}
                className="cursor-pointer w-full min-h-[34px] rounded-lg bg-[#222d3c] text-[11px] font-semibold text-[#dce4ee]"
              >
                هاله طلایی در حالت خدا: {player.auraHidden ? 'مخفی' : 'نمایش'}
              </button>
            </div>

            {/* Generate New AI Resident */}
            <div className="rounded-xl bg-[#19222e] border border-[#2a3647] p-3 space-y-2">
              <div className="font-bold text-[#e0a84b]">خلق ساکن جدید با هوش مصنوعی</div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newResidentHint}
                  onChange={(e) => setNewResidentHint(e.target.value)}
                  placeholder="مثلاً: یک نقاش پیر مرموز..."
                  className="flex-1 rounded-lg bg-[#10161f] border border-[#2e3c50] px-2.5 py-2 text-[#f4f0e8]"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    const h = newResidentHint.trim();
                    setNewResidentHint('');
                    await onGenerateResident(h);
                  }}
                  className="cursor-pointer px-3.5 rounded-lg bg-[#2f8465] hover:bg-[#389b77] text-white font-bold disabled:opacity-50"
                >
                  خلق
                </button>
              </div>
            </div>

            {/* Roster */}
            <div className="space-y-1.5">
              {residents.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onSelectResident(r.id)}
                  className="cursor-pointer w-full text-right rounded-xl bg-[#18212d] hover:bg-[#202c3d] border border-[#2a3647] p-3 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm text-[#f4f0e8]">{r.name}</span>
                    <span className="text-[11px] text-[#9aa8b8]">{getLocationById(r.currentLocationId).name}</span>
                  </div>
                  <div className="text-[11px] text-[#a8b5c4] mt-0.5">
                    {r.job} · {r.mood} · دوستی <span dir="ltr" className="font-mono-num">{r.playerRelation.friendship}</span>
                  </div>
                  <div className="text-[11px] text-[#e0a84b] mt-1">{formatBeliefLabel(r)}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        {tab === 'logs' && (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onExportWorld}
                className="cursor-pointer flex-1 min-h-[38px] rounded-lg bg-[#1d2a3a] hover:bg-[#27384d] font-bold border border-[#32465f]"
              >
                دانلود پشتیبان (JSON)
              </button>
              <button
                type="button"
                onClick={onResetWorld}
                className="cursor-pointer flex-1 min-h-[38px] rounded-lg bg-[#4a2220] hover:bg-[#5e2a28] text-[#ffd4cf] font-bold"
              >
                بازنشانی کامل دنیا
              </button>
            </div>

            <div className="space-y-2">
              {logs.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-xl bg-[#17202b] border border-[#263242] p-2.5 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] text-[#98a7b8]">
                    <span className="font-bold text-[#e0a84b]">
                      {entry.actorName}
                      {entry.secondaryName ? ` ← ${entry.secondaryName}` : ''}
                    </span>
                    <span dir="ltr" className="font-mono-num">
                      روز {entry.day} · {formatWorldClock(entry.timeMinutes)}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-[#ece7de]">{entry.text}</p>
                  {entry.innerThought && (
                    <div className="text-[11px] text-[#f0ca7d]">ذهن: «{entry.innerThought}»</div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
