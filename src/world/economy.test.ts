import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_PLAYER_MONEY,
  applyEventToEconomy,
  buyFromShop,
  createInitialShops,
  getEffectivePrice,
  listItemOnStall,
  removeItemFromStall,
  restockShopsForNewDay,
  tryResidentBuyFromStall,
} from './economy.ts';
import type { WorldState } from './types.ts';

function makeTestWorld(money = DEFAULT_PLAYER_MONEY): WorldState {
  return {
    version: 1,
    townName: 'بام‌شهر',
    settings: {
      day: 1,
      timeMinutes: 600,
      timeSpeed: 1,
      weather: 'sunny',
      season: 'spring',
      temperatureC: 19,
      gravity: 'normal',
      lightsOn: 'auto',
      autoAiEnabled: true,
      freezeAllResidents: false,
      activeShake: 0,
      activeFlash: 0,
      activeMeteor: 0,
    },
    player: {
      name: 'آرش',
      job: 'تازه‌وارد',
      bio: '',
      shirt: '#2f8465',
      pants: '#28303b',
      hair: '#221c17',
      skin: '#e6bc98',
      x: 0,
      z: 5,
      heading: 0,
      targetX: null,
      targetZ: null,
      visibleInWorld: true,
      auraHidden: false,
      money,
      inventory: [],
    },
    residents: [
      {
        id: 'sara',
        name: 'سارا احمدی',
        age: 29,
        job: 'کافه‌دار',
        appearance: { skin: '#e7bd99', hair: '#2a1f18', shirt: '#7c4d35', pants: '#2f3542', accent: '#f2bd52' },
        personality: 'صمیمی',
        bio: '',
        coreGoal: '',
        beliefAboutReality: '',
        homeId: 'cafe',
        currentLocationId: 'cafe',
        targetLocationId: 'cafe',
        x: 0,
        z: 0,
        heading: 0,
        speed: 4,
        mood: 'شاد',
        energy: 80,
        hunger: 20,
        happiness: 75,
        money: 300,
        innerThought: '',
        lastSpeech: '',
        speechTimer: 0,
        actionLabel: '',
        believesPlayerIsGod: false,
        knowsAiOrSimulation: false,
        playerRelation: { trust: 50, friendship: 50, fear: 0, suspicion: 0, summary: '' },
        relations: {},
        memories: [],
        chatHistory: [],
        lastThoughtAt: 0,
      },
    ],
    logs: [],
    recentEvents: [],
    shops: createInitialShops(),
    playerStall: [],
  };
}

test('getEffectivePrice reacts to weather, scarcity, and surplus', () => {
  const shops = createInitialShops();
  const cafe = shops.find((s) => s.id === 'shop-cafe')!;
  const espresso = cafe.products[0];

  const sunnyPrice = getEffectivePrice(espresso, cafe, 'sunny', 'spring');
  const stormyPrice = getEffectivePrice(espresso, cafe, 'stormy', 'spring');
  assert.equal(sunnyPrice, espresso.basePrice);
  assert.ok(stormyPrice > sunnyPrice, 'Stormy weather should raise prices');

  const lowStockEspresso = { ...espresso, stock: 1 };
  const scarcePrice = getEffectivePrice(lowStockEspresso, cafe, 'sunny', 'spring');
  assert.ok(scarcePrice > sunnyPrice, 'Low stock should nudge price up');
});

test('applyEventToEconomy raises prices on crises and lowers on harvests', () => {
  const shops = createInitialShops();
  const crisisShops = applyEventToEconomy(shops, 'طوفان شدید و کمبود آرد در شهر', 'stormy');
  assert.equal(crisisShops[0].supply, 'scarce');
  assert.ok(crisisShops[0].priceMultiplier > shops[0].priceMultiplier);

  const harvestShops = applyEventToEconomy(crisisShops, 'جشن برداشت بهاری و فراوانی محصول', 'sunny');
  assert.equal(harvestShops[0].supply, 'surplus');
  assert.ok(harvestShops[0].priceMultiplier < crisisShops[0].priceMultiplier);
});

test('restockShopsForNewDay replenishes stock normally or slowly in harsh weather', () => {
  const depleted = createInitialShops().map((s) => ({
    ...s,
    products: s.products.map((p) => ({ ...p, stock: 1 })),
  }));
  const calm = restockShopsForNewDay(depleted, 'sunny');
  const harsh = restockShopsForNewDay(depleted, 'snowy');
  assert.ok(calm[0].products[0].stock > harsh[0].products[0].stock);
  assert.equal(harsh[0].supply, 'scarce');
});

test('buyFromShop deducts player money, credits owner, updates stock, and blocks insufficient funds', () => {
  const world = makeTestWorld(100);
  const res = buyFromShop(world, 'shop-cafe', 'espresso');
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.world.player.money, 100 - res.price);
  assert.equal(res.world.player.inventory?.length, 1);
  assert.equal(res.world.residents[0].money, 300 + res.price);
  const afterStock = res.world.shops!.find((s) => s.id === 'shop-cafe')!.products[0].stock;
  assert.equal(afterStock, world.shops!.find((s) => s.id === 'shop-cafe')!.products[0].stock - 1);

  const broke = buyFromShop({ ...res.world, player: { ...res.world.player, money: 5 } }, 'shop-cafe', 'espresso');
  assert.equal(broke.ok, false);
});

test('listItemOnStall, removeItemFromStall, and tryResidentBuyFromStall work end-to-end', () => {
  const bought = buyFromShop(makeTestWorld(500), 'shop-cafe', 'espresso');
  assert.equal(bought.ok, true);
  if (!bought.ok) return;

  const item = bought.world.player.inventory![0];
  const listed = listItemOnStall(bought.world, item, 90);
  assert.equal(listed.player.inventory?.length, 0);
  assert.equal(listed.playerStall?.length, 1);
  assert.equal(listed.playerStall![0].price, 90);

  const removed = removeItemFromStall(listed, listed.playerStall![0].id);
  assert.equal(removed.playerStall?.length, 0);
  assert.equal(removed.player.inventory?.length, 1);

  const relisted = listItemOnStall(removed, removed.player.inventory![0], 80);
  const sale = tryResidentBuyFromStall(relisted, () => 0.1);
  assert.equal(sale.buyerName, 'سارا احمدی');
  assert.equal(sale.price, 80);
  assert.equal(sale.world.playerStall?.length, 0);
  assert.equal(sale.world.player.money, (relisted.player.money ?? 0) + 80);
});
