import { useState } from 'react';
import { Coins, PackagePlus, Store, TrendingDown, TrendingUp, Undo2, X } from 'lucide-react';
import { DEFAULT_PLAYER_MONEY, SUPPLY_LABELS, getEffectivePrice } from '../world/economy';
import type {
  InventoryItem,
  LocationId,
  PlayerStallItem,
  SeasonType,
  TownShop,
  WeatherType,
} from '../world/types';

interface MarketModalProps {
  shops: TownShop[];
  playerStall: PlayerStallItem[];
  inventory: InventoryItem[];
  playerMoney: number;
  weather: WeatherType;
  season: SeasonType;
  nearbyLocationId?: LocationId | null;
  initialTab?: 'shops' | 'stall';
  onBuy: (shopId: string, productId: string) => void;
  onListItem: (item: InventoryItem, price: number) => void;
  onRemoveStallItem: (stallItemId: string) => void;
  onClose: () => void;
}

export function MarketModal({
  shops,
  playerStall,
  inventory,
  playerMoney,
  weather,
  season,
  nearbyLocationId,
  initialTab = 'shops',
  onBuy,
  onListItem,
  onRemoveStallItem,
  onClose,
}: MarketModalProps) {
  const [tab, setTab] = useState<'shops' | 'stall'>(initialTab);
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});

  const wallet = playerMoney ?? DEFAULT_PLAYER_MONEY;
  const sortedShops = [...shops].sort((a, b) => {
    if (a.locationId === nearbyLocationId) return -1;
    if (b.locationId === nearbyLocationId) return 1;
    return 0;
  });

  const getDraftPrice = (item: InventoryItem): number => {
    const raw = priceDrafts[item.id];
    const parsed = raw ? Number(raw) : item.kind === 'clue' ? 110 : item.kind === 'item' ? 85 : 50;
    return Number.isFinite(parsed) && parsed >= 10 ? Math.min(2000, Math.round(parsed)) : 50;
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0b1017]/80 flex items-center justify-center p-3 sm:p-5" dir="rtl">
      <div className="w-full max-w-2xl max-h-[88dvh] flex flex-col rounded-2xl bg-[#131a23] border border-[#344256] text-[#f4f0e8] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#263140] bg-[#161f2b]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-[#2c2414] border border-[#e0a84b]/50 flex items-center justify-center shrink-0">
              <Store className="h-4.5 w-4.5 text-[#f2c15a]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold truncate">بازار و غرفه بام‌شهر</h2>
              <p className="text-[11px] text-[#9fb0c4]">قیمت‌ها با آب‌وهوا و رویدادهای شهر تغییر می‌کنند</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1.5 rounded-xl bg-[#231d12] border border-[#e0a84b]/50 px-2.5 py-1.5 text-xs font-bold text-[#f7d88b]">
              <Coins className="h-3.5 w-3.5" />
              <span dir="ltr" className="font-mono-num">{wallet}</span>
              <span className="text-[10px]">سکه</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="بستن بازار"
              className="cursor-pointer h-8 w-8 rounded-lg bg-[#202a38] hover:bg-[#2c3a4d] flex items-center justify-center text-[#cfd8e3]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex gap-1.5 px-4 py-2.5 border-b border-[#222c3b] bg-[#121922]">
          <button
            type="button"
            onClick={() => setTab('shops')}
            className={`cursor-pointer flex-1 min-h-[38px] rounded-xl text-xs font-bold transition-colors border ${
              tab === 'shops'
                ? 'bg-[#e0a84b] text-[#141b24] border-[#e0a84b]'
                : 'bg-[#1a2431] text-[#b4c2d1] border-[#2d3a4d] hover:text-white'
            }`}
          >
            فروشگاه‌های شهر ({shops.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('stall')}
            className={`cursor-pointer flex-1 min-h-[38px] rounded-xl text-xs font-bold transition-colors border ${
              tab === 'stall'
                ? 'bg-[#2f8465] text-white border-[#3da37d]'
                : 'bg-[#1a2431] text-[#b4c2d1] border-[#2d3a4d] hover:text-white'
            }`}
          >
            غرفه تو ({playerStall.length})
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3">
          {tab === 'shops' ? (
            sortedShops.map((shop) => {
              const isNear = shop.locationId === nearbyLocationId;
              const supplyTone =
                shop.supply === 'scarce'
                  ? 'bg-[#3b1c1c] text-[#ffb5b5] border-[#8c3b3b]'
                  : shop.supply === 'surplus'
                    ? 'bg-[#153126] text-[#9df3cf] border-[#2f8465]'
                    : 'bg-[#1d2735] text-[#c7d4e2] border-[#344357]';
              return (
                <section
                  key={shop.id}
                  className={`rounded-2xl border p-3 ${
                    isNear
                      ? 'bg-[#192623] border-[#44c995]/60'
                      : 'bg-[#17202c] border-[#283546]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-bold text-[#f4f0e8]">{shop.name}</h3>
                        {isNear && (
                          <span className="text-[10px] font-bold text-[#7df0be]">(روبه‌روی تو)</span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#98a9bc]">فروشنده: {shop.ownerName}</p>
                    </div>
                    <div className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-bold ${supplyTone}`}>
                      {shop.supply === 'scarce' && <TrendingUp className="h-3 w-3" />}
                      {shop.supply === 'surplus' && <TrendingDown className="h-3 w-3" />}
                      <span>{SUPPLY_LABELS[shop.supply]}</span>
                    </div>
                  </div>
                  {shop.reason && (
                    <p className="text-[11px] text-[#e7cf9e] bg-[#241f14] border border-[#5e4b26]/60 rounded-lg px-2.5 py-1.5 mb-2.5">
                      {shop.reason}
                    </p>
                  )}
                  <div className="space-y-2">
                    {shop.products.map((prod) => {
                      const price = getEffectivePrice(prod, shop, weather, season);
                      const changed = price !== prod.basePrice;
                      const outOfStock = prod.stock <= 0;
                      const cantAfford = wallet < price;
                      return (
                        <div
                          key={prod.id}
                          className="flex items-center justify-between gap-3 rounded-xl bg-[#121923] border border-[#243041] p-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-[#f4f0e8] truncate">{prod.name}</span>
                              <span className="text-[10px] text-[#8ea1b7] shrink-0">
                                موجودی: <span dir="ltr" className="font-mono-num">{prod.stock}</span>
                              </span>
                            </div>
                            <p className="text-[11px] text-[#93a4b8] mt-0.5 leading-snug">{prod.description}</p>
                          </div>
                          <button
                            type="button"
                            disabled={outOfStock || cantAfford}
                            onClick={() => onBuy(shop.id, prod.id)}
                            className="cursor-pointer shrink-0 min-h-[38px] px-3 rounded-xl bg-[#e0a84b] hover:bg-[#eab660] disabled:bg-[#2a3342] disabled:text-[#7e8b9c] text-[#141b24] text-xs font-bold flex flex-col items-center justify-center leading-tight"
                          >
                            {outOfStock ? (
                              <span>تمام شد</span>
                            ) : (
                              <>
                                <span>خرید</span>
                                <span dir="ltr" className="text-[10px] font-mono-num">
                                  {changed && (
                                    <span className="line-through opacity-60 mr-1">{prod.basePrice}</span>
                                  )}
                                  {price}
                                </span>
                              </>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })
          ) : (
            <div className="space-y-4">
              {/* Active items on player's stall */}
              <section className="rounded-2xl bg-[#17202c] border border-[#283546] p-3">
                <h3 className="text-xs font-bold text-[#cfd8e3] mb-2">
                  کالاهای فعلی غرفه تو (ساکنان به مرور می‌خرند)
                </h3>
                {playerStall.length === 0 ? (
                  <p className="text-xs text-[#8ea1b7] py-3 text-center">
                    هنوز چیزی در غرفه نگذاشته‌ای. از فهرست پایین کالایی برای فروش بگذار.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {playerStall.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-[#121923] border border-[#243041] p-2.5"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#f4f0e8] truncate">{item.name}</div>
                          <div className="text-[11px] text-[#9df3cf]">
                            قیمت فروش: <span dir="ltr" className="font-mono-num font-bold">{item.price}</span> سکه
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoveStallItem(item.id)}
                          className="cursor-pointer shrink-0 min-h-[34px] px-2.5 rounded-lg bg-[#253142] hover:bg-[#324258] text-[#dce5ef] text-[11px] font-bold flex items-center gap-1"
                        >
                          <Undo2 className="h-3 w-3" />
                          <span>بازپس‌گیری</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Player bag items ready to list */}
              <section className="rounded-2xl bg-[#17202c] border border-[#283546] p-3">
                <h3 className="text-xs font-bold text-[#cfd8e3] mb-2">
                  گذاشتن کالا از کوله‌پشتی روی غرفه
                </h3>
                {inventory.length === 0 ? (
                  <p className="text-xs text-[#8ea1b7] py-3 text-center">
                    کوله‌پشتی خالی است. ابتدا از فروشگاه‌های شهر چیزی بخر یا از ساکنان هدیه بگیر.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {inventory.map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#121923] border border-[#243041] p-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-[#f4f0e8] truncate">{item.name}</div>
                          <div className="text-[11px] text-[#93a4b8] truncate">{item.description}</div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <input
                            type="number"
                            min={10}
                            max={2000}
                            step={5}
                            value={priceDrafts[item.id] ?? String(getDraftPrice(item))}
                            onChange={(e) =>
                              setPriceDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                            }
                            aria-label={`قیمت فروش ${item.name}`}
                            className="w-16 rounded-lg bg-[#1a2431] border border-[#324358] px-2 py-1.5 text-xs text-center font-mono-num text-[#f4f0e8]"
                          />
                          <button
                            type="button"
                            onClick={() => onListItem(item, getDraftPrice(item))}
                            className="cursor-pointer min-h-[34px] px-2.5 rounded-lg bg-[#2f8465] hover:bg-[#3a9c78] text-white text-[11px] font-bold flex items-center gap-1"
                          >
                            <PackagePlus className="h-3.5 w-3.5" />
                            <span>فروش</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
