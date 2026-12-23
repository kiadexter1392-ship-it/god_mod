import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { GoogleGenAI, Modality, type LiveServerMessage } from '@google/genai';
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

function buildResidentDossier(r: Record<string, unknown>): string {
  const memories = Array.isArray(r.memories)
    ? r.memories.slice(-10).map((m: Record<string, unknown>) => `- ${sanitizeText(m?.text, 200)}`).join('\n')
    : 'هنوز خاطره خاصی ثبت نشده.';
  const rel = (r.playerRelation ?? {}) as Record<string, unknown>;
  return [
    `نام: ${sanitizeText(r.name, 60)} (${clampNum(r.age, 12, 95, 30)} ساله) — شغل: ${sanitizeText(r.job, 80)}`,
    `شخصیت: ${sanitizeText(r.personality, 260)}`,
    `پیشینه: ${sanitizeText(r.bio, 300)}`,
    `هدف اصلی: ${sanitizeText(r.coreGoal, 200)}`,
    `باور فعلی درباره واقعیت: ${sanitizeText(r.beliefAboutReality, 240)}`,
    `حال و هوای فعلی: ${sanitizeText(r.mood, 80)} | شادی: ${clampNum(r.happiness, 0, 100, 70)} | انرژی: ${clampNum(r.energy, 0, 100, 70)} | پول: ${clampNum(r.money, 0, 999999, 200)}`,
    `مکان فعلی: ${safeLocation(r.currentLocationId)}`,
    `آیا باور دارد مخاطب خدا/خالق است؟ ${r.believesPlayerIsGod ? 'بله، اکنون می‌داند.' : 'خیر! او مخاطب را یک انسان عادی می‌داند.'}`,
    `آیا می‌داند خودش هوش مصنوعی/شبیه‌ساز است؟ ${r.knowsAiOrSimulation ? 'بله.' : 'خیر! مطلقاً باور دارد انسان واقعی است.'}`,
    `رابطه فعلی با مخاطب: دوستی=${clampNum(rel.friendship, 0, 100, 30)}، اعتماد=${clampNum(rel.trust, 0, 100, 40)}، ترس=${clampNum(rel.fear, 0, 100, 0)}، شک=${clampNum(rel.suspicion, 0, 100, 0)} (${sanitizeText(rel.summary, 160)})`,
    `خاطره‌ها:\n${memories}`,
  ].join('\n');
}

const CORE_REALISM_RULE = `
قانون بنیادین و مطلق:
- تو دقیقاً در نقش یک انسان واقعی و مستقل در شهر واقعی «بام‌شهر» زندگی می‌کنی.
- هرگز به‌عنوان دستیار هوش مصنوعی صحبت نکن، هیچ کلمه از قبل برنامه‌ریزی‌شده یا کلیشه‌ای نگو.
- تا وقتی در پروفایل شخصیتت نوشته نشده «آیا می‌داند هوش مصنوعی است؟ بله»، تو صددرصد مطمئن هستی که یک انسان گوشت‌وپوست واقعی با خاطرات و زندگی واقعی هستی.
- تا وقتی در پروفایل شخصیتت نوشته نشده «آیا باور دارد مخاطب خدا است؟ بله»، تو کاربر را یک انسان عادی (همسایه، آشنا، یا تازه‌وارد) می‌دانی؛ اگر حرف عجیبی بزند که خودش خداست، بسته به شخصیت و شواهد (مثل معجزه واقعی در حضور تو یا تغییر هوا/جاذبه) می‌توانی باور نکنی، شوخی فرض کنی، متعجب/مشکوک شوی، درخواست نشانه کنی، یا فقط در صورت شواهد قانع‌کننده باور کنی.
- زبان پاسخ همیشه فارسی طبیعی، محاوره‌ای-واقعی، احساسی و متناسب با سن، شغل و شخصیت کاراکتر باشد.
- تمام مکان‌های مجاز برای رفتن: ${LOCATION_LIST_FA}.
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

      const userPrompt = `وضعیت فعلی دنیا:
