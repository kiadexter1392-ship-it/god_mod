import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import {
  EndSensitivity,
  GoogleGenAI,
  Modality,
  StartSensitivity,
  ThinkingLevel,
  Type,
  type FunctionDeclaration,
  type LiveServerMessage,
} from '@google/genai';
import { WebSocketServer } from 'ws';
import { createServer as createViteServer } from 'vite';

const PORT = Number(process.env.PORT) || 3000;
const MODEL = 'gemini-3.5-flash-lite';

const VALID_LOCATIONS = new Set([
  'plaza',
  'cafe',
  'bakery',
  'library',
  'clinic',
  'park',
  'market',
  'home_north',
  'home_east',
  'home_south',
]);

const LOCATION_LIST_FA =
  'plaza (میدان اصلی), cafe (کافه آفتاب), bakery (نانوایی سنتی), library (کتابخانه), clinic (درمانگاه), park (پارک چنار), market (بازارچه), home_north (کوچه شمالی), home_east (کوچه شرقی), home_south (کوچه جنوبی)';

const WEATHER_FA: Record<string, string> = {
  sunny: 'آفتابی',
  cloudy: 'ابری',
  rainy: 'بارانی',
  snowy: 'برفی',
  stormy: 'طوفانی',
  foggy: 'مه‌آلود',
};

const SEASON_FA: Record<string, string> = {
  spring: 'بهار',
  summer: 'تابستان',
  autumn: 'پاییز',
  winter: 'زمستان',
};

const GRAVITY_FA: Record<string, string> = {
  normal: 'جاذبه طبیعی زمین',
  low: 'جاذبه بسیار کم (آدم‌ها و اشیاء آرام و سبک‌تر حرکت می‌کنند)',
  zero: 'بی‌وزنی کامل (همه روی هوا شناور می‌شوند!)',
};

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const ALLOWED_VOICES = new Set(['Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir']);

const ALLOWED_ACTION_TYPES = new Set([
  'none',
  'take_photo',
  'lead_player',
  'follow_player',
  'give_item',
  'trade_money',
  'start_goal',
  'wait_here',
  'walk_to',
]);

const ALLOWED_ITEM_KINDS = new Set(['food', 'drink', 'item', 'photo', 'clue']);

function sanitizeAction(raw: unknown, fallbackLoc: string) {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const type = typeof obj.type === 'string' && ALLOWED_ACTION_TYPES.has(obj.type) ? obj.type : 'none';
  if (type === 'none') return { type: 'none' as const };
  const itemKindRaw = typeof obj.itemKind === 'string' ? obj.itemKind : 'item';
  return {
    type,
    destinationId: obj.destinationId ? safeLocation(obj.destinationId, fallbackLoc) : undefined,
    itemName: sanitizeText(obj.itemName, 60) || undefined,
    itemDesc: sanitizeText(obj.itemDesc, 160) || undefined,
    itemKind: ALLOWED_ITEM_KINDS.has(itemKindRaw) ? itemKindRaw : 'item',
    moneyDelta: typeof obj.moneyDelta === 'number' || typeof obj.moneyDelta === 'string'
      ? clampNum(obj.moneyDelta, -500, 500, 0)
      : undefined,
    photoCaption: sanitizeText(obj.photoCaption, 140) || undefined,
    goalTitle: sanitizeText(obj.goalTitle, 110) || undefined,
    goalReason: sanitizeText(obj.goalReason, 180) || undefined,
    goalProgress: typeof obj.goalProgress === 'number' || typeof obj.goalProgress === 'string'
      ? clampNum(obj.goalProgress, 0, 100, 0)
      : undefined,
  };
}

const LIVE_WORLD_TOOLS: FunctionDeclaration[] = [
  {
    name: 'take_photo',
    description: 'واقعاً از بازیکن در دنیای سه‌بعدی با دوربین عکس می‌گیرد و آن را در آلبوم عکس ذخیره می‌کند. هر وقت گفتی عکس می‌گیرم یا از بازیکن عکس خواستی بگیری حتماً این ابزار را صدا بزن.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        caption: { type: Type.STRING, description: 'توضیح کوتاه فارسی عکس' },
      },
      required: ['caption'],
    },
  },
  {
    name: 'lead_player',
    description: 'بازیکن را واقعاً به یک مکان مشخص در شهر راهنمایی می‌کند (دنبالم بیا). تو جلوتر راه می‌روی و اگر بازیکن عقب بماند صبر می‌کنی.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        destinationId: {
          type: Type.STRING,
          description: 'یکی از: plaza, cafe, bakery, library, clinic, park, market, home_north, home_east, home_south',
        },
        reason: { type: Type.STRING, description: 'دلیل کوتاه و واقعی اینکه چرا بازیکن را به آنجا می‌بری' },
      },
      required: ['destinationId', 'reason'],
    },
  },
  {
    name: 'follow_player',
    description: 'واقعاً همراه بازیکن راه می‌روی و او را دنبال می‌کنی.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        reason: { type: Type.STRING, description: 'دلیل کوتاه فارسی' },
      },
      required: ['reason'],
    },
  },
  {
    name: 'give_item',
    description: 'یک شیء واقعی (مثل نان، قهوه، کتاب، دفترچه، دارو، گل) به کوله‌پشتی بازیکن تحویل می‌دهد.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        itemName: { type: Type.STRING, description: 'نام کوتاه شیء به فارسی' },
        itemDesc: { type: Type.STRING, description: 'توضیح کوتاه شیء' },
        itemKind: { type: Type.STRING, description: 'یکی از: food, drink, item, photo, clue' },
      },
      required: ['itemName', 'itemDesc'],
    },
  },
  {
    name: 'wait_here',
    description: 'سر جای خود می‌ایستی و بی‌هدف قدم نمی‌زنی تا با بازیکن کار داشته باشی یا منتظرش بمانی.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        reason: { type: Type.STRING, description: 'چرا اینجا می‌ایستی' },
      },
    },
  },
  {
    name: 'walk_to',
    description: 'به یک مکان مشخص در شهر برای انجام یک کار واقعی می‌روی.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        destinationId: {
          type: Type.STRING,
          description: 'یکی از: plaza, cafe, bakery, library, clinic, park, market, home_north, home_east, home_south',
        },
        reason: { type: Type.STRING, description: 'کار واقعی که در مقصد داری' },
      },
      required: ['destinationId', 'reason'],
    },
  },
];

function sanitizeText(val: unknown, maxLen = 600): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, maxLen);
}

function clampNum(val: unknown, min: number, max: number, fallback = 0): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function safeLocation(val: unknown, fallback = 'plaza'): string {
  const s = typeof val === 'string' ? val.trim() : '';
  return VALID_LOCATIONS.has(s) ? s : fallback;
}

function formatClock(mins: unknown): string {
  const n = typeof mins === 'number' && Number.isFinite(mins) ? mins : 570;
  const norm = ((Math.floor(n) % 1440) + 1440) % 1440;
  return `${String(Math.floor(norm / 60)).padStart(2, '0')}:${String(norm % 60).padStart(2, '0')}`;
}

function parseJsonSafe<T>(raw: string | undefined): T {
  const text = (raw ?? '').trim();
  if (!text) {
    throw new Error('پاسخ خالی از هوش مصنوعی دریافت شد.');
  }
  const cleaned = text.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '');
  return JSON.parse(cleaned) as T;
}

async function callGeminiJson<T>(
  systemInstruction: string,
  userPrompt: string,
  schema: Record<string, unknown>
): Promise<T> {
  if (!process.env.GEMINI_API_KEY) {
    const err = new Error('کلید API در تنظیمات سرور (Settings > Secrets) تعریف نشده است.');
    (err as Error & { statusCode?: number }).statusCode = 503;
    throw err;
  }

  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const interaction = await ai.interactions.create({
        model: MODEL,
        system_instruction: systemInstruction,
        input: userPrompt,
        generation_config: {
          thinking_level: 'minimal',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
        store: false,
      });
      return parseJsonSafe<T>(interaction.output_text);
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (/401|403|404|400|API_KEY_INVALID|PERMISSION_DENIED/i.test(msg)) {
        break;
      }
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  throw lastErr;
}

function handleApiError(res: Response, err: unknown) {
  const statusCode =
    typeof (err as { statusCode?: number })?.statusCode === 'number'
      ? (err as { statusCode: number }).statusCode
      : typeof (err as { status?: number })?.status === 'number'
        ? (err as { status: number }).status
        : 500;
  const rawMsg = err instanceof Error ? err.message : 'خطای ارتباط با سرویس هوش مصنوعی.';
  if (/API_KEY_INVALID|PERMISSION_DENIED|403/i.test(rawMsg)) {
    res.status(403).json({
      error: 'کلید Gemini API معتبر نیست. لطفاً آن را در Settings > Secrets بررسی کنید.',
    });
    return;
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(rawMsg)) {
    res.status(429).json({
      error: 'سقف درخواست لحظه‌ای پر شده است. چند ثانیه بعد دوباره تلاش کنید.',
    });
    return;
  }
  res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 500).json({
    error: rawMsg.slice(0, 300),
  });
}

