import { addInventoryItem, appendLog, createMemoryItem, pushMemory, removeInventoryItem } from './simulation.ts';
import type {
  InventoryItem,
  PlayerStallItem,
  SeasonType,
  ShopProduct,
  SupplyStatus,
  TownShop,
  WeatherType,
  WorldState,
} from './types.ts';

export const DEFAULT_PLAYER_MONEY = 650;

export const SUPPLY_LABELS: Record<SupplyStatus, string> = {
  normal: 'عادی',
  scarce: 'کمیاب و گران',
  surplus: 'فراوان و ارزان',
};

export function createInitialShops(): TownShop[] {
  return [
    {
      id: 'shop-cafe',
      locationId: 'cafe',
      name: 'کافه آفتاب',
      ownerId: 'sara',
      ownerName: 'سارا احمدی',
      supply: 'normal',
      priceMultiplier: 1,
      products: [
        {
          id: 'espresso',
          name: 'اسپرسو داغ',
          description: 'قهوه تازه برشته‌شده سارا با عطر کارامل.',
          kind: 'drink',
          basePrice: 45,
          stock: 8,
          maxStock: 10,
        },
        {
          id: 'cinnamon-cake',
          name: 'کیک دارچین خانگی',
          description: 'برش گرم کیک با گردو و دارچین.',
          kind: 'food',
          basePrice: 60,
          stock: 5,
          maxStock: 8,
        },
        {
          id: 'coffee-beans',
          name: 'بسته دانه قهوه',
          description: 'مناسب هدیه به دوستان بام‌شهر.',
          kind: 'item',
          basePrice: 120,
          stock: 4,
          maxStock: 6,
        },
      ],
    },
    {
      id: 'shop-bakery',
      locationId: 'bakery',
      name: 'نانوایی سنتی',
      ownerId: 'amir',
      ownerName: 'امیر رضایی',
      supply: 'scarce',
      priceMultiplier: 1.25,
      reason: 'سفارش صبحگاهی نان دیر شده و آرد کمیاب‌تر است.',
      products: [
        {
          id: 'sangak',
          name: 'نان سنگک کنجدی',
          description: 'نان داغ مستقیم از تنور آجری امیر.',
          kind: 'food',
          basePrice: 25,
          stock: 6,
          maxStock: 14,
        },
        {
          id: 'rosemary-bread',
          name: 'نان سبوس‌دار محلی',
          description: 'مقوی و خوش‌عطر برای صبحانه یا هدیه.',
          kind: 'food',
          basePrice: 40,
          stock: 4,
          maxStock: 8,
        },
      ],
    },
    {
      id: 'shop-library',
      locationId: 'library',
      name: 'کتابفروشی کتابخانه',
      ownerId: 'parisa',
      ownerName: 'پریسا نوری',
      supply: 'normal',
      priceMultiplier: 1,
      products: [
        {
          id: 'poetry-book',
          name: 'دیوان شعر جیبی',
          description: 'مجموعه‌ای از اشعار کلاسیک با حاشیه‌نویسی.',
          kind: 'item',
          basePrice: 110,
          stock: 4,
          maxStock: 6,
        },
        {
          id: 'town-map',
          name: 'نقشه قدیمی بام‌شهر',
          description: 'پر از یادداشت‌های تاریخی و نشانه‌های مرموز.',
          kind: 'clue',
          basePrice: 95,
          stock: 2,
          maxStock: 3,
        },
      ],
    },
    {
      id: 'shop-clinic',
      locationId: 'clinic',
      name: 'داروخانه درمانگاه',
      ownerId: 'negar',
      ownerName: 'نگار کاظمی',
      supply: 'normal',
      priceMultiplier: 1,
      products: [
        {
          id: 'herbal-tea',
          name: 'دمنوش آرام‌بخش',
          description: 'ترکیب گل‌گاوزبان و نعنا برای رفع خستگی.',
          kind: 'drink',
          basePrice: 55,
          stock: 6,
          maxStock: 8,
        },
        {
          id: 'vitamin-pack',
          name: 'بسته تقویتی',
          description: 'مفید برای روزهای سرد یا طوفانی.',
          kind: 'item',
          basePrice: 85,
          stock: 4,
          maxStock: 6,
        },
      ],
    },
    {
      id: 'shop-market',
      locationId: 'market',
      name: 'غرفه باغبان',
      ownerId: 'farhad',
      ownerName: 'فرهاد کریمی',
      supply: 'surplus',
      priceMultiplier: 0.85,
      reason: 'برداشت بهاری پارک پرمحصول بوده است.',
      products: [
        {
          id: 'fresh-apples',
          name: 'سبد سیب تازه',
          description: 'سیب‌های سرخ و شیرین برداشت صبح.',
          kind: 'food',
          basePrice: 35,
          stock: 10,
          maxStock: 12,
        },
        {
          id: 'flower-bouquet',
          name: 'دسته گل نرگس',
          description: 'هدیه‌ای عالی برای بالا بردن دوستی اهالی.',
          kind: 'item',
          basePrice: 70,
          stock: 5,
          maxStock: 8,
        },
      ],
    },
  ];
}