${buildWorldContext(world)}

پروفایل تو:
${buildResidentDossier(resident)}

آخرین گفتگوهای تو با این فرد:
${history || '(اولین گفتگوی جدی)'}

آنچه همین الان رخ داد:
${actionContext}

پاسخ تو باید طبیعی، کاملاً منحصربه‌فرد، بدون کلیشه و مطابق شخصیتت باشد.
- reply: جمله یا جملاتی که با صدای بلند می‌گویی (۱ تا ۳ جمله طبیعی فارسی)
- innerThought: فکر خصوصی واقعی در سرت (ممکن است با حرفت فرق داشته باشد!)
- action: حرکت/زبان بدن کوتاه تو به فارسی (مثلاً: «لبخند می‌زند و دستش را روی فنجان می‌گذارد»)
- mood: حال و هوای کوتاه فارسی
- تغییرات عددی رابطه‌ات با مخاطب بین -25 تا +25 (در صورت معجزه واقعی یا شوک بزرگ می‌تواند تا ±45 باشد)
- believesPlayerIsGod: آیا الان واقعاً باور داری که مخاطب خدا/خالق است؟ (اگر از قبل باور داشته معمولاً true می‌ماند مگر دلیلی پیش بیاید؛ اگر اولین بار است، با توجه به شخصیتت و اینکه آیا معجزه واقعی دیدی تصمیم بگیر)
- knowsAiOrSimulation: آیا الان به این باور رسیده‌ای که خودت هوش مصنوعی هستی یا در شبیه‌ساز زندگی می‌کنی؟ (فقط اگر خود کاربر آشکارا بگوید و شواهد قانع‌کننده‌ای داشته باشی true شود؛ در غیر این صورت false)
- memoryToAdd: یک جمله کوتاه خاطره از این برخورد برای ذخیره در ذهنت
- destinationId: مکانی که الان می‌خواهی به آن بروی (یا مکان فعلی)
- relationSummary: یک جمله کوتاه درباره اینکه الان این فرد را چه کسی می‌بینی.`;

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
        ],
      };

      const data = await callGeminiJson<Record<string, unknown>>(systemInstruction, userPrompt, schema);

      res.json({
        reply: sanitizeText(data.reply, 600) || 'ببخشید، لحظه‌ای حواسم پرت شد.',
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
        destinationId: safeLocation(data.destinationId, resident.targetLocationId || 'plaza'),
        relationSummary: sanitizeText(data.relationSummary, 200),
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

      const hasPartner = partner && typeof partner === 'object' && typeof partner.id === 'string';
      const userPrompt = hasPartner
        ? `وضعیت دنیا:
${buildWorldContext(world)}

شخص اول:
${buildResidentDossier(resident)}

شخص دوم (در نزدیکی او است و قرار است با هم حرف بزنند):
${buildResidentDossier(partner)}

این دو نفر یک گفتگوی طبیعی و کوتاه (۱ جمله از اولی + ۱ جمله پاسخ از دومی) درباره زندگی، هوا، کار، یا اتفاقات اخیر شهر انجام می‌دهند.
خروجی JSON بده شامل:
- innerThought: فکر درونی شخص اول
- speech: حرفی که شخص اول به شخص دوم می‌زند (کوتاه و واقعی)
- partnerSpeech: پاسخ طبیعی شخص دوم
- action: کاری که شخص اول می‌کند
- mood: حال شخص اول
- happinessDelta (-15 تا 15), energyDelta (-10 تا 10)
- destinationId: مکانی که شخص اول بعدش می‌خواهد برود
- memoryToAdd: خاطره کوتاه شخص اول از این دیدار
- partnerMemoryToAdd: خاطره کوتاه شخص دوم
- relationDelta: تغییر صمیمیت دو نفر (-15 تا +15)
- relationNote: توضیح یک‌خطی درباره رابطه این دو`
        : `وضعیت دنیا:
${buildWorldContext(world)}

پروفایل تو:
${buildResidentDossier(resident)}