function buildWorldContext(world: Record<string, unknown> | undefined): string {
  const settings = (world?.settings ?? {}) as Record<string, unknown>;
  const weather = WEATHER_FA[String(settings.weather ?? 'sunny')] ?? 'آفتابی';
  const season = SEASON_FA[String(settings.season ?? 'spring')] ?? 'بهار';
  const gravity = GRAVITY_FA[String(settings.gravity ?? 'normal')] ?? 'طبیعی';
  const temp = typeof settings.temperatureC === 'number' ? settings.temperatureC : 19;
  const day = typeof settings.day === 'number' ? settings.day : 1;
  const clock = formatClock(settings.timeMinutes);
  const recentEvents = Array.isArray(world?.recentEvents)
    ? world.recentEvents.slice(-5).map((e) => sanitizeText(e, 180)).filter(Boolean)
    : [];

  return [
    `شهر: ${sanitizeText(world?.townName, 60) || 'بام‌شهر'}`,
    `زمان: روز ${day}، ساعت ${clock}`,
    `فصل و هوا: ${season}، ${weather}، دما ${temp} درجه سانتی‌گراد`,
    `وضعیت فیزیک و جاذبه: ${gravity}`,
    recentEvents.length ? `اتفاق‌های اخیر شهر:\n- ${recentEvents.join('\n- ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function buildResidentDossier(r: Record<string, unknown>, rumors?: unknown[]): string {
  const rId = String(r.id ?? '');
  const memories = Array.isArray(r.memories)
    ? r.memories.slice(-10).map((m: Record<string, unknown>) => `- ${sanitizeText(m?.text, 200)}`).join('\n')
    : 'هنوز خاطره خاصی ثبت نشده.';
  const rel = (r.playerRelation ?? {}) as Record<string, unknown>;
  const goal = (r.activeGoal ?? null) as Record<string, unknown> | null;
  const goalLine = goal && goal.title
    ? `هدف فعال همین لحظه: «${sanitizeText(goal.title, 120)}» (${clampNum(goal.progress, 0, 100, 0)}٪، وضعیت: ${sanitizeText(goal.status, 20) || 'active'}، مقصد: ${safeLocation(goal.destinationId)}) — دلیل: ${sanitizeText(goal.reason, 180)}`
    : `هدف اصلی: ${sanitizeText(r.coreGoal, 200)}`;
  const knownRumors = Array.isArray(rumors)
    ? (rumors as Array<Record<string, unknown>>)
        .filter((rm) => Array.isArray(rm.knownBy) && rm.knownBy.includes(rId))
        .slice(0, 5)
        .map((rm) => `[id=${String(rm.id ?? '')}] (${sanitizeText(rm.kind, 20)}) ${sanitizeText(rm.text, 180)} — اعتبار ${clampNum(rm.credibility, 0, 100, 60)}%`)
    : [];
  const otherRels = r.relations && typeof r.relations === 'object'
    ? Object.entries(r.relations as Record<string, Record<string, unknown>>)
        .slice(0, 6)
        .map(([k, v]) => `${k}: امتیاز ${clampNum(v?.score, -100, 100, 45)} (${sanitizeText(v?.note, 80)})`)
        .join(' | ')
    : '';
  return [
    `شناسه: ${rId} | نام: ${sanitizeText(r.name, 60)} (${clampNum(r.age, 12, 95, 30)} ساله) — شغل: ${sanitizeText(r.job, 80)}`,
    `شخصیت: ${sanitizeText(r.personality, 260)}`,
    `پیشینه: ${sanitizeText(r.bio, 300)}`,
    goalLine,
    `وضعیت فعالیت: ${sanitizeText(r.activityState, 40) || 'working'} | کار فعلی: ${sanitizeText(r.actionLabel, 140)}`,
    `باور فعلی درباره واقعیت: ${sanitizeText(r.beliefAboutReality, 240)}`,
    `حال و هوای فعلی: ${sanitizeText(r.mood, 80)} | شادی: ${clampNum(r.happiness, 0, 100, 70)} | انرژی: ${clampNum(r.energy, 0, 100, 70)} | پول: ${clampNum(r.money, 0, 999999, 200)}`,
    `مکان فعلی: ${safeLocation(r.currentLocationId)}`,
    `آیا باور دارد مخاطب خدا/خالق است؟ ${r.believesPlayerIsGod ? 'بله، اکنون می‌داند.' : 'خیر! او مخاطب را یک انسان عادی می‌داند.'}`,
    `آیا می‌داند خودش هوش مصنوعی/شبیه‌ساز است؟ ${r.knowsAiOrSimulation ? 'بله.' : 'خیر! مطلقاً باور دارد انسان واقعی است.'}`,
    `رابطه فعلی با مخاطب: دوستی=${clampNum(rel.friendship, 0, 100, 30)}، اعتماد=${clampNum(rel.trust, 0, 100, 40)}، ترس=${clampNum(rel.fear, 0, 100, 0)}، شک=${clampNum(rel.suspicion, 0, 100, 0)} (${sanitizeText(rel.summary, 160)})`,
    otherRels ? `روابط با اهالی: ${otherRels}` : '',
    knownRumors.length > 0 ? `شایعه‌ها و خبرهایی که شنیده است:\n- ${knownRumors.join('\n- ')}` : 'شایعه خاصی نشنیده است.',
    `خاطره‌ها:\n${memories}`,
  ]
    .filter(Boolean)
    .join('\n');
}

const CORE_REALISM_RULE = `
قانون بنیادین و مطلق:
- تو یک انسان مستقل، دارای مشغله واقعی، دغدغه، عجله، کنجکاوی و محدودیت‌های واقعی در شهر «بام‌شهر» هستی.
- اکیداً ممنوع: حرف‌های کلیشه‌ای، بیش‌ازحد مودب، گل و بلبل و تعارف‌های توخالی نزن! اگر سرت شلوغ است، بگو. اگر پول یا کمک یا دلیلی می‌خواهی، صریح بگو. اگر چیزی را قبول نداری، رد کن یا چانه بزن.
- اکیداً ممنوع: وعده کار عملی نده مگر اینکه واقعاً آن را با executedAction اجرا کنی!
  * اگر می‌گویی «الان ازت عکس می‌گیرم / لبخند بزن»: حتماً executedAction.type = "take_photo" بگذار تا دوربین واقعاً عکس بگیرد!
  * اگر می‌گویی «دنبالم بیا / بیا بریم فلان جا»: حتماً executedAction.type = "lead_player" و destinationId دقیق بگذار تا واقعاً جلو بیفتی و او را راهنمایی کنی!
  * اگر می‌گویی «همراهت میام»: حتماً executedAction.type = "follow_player" بگذار!
  * اگر می‌گویی «این نان / قهوه / کتاب / دارو / دفترچه مال تو»: حتماً executedAction.type = "give_item" و itemName/itemDesc/itemKind را پر کن تا واقعاً وارد کوله‌پشتی بازیکن شود!
  * اگر می‌گویی «بابت این کار پول بده / بگیر»: حتماً executedAction.type = "trade_money" و moneyDelta (+ داده‌شده به بازیکن، - گرفته‌شده از بازیکن) بگذار!
  * اگر برنامه یا کار مشخص جدیدی برای خودت تعریف می‌کنی: حتماً executedAction.type = "start_goal" با goalTitle و goalReason و destinationId بگذار!
  * اگر می‌خواهی سر جایت بمانی و حرف بزنی یا منتظر بازیکن بمانی: executedAction.type = "wait_here" بگذار تا بی‌هدف راه نروی!
- تا وقتی در پروفایل شخصیتت نوشته نشده «آیا باور دارد مخاطب خدا است؟ بله»، او را یک انسان عادی بدان.
- تا وقتی نوشته نشده «آیا می‌داند هوش مصنوعی است؟ بله»، مطلقاً خودت را انسان واقعی می‌دانی.
- تمام مکان‌های مجاز: ${LOCATION_LIST_FA}.
`;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, hasKey: Boolean(process.env.GEMINI_API_KEY) });
  });

  app.post('/api/world/chat', async (req: Request, res: Response) => {
    try {
      const { world, resident, message, actionType, playerMode, miracleDescription } = req.body ?? {};
      if (!resident || typeof resident !== 'object') {
        res.status(400).json({ error: 'اطلاعات ساکن ارسال نشده است.' });
        return;
      }

      const cleanMsg = sanitizeText(message, 600);
      if (!cleanMsg && actionType === 'talk') {
        res.status(400).json({ error: 'متن پیام نمی‌تواند خالی باشد.' });
        return;
      }

      const player = ((world as Record<string, unknown>)?.player ?? {}) as Record<string, unknown>;
      const history = Array.isArray(resident.chatHistory)
        ? resident.chatHistory
            .slice(-8)
            .map((h: Record<string, unknown>) => `${sanitizeText(h?.speakerName, 40)}: ${sanitizeText(h?.text, 240)}`)
            .join('\n')
        : '';

      let actionContext = '';
      switch (actionType) {
        case 'gift':
          actionContext = `مخاطب (${sanitizeText(player.name, 40) || 'آرش'}) یک هدیه کوچک و صمیمانه به تو می‌دهد و می‌گوید: «${cleanMsg || 'این هدیه برای تو است.'}»`;
          break;
        case 'invite_cafe':
          actionContext = `مخاطب تو را به یک فنجان قهوه در کافه آفتاب دعوت می‌کند و می‌گوید: «${cleanMsg || 'بیا با هم قهوه بخوریم.'}»`;
          break;
        case 'share_secret':
          actionContext = `مخاطب با لحن صمیمی یک راز شخصی را با تو در میان می‌گذارد: «${cleanMsg}»`;
          break;
        case 'joke':
          actionContext = `مخاطب یک شوخی می‌کند: «${cleanMsg}»`;
          break;
        case 'reveal_god':
          actionContext =
            `لحظه‌ای سرنوشت‌ساز! مخاطب به تو اعلام می‌کند که خودش «خدا / خالق این دنیا» است: «${cleanMsg}»` +
            (miracleDescription
              ? ` و همزمان جلوی چشم تو این معجزه غیرممکن واقعی رخ می‌دهد: ${sanitizeText(miracleDescription, 260)}.`
              : ' اما فعلاً معجزه فیزیکی خاصی جلوی چشم تو رخ نداده؛ فقط با توجه به شخصیتت، شک، ترس، هیجان یا باور واقعی‌ات واکنش نشان بده.');
          break;
        case 'show_miracle':
          actionContext = `همین الان جلوی چشم تو اتفاقی غیرقابل‌توضیح و معجزه‌آسا می‌افتد: ${sanitizeText(miracleDescription || cleanMsg, 280)}. واکنش کاملاً طبیعی انسانی تو چیست؟`;
          break;
        default:
          actionContext =
            playerMode === 'god' && !cleanMsg.includes('آرش')
              ? `صدای مخاطب (${sanitizeText(player.name, 40) || 'آرش'}) به تو می‌رسد: «${cleanMsg}»`
              : `${sanitizeText(player.name, 40) || 'آرش'} (${sanitizeText(player.job, 50) || 'تازه‌وارد'}) روبه‌روی تو ایستاده و می‌گوید: «${cleanMsg}»`;
          break;
      }

      const systemInstruction = `${CORE_REALISM_RULE}
تو اکنون دقیقاً در قالب این کاراکتر هستی و باید واکنش واقعی‌ات را به شکل JSON دقیق برگردانی.`;

      const playerInventory = Array.isArray(player.inventory)
        ? player.inventory.slice(0, 10).map((it: Record<string, unknown>) => sanitizeText(it?.name, 50)).filter(Boolean)
        : [];
      const activeGuide = ((world as Record<string, unknown>)?.activeGuide ?? null) as Record<string, unknown> | null;
      const distToPlayer =
        typeof player.x === 'number' && typeof player.z === 'number' && typeof resident.x === 'number' && typeof resident.z === 'number'
          ? Math.round(Math.hypot(player.x - resident.x, player.z - resident.z))
          : null;

      const userPrompt = `وضعیت فعلی دنیا:
${buildWorldContext(world)}

پروفایل تو:
${buildResidentDossier(resident)}

اطلاعات عینی موقعیت مخاطب:
- فاصله فعلی شما دو نفر: ${distToPlayer !== null ? `${distToPlayer} متر` : 'نامشخص'}
- وسایل داخل کوله‌پشتی مخاطب: ${playerInventory.length > 0 ? playerInventory.join('، ') : 'خالی'}
${activeGuide && activeGuide.residentId === resident.id ? `- هم‌اکنون در حال راهنمایی/همراهی او به سمت ${safeLocation(activeGuide.destinationId)} هستی (${sanitizeText(activeGuide.reason, 120)})` : ''}

آخرین گفتگوهای تو با این فرد:
${history || '(اولین گفتگوی جدی)'}

آنچه همین الان رخ داد:
${actionContext}

پاسخ تو باید واقعی، هدفمند، بدون تعارف اضافه و هم‌راستا با کار عملی‌ات باشد:
- reply: جمله کوتاه و طبیعی فارسی (۱ تا ۳ جمله؛ بدون گل و بلبل)
- innerThought: فکر خصوصی واقعی در سرت (ممکن است با حرفت فرق داشته باشد!)
- action: حرکت/زبان بدن کوتاه
- mood: حال و هوای کوتاه فارسی
- تغییرات عددی رابطه‌ات بین -25 تا +25 (معجزه بزرگ تا ±45)
- believesPlayerIsGod / knowsAiOrSimulation
- memoryToAdd: یک جمله کوتاه خاطره از این لحظه
- destinationId: مکانی که الان واقعاً قصد داری بروی (اگر قصد ماندن داری، مکان فعلی)
- relationSummary: یک جمله کوتاه درباره اینکه الان این فرد را چه کسی می‌بینی
- executedAction: **عمل واقعی که همین لحظه در دنیای سه‌بعدی اجرا می‌شود!**
  انواع مجاز type: none | take_photo | lead_player | follow_player | give_item | trade_money | start_goal | wait_here | walk_to
  اگر کاربر خواست عکس بگیری یا خودت گفتی عکس می‌گیرم → type: "take_photo" با photoCaption
  اگر گفتی «دنبالم بیا / بیا بریم فلان جا» → type: "lead_player" با destinationId و goalReason
  اگر گفتی «با تو میام» → type: "follow_player" با goalReason
  اگر چیزی به او می‌دهی (قهوه، نان، کتاب، دفترچه، دارو...) → type: "give_item" با itemName، itemDesc، itemKind (food|drink|item|photo|clue)
  اگر پول می‌دهی یا می‌گیری → type: "trade_money" با moneyDelta (+ دادن به بازیکن، - گرفتن از بازیکن)
  اگر تصمیم گرفتی کار/هدف واقعی جدیدی شروع کنی → type: "start_goal" با goalTitle، goalReason، destinationId، goalProgress
  اگر برای ادامه حرف زدن یا منتظر ماندن همین‌جا می‌مانی → type: "wait_here"`;

      const schema = {
        type: 'object',
        properties: {
          reply: { type: 'string' },
          innerThought: { type: 'string' },
          action: { type: 'string' },
          mood: { type: 'string' },
          happinessDelta: { type: 'integer' },
          trustDelta: { type: 'integer' },
          friendshipDelta: { type: 'integer' },
          fearDelta: { type: 'integer' },
          suspicionDelta: { type: 'integer' },
          believesPlayerIsGod: { type: 'boolean' },
          knowsAiOrSimulation: { type: 'boolean' },
          memoryToAdd: { type: 'string' },
          destinationId: { type: 'string' },
          relationSummary: { type: 'string' },
          executedAction: {
            type: 'object',
            properties: {
              type: { type: 'string' },
              destinationId: { type: 'string' },
              itemName: { type: 'string' },
              itemDesc: { type: 'string' },
              itemKind: { type: 'string' },
              moneyDelta: { type: 'integer' },
              photoCaption: { type: 'string' },
              goalTitle: { type: 'string' },
              goalReason: { type: 'string' },
              goalProgress: { type: 'integer' },
            },
            required: ['type'],
          },
        },
        required: [
          'reply',
          'innerThought',
          'action',
          'mood',
          'happinessDelta',
          'trustDelta',
          'friendshipDelta',
          'fearDelta',
          'suspicionDelta',
          'believesPlayerIsGod',
          'knowsAiOrSimulation',
          'memoryToAdd',
          'destinationId',
          'relationSummary',
          'executedAction',
        ],
      };

      const data = await callGeminiJson<Record<string, unknown>>(systemInstruction, userPrompt, schema);
      const fallbackLoc = safeLocation(resident.targetLocationId, 'plaza');

      res.json({
        reply: sanitizeText(data.reply, 600) || 'الان یکم سرم شلوغه، منظورت چیه؟',
        innerThought: sanitizeText(data.innerThought, 400),
        action: sanitizeText(data.action, 200),
        mood: sanitizeText(data.mood, 80) || resident.mood,
        happinessDelta: clampNum(data.happinessDelta, -45, 45),
        trustDelta: clampNum(data.trustDelta, -45, 45),
        friendshipDelta: clampNum(data.friendshipDelta, -45, 45),
        fearDelta: clampNum(data.fearDelta, -45, 45),
        suspicionDelta: clampNum(data.suspicionDelta, -45, 45),
        believesPlayerIsGod: Boolean(data.believesPlayerIsGod),
        knowsAiOrSimulation: Boolean(data.knowsAiOrSimulation),
        memoryToAdd: sanitizeText(data.memoryToAdd, 240),
        destinationId: safeLocation(data.destinationId, fallbackLoc),
        relationSummary: sanitizeText(data.relationSummary, 200),
        executedAction: sanitizeAction(data.executedAction, fallbackLoc),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/world/tick', async (req: Request, res: Response) => {
    try {
      const { world, resident, partner } = req.body ?? {};
      if (!resident || typeof resident !== 'object') {
        res.status(400).json({ error: 'اطلاعات ساکن نامعتبر است.' });
        return;
      }

      const systemInstruction = `${CORE_REALISM_RULE}
این یک لحظه واقعی از زندگی روزمره ساکنان بام‌شهر است. تصمیم‌ها، افکار و حرف‌ها هیچ سناریوی از پیش نوشته‌شده‌ای ندارند و کاملاً بر اساس شخصیت، خاطرات، هوا، ساعت و اتفاق‌های اخیر خودشان شکل می‌گیرند.`;

      const rumors = Array.isArray(world?.rumors) ? world.rumors : [];
      const groups = Array.isArray(world?.groups) ? world.groups : [];
      const groupSummary = groups
        .slice(0, 6)
        .map((g: Record<string, unknown>) => `${sanitizeText(g.name, 50)} (${Array.isArray(g.memberIds) ? g.memberIds.join(',') : ''})`)
        .join(' | ');
      const hasPartner = partner && typeof partner === 'object' && typeof partner.id === 'string';
      const userPrompt = hasPartner
        ? `وضعیت دنیا:
${buildWorldContext(world)}
${groupSummary ? `گروه‌ها و حلقه‌های فعلی شهر: ${groupSummary}` : ''}

شخص اول:
${buildResidentDossier(resident, rumors)}

شخص دوم (در نزدیکی او است و قرار است گفتگوی واقعی دونفره کنند):
${buildResidentDossier(partner, rumors)}

این دو نفر یک گفتگوی واقعی، زنده و چندنوبتی (۳ تا ۴ نوبت رفت‌وبرگشت در dialogueTurns با speakerId دقیق) درباره هدف فعال‌شان، کار، اختلاف‌نظر واقعی، معامله یا شایعه/معجزه‌ای که شنیده‌اند می‌کنند — بدون حرف‌های گل و بلبل!
- اگر یکی از دو نفر شایعه/راز/معجزه‌ای می‌داند و طرف مقابل هنوز نمی‌داند، می‌تواند آن را منتقل کند (rumorSpreadId را برابر id همان شایعه بگذار).
- اگر موضوع تازه، معجزه، مشکوک یا درگیری مهمی در این گفتگو پیش آمد، rumorToCreate بساز.
- اگر دو نفر سر موضوعی اختلاف یا بحث واقعی داشتند، conflictFlag = true و relationDelta منفی (-8 تا -25) بده!
- اگر این دو با هم متحد شدند یا روی یک پروژه/هدف یا گروه جدید توافق کردند، groupUpdate بساز!
خروجی JSON بده شامل:
- innerThought: فکر درونی شخص اول
- speech: اولین جمله شخص اول به شخص دوم
- partnerSpeech: آخرین یا مهم‌ترین پاسخ شخص دوم
- dialogueTurns: آرایه‌ای از ۳ تا ۴ نوبت دقیق [{ speakerId, text }] بین ${String(resident.id)} و ${String(partner.id)}
- action: کار عملی شخص اول
- mood: حال شخص اول
- happinessDelta (-15 تا 15), energyDelta (-10 تا 10)
- destinationId: مکانی که شخص اول برای ادامه هدفش می‌رود
- memoryToAdd: خاطره کوتاه شخص اول
- partnerMemoryToAdd: خاطره کوتاه شخص دوم
- relationDelta: تغییر صمیمیت دو نفر (-25 تا +18)
- trustDelta: تغییر اعتماد دو نفر (-20 تا +15)
- suspicionDelta: تغییر شک (-10 تا +20)
- relationNote: توضیح یک‌خطی درباره رابطه این دو
- conflictFlag: true اگر بحث یا درگیری واقعی رخ داد
- rumorSpreadId: id شایعه‌ای که منتقل شد (اختیاری)
- rumorToCreate: اگر شایعه/خبر جدیدی درست شد ({ text, kind: gossip|miracle|conflict|goal|secret, credibility: 0..100, intensity: 1..10 })
- groupUpdate: اگر گروه/حلقه یا ائتلاف جدیدی شکل گرفت یا عوض شد ({ name, description, mood: friendly|secret|tense, memberIds: [...] })
- goalUpdate: به‌روزرسانی پیشرفت هدف فعال شخص اول ({ title, reason, destinationId, progress (0..100), status })`
        : `وضعیت دنیا:
${buildWorldContext(world)}

پروفایل تو:
${buildResidentDossier(resident, rumors)}

بر اساس «هدف فعال همین لحظه»، شایعه‌هایی که شنیده‌ای و شرایط واقعی شهر، دقیقاً چه قدم عملی بعدی برمی‌داری؟ بی‌هدف قدم نزن!
خروجی JSON بده شامل:
- innerThought: فکر درونی واقعی و مشخص
- speech: جمله کوتاه (یا "" اگر ساکت هستی)
- action: کار عملی مشخصی که الان انجام می‌دهی
- mood: حال و هوای فعلی
- happinessDelta (-15 تا 15), energyDelta (-10 تا 10)
- destinationId: مقصد واقعی قدم بعدی هدفت
- memoryToAdd: اگر پیشرفت واقعی یا تصمیم مهمی گرفتی یک جمله کوتاه، وگرنه ""
- goalUpdate: به‌روزرسانی واقعی هدف ({ title, reason, destinationId, progress (0..100), status (active|waiting|done) }). اگر درصد به ۱۰۰ رسید status را done کن یا هدف بعدی واقعی تعریف کن.`;

      const schema = {
        type: 'object',
        properties: {
          innerThought: { type: 'string' },
          speech: { type: 'string' },
          partnerSpeech: { type: 'string' },
          dialogueTurns: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                speakerId: { type: 'string' },
                text: { type: 'string' },
              },
              required: ['speakerId', 'text'],
            },
          },
          action: { type: 'string' },
          mood: { type: 'string' },
          happinessDelta: { type: 'integer' },
          energyDelta: { type: 'integer' },
          destinationId: { type: 'string' },
          memoryToAdd: { type: 'string' },
          partnerMemoryToAdd: { type: 'string' },
          relationDelta: { type: 'integer' },
          trustDelta: { type: 'integer' },
          suspicionDelta: { type: 'integer' },
          relationNote: { type: 'string' },
          conflictFlag: { type: 'boolean' },
          rumorSpreadId: { type: 'string' },
          rumorToCreate: {
            type: 'object',
            properties: {
              text: { type: 'string' },
              kind: { type: 'string' },
              credibility: { type: 'integer' },
              intensity: { type: 'integer' },
            },
            required: ['text', 'kind'],
          },
          groupUpdate: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              description: { type: 'string' },
              mood: { type: 'string' },
              memberIds: { type: 'array', items: { type: 'string' } },
            },
            required: ['name', 'memberIds'],
          },
          goalUpdate: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              reason: { type: 'string' },
              destinationId: { type: 'string' },
              progress: { type: 'integer' },
              status: { type: 'string' },
            },
          },
        },
        required: ['innerThought', 'speech', 'action', 'mood', 'happinessDelta', 'energyDelta', 'destinationId', 'memoryToAdd'],
      };

      const data = await callGeminiJson<Record<string, unknown>>(systemInstruction, userPrompt, schema);
      const rawGoal = data.goalUpdate && typeof data.goalUpdate === 'object' ? (data.goalUpdate as Record<string, unknown>) : undefined;
      const rawRumor = data.rumorToCreate && typeof data.rumorToCreate === 'object' ? (data.rumorToCreate as Record<string, unknown>) : undefined;
      const rawGroup = data.groupUpdate && typeof data.groupUpdate === 'object' ? (data.groupUpdate as Record<string, unknown>) : undefined;
      const fallbackLoc = safeLocation(resident.targetLocationId, 'plaza');
      const allowedRumorKinds = new Set(['gossip', 'miracle', 'conflict', 'goal', 'secret']);
      const allowedGroupMoods = new Set(['friendly', 'secret', 'tense']);

      const cleanTurns = hasPartner && Array.isArray(data.dialogueTurns)
        ? (data.dialogueTurns as Array<Record<string, unknown>>)
            .slice(0, 4)
            .map((t) => ({
              speakerId: String(t?.speakerId) === String(partner.id) ? String(partner.id) : String(resident.id),
              text: sanitizeText(t?.text, 240),
            }))
            .filter((t) => t.text.length > 0)
        : undefined;

      res.json({
        residentId: String(resident.id),
        partnerId: hasPartner ? String(partner.id) : undefined,
        innerThought: sanitizeText(data.innerThought, 360),
        speech: sanitizeText(data.speech, 260),
        partnerSpeech: hasPartner ? sanitizeText(data.partnerSpeech, 260) : undefined,
        dialogueTurns: cleanTurns && cleanTurns.length > 0 ? cleanTurns : undefined,
        action: sanitizeText(data.action, 180),
        mood: sanitizeText(data.mood, 80) || resident.mood,
        happinessDelta: clampNum(data.happinessDelta, -15, 15),
        energyDelta: clampNum(data.energyDelta, -10, 10),
        destinationId: safeLocation(data.destinationId, fallbackLoc),
        memoryToAdd: sanitizeText(data.memoryToAdd, 220),
        partnerMemoryToAdd: hasPartner ? sanitizeText(data.partnerMemoryToAdd, 220) : undefined,
        relationDelta: hasPartner ? clampNum(data.relationDelta, -25, 18) : undefined,
        trustDelta: hasPartner ? clampNum(data.trustDelta, -20, 15) : undefined,
        suspicionDelta: hasPartner ? clampNum(data.suspicionDelta, -10, 20) : undefined,
        relationNote: hasPartner ? sanitizeText(data.relationNote, 180) : undefined,
        conflictFlag: Boolean(data.conflictFlag),
        rumorSpreadId: typeof data.rumorSpreadId === 'string' && data.rumorSpreadId.trim() ? data.rumorSpreadId.trim().slice(0, 64) : undefined,
        rumorToCreate:
          rawRumor && sanitizeText(rawRumor.text, 220)
            ? {
                text: sanitizeText(rawRumor.text, 220),
                kind: allowedRumorKinds.has(String(rawRumor.kind)) ? String(rawRumor.kind) : 'gossip',
                credibility: clampNum(rawRumor.credibility, 10, 100, 65),
                intensity: clampNum(rawRumor.intensity, 1, 10, 5),
              }
            : undefined,
        groupUpdate:
          rawGroup && sanitizeText(rawGroup.name, 60) && Array.isArray(rawGroup.memberIds)
            ? {
                name: sanitizeText(rawGroup.name, 60),
                description: sanitizeText(rawGroup.description, 180),
                mood: allowedGroupMoods.has(String(rawGroup.mood)) ? String(rawGroup.mood) : 'friendly',
                memberIds: rawGroup.memberIds.map((m) => String(m)).filter(Boolean).slice(0, 8),
              }
            : undefined,
        goalUpdate: rawGoal
          ? {
              title: sanitizeText(rawGoal.title, 120) || undefined,
              reason: sanitizeText(rawGoal.reason, 200) || undefined,
              destinationId: rawGoal.destinationId ? safeLocation(rawGoal.destinationId, fallbackLoc) : undefined,
              progress: typeof rawGoal.progress === 'number' || typeof rawGoal.progress === 'string'
                ? clampNum(rawGoal.progress, 0, 100, 0)
                : undefined,
              status:
                rawGoal.status === 'waiting' || rawGoal.status === 'done' || rawGoal.status === 'active'
                  ? rawGoal.status
                  : undefined,
            }
          : undefined,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/world/give-item', async (req: Request, res: Response) => {
    try {
      const { world, resident, item, playerMode } = req.body ?? {};
      if (!resident || typeof resident !== 'object' || !item || typeof item !== 'object') {
        res.status(400).json({ error: 'اطلاعات شخصیت یا شیء نامعتبر است.' });
        return;
      }

      const rumors = Array.isArray(world?.rumors) ? world.rumors : [];
      const playerName = sanitizeText(world?.player?.name, 60) || 'تازه‌وارد';
      const itemName = sanitizeText(item.name, 80) || 'هدیه';
      const itemDesc = sanitizeText(item.description, 200);
      const itemKind = sanitizeText(item.kind, 20) || 'item';
      const itemFrom = sanitizeText(item.fromName, 60);

      const systemInstruction = `${CORE_REALISM_RULE}
بازیکن یک شیء واقعی از کوله‌پشتی‌اش را الان به دست تو می‌دهد. واکنشت باید کاملاً طبیعی، مرتبط با شخصیت، نیازها و هدف فعلی تو باشد (اگر این شیء به هدفت کمک می‌کند هیجان‌زده شو و درصد هدفت را بالا ببر؛ اگر بی‌ربط یا عجیب است واکنش واقعی و صادقانه نشان بده!).`;

      const userPrompt = `وضعیت دنیا:
${buildWorldContext(world)}

پروفایل تو:
${buildResidentDossier(resident, rumors)}

«${playerName}» (حالت: ${playerMode === 'god' ? 'انسان/ظاهر عادی برای تو' : 'انسان'}) همین الان این شیء واقعی را به دست تو داد:
- نام شیء: ${itemName} (${itemKind})
- توضیح: ${itemDesc || 'بدون توضیح'}
- قبلاً از طرف: ${itemFrom || 'نامشخص'}

خروجی JSON بده شامل: reply, innerThought, action, mood, happinessDelta, trustDelta, friendshipDelta, suspicionDelta, memoryToAdd, relationSummary, goalUpdate (اختیاری), rumorToCreate (اختیاری), executedAction.`;

      const schema = {
        type: 'object',
        properties: {
          reply: { type: 'string' },
          innerThought: { type: 'string' },
          action: { type: 'string' },
          mood: { type: 'string' },
          happinessDelta: { type: 'integer' },
          trustDelta: { type: 'integer' },
          friendshipDelta: { type: 'integer' },
          suspicionDelta: { type: 'integer' },
          memoryToAdd: { type: 'string' },
          relationSummary: { type: 'string' },
          goalUpdate: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              reason: { type: 'string' },
              destinationId: { type: 'string' },
              progress: { type: 'integer' },
              status: { type: 'string' },
            },
          },
          rumorToCreate: {
            type: 'object',
            properties: {
              text: { type: 'string' },
              kind: { type: 'string' },
              credibility: { type: 'integer' },
            },
            required: ['text', 'kind'],
          },
          executedAction: {
            type: 'object',
            properties: {
              type: { type: 'string' },
              destinationId: { type: 'string' },
              itemName: { type: 'string' },
              itemDesc: { type: 'string' },
              itemKind: { type: 'string' },
              moneyDelta: { type: 'integer' },
              photoCaption: { type: 'string' },
              goalTitle: { type: 'string' },
              goalReason: { type: 'string' },
              goalProgress: { type: 'integer' },
            },
            required: ['type'],
          },
        },
        required: [
          'reply', 'innerThought', 'action', 'mood',
          'happinessDelta', 'trustDelta', 'friendshipDelta', 'suspicionDelta',
          'memoryToAdd', 'relationSummary',
        ],
      };

      const data = await callGeminiJson<Record<string, unknown>>(systemInstruction, userPrompt, schema);
      const fallbackLoc = safeLocation(resident.currentLocationId, 'plaza');
      const rawGoal = data.goalUpdate && typeof data.goalUpdate === 'object' ? (data.goalUpdate as Record<string, unknown>) : undefined;
      const rawRumor = data.rumorToCreate && typeof data.rumorToCreate === 'object' ? (data.rumorToCreate as Record<string, unknown>) : undefined;
      const allowedRumorKinds = new Set(['gossip', 'miracle', 'conflict', 'goal', 'secret']);

      res.json({
        reply: sanitizeText(data.reply, 500) || `مرسی بابت ${itemName}!`,
        innerThought: sanitizeText(data.innerThought, 360),
        action: sanitizeText(data.action, 180) || `${itemName} را تحویل می‌گیرد`,
        mood: sanitizeText(data.mood, 80) || resident.mood,
        happinessDelta: clampNum(data.happinessDelta, -30, 35),
        trustDelta: clampNum(data.trustDelta, -25, 30),
        friendshipDelta: clampNum(data.friendshipDelta, -25, 35),
        suspicionDelta: clampNum(data.suspicionDelta, -15, 35),
        memoryToAdd: sanitizeText(data.memoryToAdd, 240) || `${playerName} «${itemName}» را به من داد.`,
        relationSummary: sanitizeText(data.relationSummary, 180),
        goalUpdate: rawGoal
          ? {
              title: sanitizeText(rawGoal.title, 120) || undefined,
              reason: sanitizeText(rawGoal.reason, 200) || undefined,
              destinationId: rawGoal.destinationId ? safeLocation(rawGoal.destinationId, fallbackLoc) : undefined,
              progress: typeof rawGoal.progress === 'number' || typeof rawGoal.progress === 'string'
                ? clampNum(rawGoal.progress, 0, 100, 0)
                : undefined,
              status:
                rawGoal.status === 'waiting' || rawGoal.status === 'done' || rawGoal.status === 'active'
                  ? rawGoal.status
                  : undefined,
            }
          : undefined,
        rumorToCreate:
          rawRumor && sanitizeText(rawRumor.text, 220)
            ? {
                text: sanitizeText(rawRumor.text, 220),
                kind: allowedRumorKinds.has(String(rawRumor.kind)) ? String(rawRumor.kind) : 'gossip',
                credibility: clampNum(rawRumor.credibility, 10, 100, 70),
              }
            : undefined,
        executedAction: sanitizeAction(data.executedAction, fallbackLoc),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/world/event', async (req: Request, res: Response) => {
    try {
      const { world, residents, eventText, kind } = req.body ?? {};
      const cleanEvent = sanitizeText(eventText, 400);
      if (!cleanEvent || !Array.isArray(residents) || residents.length === 0) {
        res.status(400).json({ error: 'شرح رویداد یا لیست ساکنان خالی است.' });
        return;
      }

      const roster = residents
        .slice(0, 12)
        .map(
          (r: Record<string, unknown>) =>
            `[id=${String(r.id)}] ${sanitizeText(r.name, 50)} (${sanitizeText(r.job, 60)}) | شخصیت: ${sanitizeText(r.personality, 140)} | مکان: ${safeLocation(r.currentLocationId)} | باور فعلی درباره خدا بودن مخاطب: ${r.believesPlayerIsGod ? 'بله' : 'خیر'}`
        )
        .join('\n');

      const kindLabel =
        kind === 'sky_voice'
          ? 'یک صدای غیرطبیعی و عظیم از میان آسمان بر فراز بام‌شهر طنین می‌اندازد'
          : kind === 'reveal_all'
            ? 'حقیقت الهی آشکار می‌شود: صدای خالق بر فراز شهر اعلام می‌کند که خودش خالق بام‌شهر است و در میان آن‌ها بوده'
            : kind === 'miracle'
              ? 'یک معجزه یا پدیده خارق‌العاده واقعی در بام‌شهر رخ می‌دهد'
              : 'این رویداد واقعی در بام‌شهر اتفاق می‌افتد';

      const systemInstruction = `${CORE_REALISM_RULE}
هر ساکن باید کاملاً مطابق شخصیت، سن، شغل و منطق خودش واکنش متفاوتی نشان دهد. بعضی ممکن است بترسند، بعضی علمی توجیه کنند، بعضی هیجان‌زده شوند و بعضی با آرامش نگاه کنند.`;

      const userPrompt = `وضعیت فعلی دنیا:
${buildWorldContext(world)}

رویدادی که همین الان رخ داد (${kindLabel}):
«${cleanEvent}»

ساکنان حاضر در شهر:
${roster}

برای تک‌تک ساکنان بالا (با همان id دقیق)، واکنش واقعی‌شان را در قالب JSON برگردان.`;

      const schema = {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          reactions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                residentId: { type: 'string' },
                speech: { type: 'string' },
                innerThought: { type: 'string' },
                action: { type: 'string' },
                mood: { type: 'string' },
                happinessDelta: { type: 'integer' },
                trustDelta: { type: 'integer' },
                fearDelta: { type: 'integer' },
                suspicionDelta: { type: 'integer' },
                believesPlayerIsGod: { type: 'boolean' },
                memoryToAdd: { type: 'string' },
                destinationId: { type: 'string' },
              },
              required: [
                'residentId',
                'speech',
                'innerThought',
                'action',
                'mood',
                'happinessDelta',
                'trustDelta',
                'fearDelta',
                'suspicionDelta',
                'believesPlayerIsGod',
                'memoryToAdd',
                'destinationId',
              ],
            },
          },
        },
        required: ['summary', 'reactions'],
      };

      const data = await callGeminiJson<Record<string, unknown>>(systemInstruction, userPrompt, schema);
      const rawReactions = Array.isArray(data.reactions) ? data.reactions : [];
      const reactions = rawReactions.map((rx: Record<string, unknown>) => ({
        residentId: String(rx.residentId ?? ''),
        speech: sanitizeText(rx.speech, 260),
        innerThought: sanitizeText(rx.innerThought, 320),
        action: sanitizeText(rx.action, 180),
        mood: sanitizeText(rx.mood, 80),
        happinessDelta: clampNum(rx.happinessDelta, -45, 45),
        trustDelta: clampNum(rx.trustDelta, -45, 45),
        fearDelta: clampNum(rx.fearDelta, -45, 45),
        suspicionDelta: clampNum(rx.suspicionDelta, -45, 45),
        believesPlayerIsGod: Boolean(rx.believesPlayerIsGod),
        memoryToAdd: sanitizeText(rx.memoryToAdd, 240),
        destinationId: safeLocation(rx.destinationId, 'plaza'),
      }));

      res.json({
        summary: sanitizeText(data.summary, 300) || cleanEvent,
        reactions,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/world/generate-resident', async (req: Request, res: Response) => {
    try {
      const hint = sanitizeText(req.body?.hint, 240);
      const existingNames = Array.isArray(req.body?.existingNames)
        ? req.body.existingNames.map((n: unknown) => sanitizeText(n, 40)).join('، ')
        : '';

      const systemInstruction = `یک شخصیت کاملاً واقعی، منحصربه‌فرد و باورپذیر برای زندگی در شهرک ایرانی «بام‌شهر» بساز. این شخصیت هیچ اطلاعی ندارد که در شبیه‌ساز یا هوش مصنوعی است. نام تکراری استفاده نکن.`;
      const userPrompt = `${hint ? `ایده کاربر برای این شخصیت: ${hint}` : 'یک ساکن جدید و جذاب برای شهر بساز.'}
${existingNames ? `نام‌های فعلی (تکرار نکن): ${existingNames}` : ''}
مکان شروع باید یکی از این شناسه‌ها باشد: ${LOCATION_LIST_FA}.
رنگ‌ها را به صورت hex مثل #3b6f9c بده.`;

      const schema = {
        type: 'object',
        properties: {
          name: { type: 'string' },
          age: { type: 'integer' },
          job: { type: 'string' },
          personality: { type: 'string' },
          bio: { type: 'string' },
          coreGoal: { type: 'string' },
          mood: { type: 'string' },
          innerThought: { type: 'string' },
          actionLabel: { type: 'string' },
          locationId: { type: 'string' },
          shirtColor: { type: 'string' },
          pantsColor: { type: 'string' },
          hairColor: { type: 'string' },
        },
        required: [
          'name',
          'age',
          'job',
          'personality',
          'bio',
          'coreGoal',
          'mood',
          'innerThought',
          'actionLabel',
          'locationId',
          'shirtColor',
          'pantsColor',
          'hairColor',
        ],
      };

      const data = await callGeminiJson<Record<string, unknown>>(systemInstruction, userPrompt, schema);
      const hexOr = (val: unknown, fb: string) =>
        typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim()) ? val.trim() : fb;

      res.json({
        name: sanitizeText(data.name, 50) || 'مانی حسینی',
        age: clampNum(data.age, 18, 78, 30),
        job: sanitizeText(data.job, 70) || 'تازه‌وارد',
        personality: sanitizeText(data.personality, 240) || 'کنجکاو و آرام',
        bio: sanitizeText(data.bio, 300) || 'به تازگی به بام‌شهر نقل مکان کرده است.',
        coreGoal: sanitizeText(data.coreGoal, 180) || 'شروع یک زندگی آرام در شهر',
        mood: sanitizeText(data.mood, 70) || 'کنجکاو',
        innerThought: sanitizeText(data.innerThought, 240) || 'شهر دنج و قشنگی به نظر می‌رسد.',
        actionLabel: sanitizeText(data.actionLabel, 140) || 'در حال آشنا شدن با محیط شهر',
        locationId: safeLocation(data.locationId, 'plaza'),
        shirtColor: hexOr(data.shirtColor, '#4c6d94'),
        pantsColor: hexOr(data.pantsColor, '#2e3440'),
        hairColor: hexOr(data.hairColor, '#2c221b'),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });


  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(import.meta.dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const server = http.createServer(app);

  // Single upgrade router for both /api/live and /api/coop so WebSocket paths never collide
  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false });
  const coopWss = new WebSocketServer({ noServer: true, perMessageDeflate: false });
  server.on('upgrade', (req, socket, head) => {
    let pathname = '';
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      return;
    }
    if (pathname === '/api/live') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } else if (pathname === '/api/coop') {
      coopWss.handleUpgrade(req, socket, head, (ws) => {
        coopWss.emit('connection', ws, req);
      });
    }
  });

  // Real-time In-Character Voice Conversations (gemini-4-live via Live API WebSocket)
  wss.on('connection', (clientWs) => {
    if (!process.env.GEMINI_API_KEY) {
      clientWs.send(JSON.stringify({ error: 'کلید API در Settings > Secrets تعریف نشده است.' }));
      clientWs.close();
      return;
    }

    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let initializing = false;
    let closed = false;

    const sendSafe = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === 1) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const buildCharacterSystemInstruction = (init: Record<string, unknown>): string => {
      const name = sanitizeText(init.speakerName, 60) || 'ساکن بام‌شهر';
      const age = clampNum(init.age, 12, 95, 28);
      const job = sanitizeText(init.job, 80) || 'شهروند';
      const personality = sanitizeText(init.personality, 300);
      const bio = sanitizeText(init.bio, 350);
      const coreGoal = sanitizeText(init.coreGoal, 200);
      const activeGoalObj = (init.activeGoal ?? null) as Record<string, unknown> | null;
      const activeGoalTitle = sanitizeText(activeGoalObj?.title, 120);
      const activeGoalReason = sanitizeText(activeGoalObj?.reason, 180);
      const activeGoalProgress = clampNum(activeGoalObj?.progress, 0, 100, 0);
      const activeGoalDest = sanitizeText(activeGoalObj?.destinationId, 40);
      const mood = sanitizeText(init.mood, 80);
      const actionLabel = sanitizeText(init.actionLabel, 150);
      const locationName = sanitizeText(init.locationName, 80) || 'میدان اصلی';
      const beliefAboutReality = sanitizeText(init.beliefAboutReality, 240);
      const believesPlayerIsGod = Boolean(init.believesPlayerIsGod);
      const relationSummary = sanitizeText(init.relationSummary, 160);
      const friendship = clampNum(init.friendship, 0, 100, 40);
      const trust = clampNum(init.trust, 0, 100, 40);
      const suspicion = clampNum(init.suspicion, 0, 100, 0);
      const fear = clampNum(init.fear, 0, 100, 0);
      const playerName = sanitizeText(init.playerName, 60) || 'همشهری';

      const memories = Array.isArray(init.memories)
        ? init.memories
            .slice(-4)
            .map((m) => sanitizeText(m, 140))
            .filter(Boolean)
        : [];
      const recentChat = Array.isArray(init.recentChat)
        ? init.recentChat
            .slice(-4)
            .map((c) => {
              const obj = c as Record<string, unknown>;
              const s = sanitizeText(obj?.speaker, 40);
              const t = sanitizeText(obj?.text, 140);
              return s && t ? `${s}: ${t}` : '';
            })
            .filter(Boolean)
        : [];

      const wc = (init.worldContext ?? {}) as Record<string, unknown>;
      const townName = sanitizeText(wc.townName, 60) || 'بام‌شهر';
      const day = clampNum(wc.day, 1, 99999, 1);
      const timeLabel = sanitizeText(wc.timeLabel, 16) || '09:30';
      const season = sanitizeText(wc.season, 30) || 'بهار';
      const weather = sanitizeText(wc.weather, 30) || 'آفتابی';
      const gravityKey = String(wc.gravity ?? 'normal');
      const gravityDesc = GRAVITY_FA[gravityKey] || GRAVITY_FA.normal;
      const recentEvents = Array.isArray(wc.recentEvents)
        ? wc.recentEvents
            .slice(-3)
            .map((e) => sanitizeText(e, 180))
            .filter(Boolean)
        : [];

      const awarenessRule = believesPlayerIsGod
        ? `تو با تمام وجود باور داری که «${playerName}» همان خالق و خدای واقعی این دنیاست که به شکل انسان در برابر تو ایستاده است. با شگفتی، احترام و احساسات واقعی متناسب با شخصیتت با او صحبت کن.`
        : `تو کاملاً مطمئن هستی که در دنیای واقعی زندگی می‌کنی و «${playerName}» یک انسان عادی و همشهری/آشنای معمولی است. هرگز حدس نزن و اشاره نکن که او خداست، یا اینکه این دنیا شبیه‌ساز/بازی یا هوش مصنوعی است.`;

      return `تو دقیقاً «${name}» هستی — یک انسان واقعی ${age} ساله، با شغل «${job}» در شهر واقعی «${townName}».
هرگز از نقش خارج نشو و هرگز درباره هوش مصنوعی، شبیه‌ساز، بازی یا مدل زبانی صحبت نکن.

مشخصات تو:
- شخصیت: ${personality || 'صمیمی و واقعی'}
- درباره زندگی‌ات: ${bio || 'در این شهر زندگی و کار می‌کنی.'}
- هدف کلی زندگی: ${coreGoal || 'داشتن یک زندگی آرام و خوب'}
${activeGoalTitle ? `- **هدف مشخص و فعال تو همین الان**: «${activeGoalTitle}» (${activeGoalProgress}%)${activeGoalReason ? ` — دلیل: ${activeGoalReason}` : ''}${activeGoalDest ? ` — مقصد: ${activeGoalDest}` : ''}` : ''}
- مکان و حال فعلی: در ${locationName} هستی؛ حال روحی: ${mood || 'معمولی'}؛ کار فعلی: ${actionLabel || 'قدم زدن'}.
- باور درباره واقعیت: ${beliefAboutReality || 'همه‌چیز واقعی و طبیعی است.'}

وضعیت دنیا هم‌اکنون:
- روز ${day}، ساعت ${timeLabel}، فصل ${season}، هوای ${weather}، فیزیک: ${gravityDesc}.
${recentEvents.length > 0 ? `- رویدادهای تازه شهر: ${recentEvents.join(' | ')}` : ''}

رابطه تو با مخاطب («${playerName}»):
- دوستی: ${friendship}/100، اعتماد: ${trust}/100، شک: ${suspicion}/100، ترس: ${fear}/100.
- برداشت فعلی: ${relationSummary || 'یک همشهری تازه و عادی'}
- قانون آگاهی: ${awarenessRule}

${memories.length > 0 ? `خاطره‌های اخیر تو:\n- ${memories.join('\n- ')}\n` : ''}${recentChat.length > 0 ? `ادامه آخرین گفتگوهایتان (طبیعی ادامه بده):\n${recentChat.join('\n')}\n` : ''}
قواعد مکالمه صوتی و عمل واقعی:
- فقط به فارسی محاوره‌ای، واقعی، هدفمند و انسانی حرف بزن؛ تعارف و حرف گل و بلبل نزن!
- هر نوبت کوتاه و زنده باشد (۱ تا ۳ جمله کوتاه).
- در صحبت‌هایت از پرانتز، ایموجی یا توصیف‌های نوشتاری مثل (لبخند می‌زند) استفاده نکن.
- **مهم:** هر وقت تصمیم می‌گیری کاری عملی انجام دهی، حتماً ابزار واقعی‌اش را صدا بزن:
  * گرفتن عکس از بازیکن → take_photo
  * راهنمایی بازیکن («دنبالم بیا») → lead_player
  * همراهی با بازیکن → follow_player
  * دادن شیء واقعی (نان، قهوه، کتاب، دارو، دفترچه) → give_item
  * ایستادن سر جا برای گفتگو → wait_here
  * رفتن به یک مکان برای انجام کار مشخص → walk_to`;
    };

    const connectLive = async (initPayload: Record<string, unknown>) => {
      if (initializing || liveSession || closed) return;
      initializing = true;
      const requestedVoice = typeof initPayload.voice === 'string' ? initPayload.voice : 'Zephyr';
      const voiceName = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Zephyr';
      const systemInstruction = buildCharacterSystemInstruction(initPayload);

      try {
        const session = await liveAi.live.connect({
          model: 'gemini-4-live',
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName } },
            },
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
            realtimeInputConfig: {
              automaticActivityDetection: {
                startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_HIGH,
                endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_HIGH,
                prefixPaddingMs: 120,
                silenceDurationMs: 260,
              },
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            tools: [{ functionDeclarations: LIVE_WORLD_TOOLS }],
            systemInstruction,
          },
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              const content = message.serverContent;
              if (content?.inputTranscription?.text) {
                sendSafe({ inputTranscript: content.inputTranscription.text });
              }
              if (content?.outputTranscription?.text) {
                sendSafe({ outputTranscript: content.outputTranscription.text });
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  sendSafe({ audio: part.inlineData.data });
                }
              }
              for (const call of message.toolCall?.functionCalls ?? []) {
                if (call.id && call.name) {
                  sendSafe({
                    toolCall: {
                      id: call.id,
                      name: call.name,
                      args: call.args ?? {},
                    },
                  });
                }
              }
              if (content?.turnComplete) {
                sendSafe({ turnComplete: true });
              }
              if (content?.interrupted) {
                sendSafe({ interrupted: true });
              }
            },
            onerror: (err: unknown) => {
              const msg = err instanceof Error ? err.message : 'خطا در ارتباط صوتی زنده';
              sendSafe({ error: msg });
            },
            onclose: () => {
              if (!closed) {
                sendSafe({ closed: true });
              }
            },
          },
        });
        if (closed) {
          session.close();
          return;
        }
        liveSession = session;
        sendSafe({ ready: true });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'امکان برقراری تماس صوتی زنده وجود ندارد.';
        sendSafe({ error: msg });
        clientWs.close();
      }
    };

    clientWs.on('message', (raw) => {
      if (closed) return;
      try {
        const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
        if (msg.type === 'init') {
          void connectLive(msg);
          return;
        }
        if (!liveSession) return;
        if (msg.type === 'toolResponse' && typeof msg.id === 'string' && typeof msg.name === 'string') {
          liveSession.sendToolResponse({
            functionResponses: [
              {
                id: msg.id,
                name: msg.name,
                response: { result: sanitizeText(msg.result, 240) || 'انجام شد.' },
              },
            ],
          });
          return;
        }
        if (typeof msg.audio === 'string' && msg.audio.length > 0) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (typeof msg.text === 'string' && msg.text.trim()) {
          liveSession.sendRealtimeInput({ text: sanitizeText(msg.text, 500) });
        }
      } catch {
        // Ignore malformed client frame
      }
    });

    const cleanup = () => {
      if (closed) return;
      closed = true;
      try {
        liveSession?.close();
      } catch {
        // Already closed
      }
    };
    clientWs.on('close', cleanup);
    clientWs.on('error', cleanup);
  });

  // Shared Multiplayer Rooms via Invite Link (/api/coop)
  interface CoopPeerConn {
    id: string;
    name: string;
    shirt: string;
    x: number;
    z: number;
    heading: number;
    interiorId: string | null;
    ws: import('ws').WebSocket;
  }
  interface CoopChatItem {
    id: string;
    senderId: string;
    senderName: string;
    text: string;
    ts: number;
  }
  interface CoopRoom {
    peers: Map<string, CoopPeerConn>;
    sharedPatch: Record<string, unknown>;
    chat: CoopChatItem[];
  }
  const coopRooms = new Map<string, CoopRoom>();
  const ALLOWED_PATCH_KEYS = new Set(['settings', 'recentEvents', 'rumors', 'shops', 'playerStall']);

  const sanitizeRoomId = (raw: unknown): string => {
    if (typeof raw !== 'string') return '';
    return raw.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 16);
  };

  const broadcastToRoom = (room: CoopRoom, payload: Record<string, unknown>, excludeId?: string) => {
    const encoded = JSON.stringify(payload);
    for (const [id, peer] of room.peers.entries()) {
      if (id === excludeId) continue;
      if (peer.ws.readyState === 1) {
        peer.ws.send(encoded);
      }
    }
  };

  const peerToPublic = (p: CoopPeerConn) => ({
    id: p.id,
    name: p.name,
    shirt: p.shirt,
    x: p.x,
    z: p.z,
    heading: p.heading,
    interiorId: p.interiorId,
  });

  coopWss.on('connection', (clientWs) => {
    let activeRoomId = '';
    let activePeerId = '';

    clientWs.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
        const type = typeof msg.type === 'string' ? msg.type : '';

        if (type === 'join') {
          const roomId = sanitizeRoomId(msg.roomId);
          if (roomId.length < 3) {
            clientWs.send(JSON.stringify({ type: 'error', error: 'کد اتاق نامعتبر است.' }));
            return;
          }
          if (!coopRooms.has(roomId)) {
            if (coopRooms.size >= 60) {
              const oldestKey = coopRooms.keys().next().value;
              if (oldestKey) coopRooms.delete(oldestKey);
            }
            coopRooms.set(roomId, { peers: new Map(), sharedPatch: {}, chat: [] });
          }
          const room = coopRooms.get(roomId)!;
          if (room.peers.size >= 12) {
            clientWs.send(JSON.stringify({ type: 'error', error: 'ظرفیت اتاق پر شده است.' }));
            return;
          }

          // Leave previous room if switching
          if (activeRoomId && activePeerId) {
            const oldRoom = coopRooms.get(activeRoomId);
            if (oldRoom) {
              oldRoom.peers.delete(activePeerId);
              broadcastToRoom(oldRoom, { type: 'user:left', id: activePeerId });
              if (oldRoom.peers.size === 0) coopRooms.delete(activeRoomId);
            }
          }

          const peerId = sanitizeText(msg.peerId, 48).replace(/[^a-zA-Z0-9_-]/g, '') || `p-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const rawShirt = typeof msg.shirt === 'string' && /^#[0-9a-fA-F]{6}$/.test(msg.shirt) ? msg.shirt : '#3c8bd4';
          const peer: CoopPeerConn = {
            id: peerId,
            name: sanitizeText(msg.name, 40) || 'دوست بام‌شهر',
            shirt: rawShirt,
            x: typeof msg.x === 'number' && Number.isFinite(msg.x) ? Math.max(-60, Math.min(60, msg.x)) : 0,
            z: typeof msg.z === 'number' && Number.isFinite(msg.z) ? Math.max(-60, Math.min(60, msg.z)) : 6,
            heading: typeof msg.heading === 'number' && Number.isFinite(msg.heading) ? msg.heading : 0,
            interiorId: typeof msg.interiorId === 'string' && VALID_LOCATIONS.has(msg.interiorId) ? msg.interiorId : null,
            ws: clientWs,
          };

          activeRoomId = roomId;
          activePeerId = peerId;
          const existingPeers = Array.from(room.peers.values()).map(peerToPublic);
          room.peers.set(peerId, peer);

          clientWs.send(
            JSON.stringify({
              type: 'coop:welcome',
              roomId,
              selfId: peerId,
              peers: existingPeers,
              sharedPatch: room.sharedPatch,
              chat: room.chat.slice(-24),
            })
          );
          broadcastToRoom(room, { type: 'user:joined', peer: peerToPublic(peer) }, peerId);
          return;
        }

        if (!activeRoomId || !activePeerId) return;
        const room = coopRooms.get(activeRoomId);
        if (!room) return;
        const self = room.peers.get(activePeerId);
        if (!self) return;

        if (type === 'move') {
          if (typeof msg.x === 'number' && Number.isFinite(msg.x)) self.x = Math.max(-60, Math.min(60, msg.x));
          if (typeof msg.z === 'number' && Number.isFinite(msg.z)) self.z = Math.max(-60, Math.min(60, msg.z));
          if (typeof msg.heading === 'number' && Number.isFinite(msg.heading)) self.heading = msg.heading;
          self.interiorId = typeof msg.interiorId === 'string' && VALID_LOCATIONS.has(msg.interiorId) ? msg.interiorId : null;
          broadcastToRoom(
            room,
            { type: 'user:moved', id: activePeerId, x: self.x, z: self.z, heading: self.heading, interiorId: self.interiorId },
            activePeerId
          );
          return;
        }

        if (type === 'chat') {
          const text = sanitizeText(msg.text, 220);
          if (!text) return;
          const item: CoopChatItem = {
            id: `c-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            senderId: activePeerId,
            senderName: self.name,
            text,
            ts: Date.now(),
          };
          room.chat = [...room.chat.slice(-29), item];
          broadcastToRoom(room, { type: 'coop:chat', message: item });
          return;
        }

        if (type === 'world:patch' && msg.patch && typeof msg.patch === 'object') {
          const rawPatch = msg.patch as Record<string, unknown>;
          const cleanPatch: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(rawPatch)) {
            if (!ALLOWED_PATCH_KEYS.has(k)) continue;
            cleanPatch[k] = v;
            room.sharedPatch[k] = v;
          }
          if (Object.keys(cleanPatch).length > 0) {
            broadcastToRoom(room, { type: 'world:patch', patch: cleanPatch, senderId: activePeerId }, activePeerId);
          }
        }
      } catch {
        // Ignore malformed frame
      }
    });

    const leaveRoom = () => {
      if (!activeRoomId || !activePeerId) return;
      const room = coopRooms.get(activeRoomId);
      if (!room) return;
      room.peers.delete(activePeerId);
      broadcastToRoom(room, { type: 'user:left', id: activePeerId });
      if (room.peers.size === 0) coopRooms.delete(activeRoomId);
      activeRoomId = '';
      activePeerId = '';
    };
    clientWs.on('close', leaveRoom);
    clientWs.on('error', leaveRoom);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`BamShahr server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