export function getEffectivePrice(
  product: ShopProduct,
  shop: TownShop,
  weather: WeatherType,
  season: SeasonType
): number {
  let factor = shop.priceMultiplier;
  if (weather === 'stormy') factor *= 1.2;
  else if (weather === 'snowy' && (product.kind === 'food' || product.kind === 'drink')) factor *= 1.15;
  else if (season === 'autumn' && shop.id === 'shop-market') factor *= 0.9;
  // Scarce stock naturally nudges unit price upward
  if (product.stock <= 2 && product.maxStock >= 4) factor *= 1.2;
  return Math.max(10, Math.round((product.basePrice * factor) / 5) * 5);
}

export function applyEventToEconomy(
  shops: TownShop[] | undefined,
  eventText: string,
  weather: WeatherType
): TownShop[] {
  const list = Array.isArray(shops) && shops.length > 0 ? shops : createInitialShops();
  const isCrisis = /طوفان|برف|زلزله|سیل|کمبود|گرانی|آتش|قطع|خشکسالی|تنش/.test(eventText) || weather === 'stormy';
  const isHarvest = /برداشت|فراوانی|جشن|بهار|ارزان|کمک|بازار|باران ملایم/.test(eventText);

  return list.map((shop) => {
    if (isCrisis) {
      return {
        ...shop,
        supply: 'scarce',
        priceMultiplier: Math.min(1.8, Number((shop.priceMultiplier + 0.25).toFixed(2))),
        reason: `پس از «${eventText.slice(0, 42)}» عرضه کاهش یافت و قیمت‌ها بالا رفت.`,
        products: shop.products.map((p) => ({
          ...p,
          stock: Math.max(1, p.stock - 2),
        })),
      };
    }
    if (isHarvest) {
      return {
        ...shop,
        supply: 'surplus',
        priceMultiplier: Math.max(0.75, Number((shop.priceMultiplier - 0.15).toFixed(2))),
        reason: `رونق بعد از «${eventText.slice(0, 42)}» کالاها را فراوان کرد.`,
        products: shop.products.map((p) => ({
          ...p,
          stock: Math.min(p.maxStock, p.stock + 2),
        })),
      };
    }
    return shop;
  });
}

export function restockShopsForNewDay(shops: TownShop[] | undefined, weather: WeatherType): TownShop[] {
  const list = Array.isArray(shops) && shops.length > 0 ? shops : createInitialShops();
  const harsh = weather === 'stormy' || weather === 'snowy';
  return list.map((shop) => {
    const restockAmt = harsh ? 1 : 3;
    const nextProducts = shop.products.map((p) => ({
      ...p,
      stock: Math.min(p.maxStock, p.stock + restockAmt),
    }));
    const avgRatio =
      nextProducts.reduce((sum, p) => sum + p.stock / Math.max(1, p.maxStock), 0) /
      Math.max(1, nextProducts.length);
    const supply: SupplyStatus = harsh || avgRatio < 0.35 ? 'scarce' : avgRatio > 0.78 ? 'surplus' : 'normal';
    const priceMultiplier = supply === 'scarce' ? 1.35 : supply === 'surplus' ? 0.85 : 1;
    return {
      ...shop,
      supply,
      priceMultiplier,
      reason: harsh ? 'آب‌وهوای سخت ارسال کالا را کند کرده است.' : undefined,
      products: nextProducts,
    };
  });
}

export function buyFromShop(
  world: WorldState,
  shopId: string,
  productId: string
): { ok: true; world: WorldState; price: number; itemName: string } | { ok: false; error: string } {
  const shops = world.shops && world.shops.length > 0 ? world.shops : createInitialShops();
  const shop = shops.find((s) => s.id === shopId);
  if (!shop) return { ok: false, error: 'فروشگاه پیدا نشد.' };
  const product = shop.products.find((p) => p.id === productId);
  if (!product) return { ok: false, error: 'کالا پیدا نشد.' };
  if (product.stock <= 0) return { ok: false, error: `${product.name} الان تمام شده است.` };

  const playerMoney = world.player.money ?? DEFAULT_PLAYER_MONEY;
  const price = getEffectivePrice(product, shop, world.settings.weather, world.settings.season);
  if (playerMoney < price) {
    return { ok: false, error: `موجودی کافی نیست (نیاز به ${price} سکه، موجودی ${playerMoney}).` };
  }

  const day = world.settings.day;
  const time = world.settings.timeMinutes;

  const nextShops = shops.map((s) =>
    s.id !== shop.id
      ? s
      : {
          ...s,
          products: s.products.map((p) => (p.id === product.id ? { ...p, stock: Math.max(0, p.stock - 1) } : p)),
        }
  );

  const nextResidents = world.residents.map((r) => {
    if (r.id !== shop.ownerId) return r;
    const mem = createMemoryItem(
      `${world.player.name || 'یک مشتری'} یک «${product.name}» به قیمت ${price} سکه از من خرید.`,
      day,
      time,
      'player',
      5
    );
    return {
      ...r,
      money: r.money + price,
      happiness: Math.min(100, r.happiness + 3),
      memories: pushMemory(r.memories, mem),
    };
  });

  const nextWorld: WorldState = {
    ...world,
    shops: nextShops,
    residents: nextResidents,
    player: {
      ...world.player,
      money: playerMoney - price,
      inventory: addInventoryItem(world.player.inventory, {
        name: product.name,
        description: product.description,
        fromName: shop.ownerName,
        day,
        timeMinutes: time,
        kind: product.kind,
      }),
    },
    logs: appendLog(world.logs, {
      day,
      timeMinutes: time,
      type: 'trade',
      actorName: world.player.name || 'شما',
      secondaryName: shop.ownerName,
      text: `«${product.name}» به قیمت ${price} سکه از ${shop.name} خریداری شد.`,
    }),
  };

  return { ok: true, world: nextWorld, price, itemName: product.name };
}