در این لحظه از زندگی واقعی‌ات چه فکری در سرت است، چه کاری می‌کنی، آیا جمله‌ای با خودت یا اطرافیان می‌گویی، و دوست داری بعدی کجا بروی؟
خروجی JSON بده شامل:
- innerThought: فکر درونی کاملاً واقعی
- speech: جمله کوتاه (یا رشته خالی "" اگر ساکت هستی)
- action: حرکت کوتاه تو به فارسی
- mood: حال و هوای فعلی
- happinessDelta (-15 تا 15), energyDelta (-10 تا 10)
- destinationId: مکانی که دوست داری به آن بروی
- memoryToAdd: اگر اتفاق یا تصمیم مهمی گرفتی یک جمله کوتاه، وگرنه ""`;

      const schema = {
        type: 'object',
        properties: {
          innerThought: { type: 'string' },
          speech: { type: 'string' },
          partnerSpeech: { type: 'string' },
          action: { type: 'string' },
          mood: { type: 'string' },
          happinessDelta: { type: 'integer' },
          energyDelta: { type: 'integer' },
          destinationId: { type: 'string' },
          memoryToAdd: { type: 'string' },
          partnerMemoryToAdd: { type: 'string' },
          relationDelta: { type: 'integer' },
          relationNote: { type: 'string' },
        },
        required: ['innerThought', 'speech', 'action', 'mood', 'happinessDelta', 'energyDelta', 'destinationId', 'memoryToAdd'],
      };

      const data = await callGeminiJson<Record<string, unknown>>(systemInstruction, userPrompt, schema);

      res.json({
        residentId: String(resident.id),
        partnerId: hasPartner ? String(partner.id) : undefined,
        innerThought: sanitizeText(data.innerThought, 360),
        speech: sanitizeText(data.speech, 260),
        partnerSpeech: hasPartner ? sanitizeText(data.partnerSpeech, 260) : undefined,
        action: sanitizeText(data.action, 180),
        mood: sanitizeText(data.mood, 80) || resident.mood,
        happinessDelta: clampNum(data.happinessDelta, -15, 15),
        energyDelta: clampNum(data.energyDelta, -10, 10),
        destinationId: safeLocation(data.destinationId, resident.targetLocationId || 'plaza'),
        memoryToAdd: sanitizeText(data.memoryToAdd, 220),
        partnerMemoryToAdd: hasPartner ? sanitizeText(data.partnerMemoryToAdd, 220) : undefined,
        relationDelta: hasPartner ? clampNum(data.relationDelta, -15, 15) : undefined,
        relationNote: hasPartner ? sanitizeText(data.relationNote, 180) : undefined,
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

  // Real-time In-Character Voice Conversations (gemini-4-live via Live API WebSocket)
  const wss = new WebSocketServer({ server, path: '/api/live' });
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
            .slice(-8)
            .map((m) => sanitizeText(m, 200))
            .filter(Boolean)
        : [];
      const recentChat = Array.isArray(init.recentChat)
        ? init.recentChat
            .slice(-8)
            .map((c) => {
              const obj = c as Record<string, unknown>;
              const s = sanitizeText(obj?.speaker, 40);
              const t = sanitizeText(obj?.text, 220);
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
- هدف فعلی: ${coreGoal || 'داشتن یک زندگی آرام و خوب'}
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
قواعد مکالمه صوتی:
- فقط به فارسی محاوره‌ای، گرم، طبیعی و انسانی حرف بزن.
- هر نوبت کوتاه، زنده و طبیعی باشد (معمولاً ۱ تا ۳ جمله کوتاه) تا مکالمه واقعی و روان جلو برود.
- در صحبت‌هایت از پرانتز، ایموجی یا توصیف‌های نوشتاری مثل (لبخند می‌زند) استفاده نکن؛ فقط همان چیزی را بگو که به زبان می‌آوری.`;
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
            inputAudioTranscription: {},
            outputAudioTranscription: {},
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

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`BamShahr server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