export function listItemOnStall(world: WorldState, item: InventoryItem, price: number): WorldState {
  const safePrice = Math.max(10, Math.min(2000, Math.round(price)));
  const entry: PlayerStallItem = {
    id: `stall-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: item.name,
    description: item.description,
    kind: item.kind,
    price: safePrice,
    listedDay: world.settings.day,
  };
  return {
    ...world,
    player: {
      ...world.player,
      inventory: removeInventoryItem(world.player.inventory, item.id),
    },
    playerStall: [entry, ...(world.playerStall ?? [])].slice(0, 10),
    logs: appendLog(world.logs, {
      day: world.settings.day,
      timeMinutes: world.settings.timeMinutes,
      type: 'trade',
      actorName: world.player.name || 'شما',
      text: `«${item.name}» با قیمت ${safePrice} سکه در غرفه شما گذاشته شد.`,
    }),
  };
}

export function removeItemFromStall(world: WorldState, stallItemId: string): WorldState {
  const stall = world.playerStall ?? [];
  const found = stall.find((s) => s.id === stallItemId);
  if (!found) return world;
  return {
    ...world,
    playerStall: stall.filter((s) => s.id !== stallItemId),
    player: {
      ...world.player,
      inventory: addInventoryItem(world.player.inventory, {
        name: found.name,
        description: found.description,
        fromName: world.player.name || 'شما',
        day: world.settings.day,
        timeMinutes: world.settings.timeMinutes,
        kind: found.kind,
      }),
    },
  };
}

export function tryResidentBuyFromStall(
  world: WorldState,
  rng: () => number = Math.random
): { world: WorldState; buyerName?: string; itemName?: string; price?: number } {
  const stall = world.playerStall ?? [];
  if (stall.length === 0) return { world };
  const target = stall[Math.floor(rng() * stall.length)];
  const affordable = world.residents.filter((r) => r.money >= target.price && target.price <= 280);
  if (affordable.length === 0 || rng() > 0.42) return { world };

  const buyer = affordable[Math.floor(rng() * affordable.length)];
  const day = world.settings.day;
  const time = world.settings.timeMinutes;

  return {
    buyerName: buyer.name,
    itemName: target.name,
    price: target.price,
    world: {
      ...world,
      playerStall: stall.filter((s) => s.id !== target.id),
      player: {
        ...world.player,
        money: (world.player.money ?? DEFAULT_PLAYER_MONEY) + target.price,
      },
      residents: world.residents.map((r) =>
        r.id === buyer.id
          ? {
              ...r,
              money: Math.max(0, r.money - target.price),
              happiness: Math.min(100, r.happiness + 5),
              memories: pushMemory(
                r.memories,
                createMemoryItem(
                  `از غرفه ${world.player.name || 'همشهری'} یک «${target.name}» به قیمت ${target.price} سکه خریدم.`,
                  day,
                  time,
                  'player',
                  6
                )
              ),
            }
          : r
      ),
      logs: appendLog(world.logs, {
        day,
        timeMinutes: time,
        type: 'trade',
        actorName: buyer.name,
        secondaryName: world.player.name || 'شما',
        text: `${buyer.name} «${target.name}» را به قیمت ${target.price} سکه از غرفه شما خرید!`,
      }),
    },
  };
}

export const RANDOM_TOWN_ODDITIES = [
  'ساعت قدیمی میدان اصلی دیشب برای چند دقیقه برعکس چرخید.',
  'یک سبد نان گرم صبح زود بدون هیچ یادداشتی روی پله‌های کتابخانه گذاشته شده بود.',
  'کبوترهای پارک چنار امروز همه یک‌جا روی پل چوبی نشستند و به سمت شمال نگاه کردند.',
  'یک کلید برنجی قدیمی کنار فواره پیدا شده که روی آن فقط عدد ۷ حکاکی شده است.',
  'دیشب بوی شکوفه بهار وسط پاییز برای لحظه‌ای در کوچه شمالی پیچید.',
];
