import { useState } from 'react';
import { Backpack, Camera, Cloud, Download, Gift, Trash2, Utensils, X } from 'lucide-react';
import { formatWorldClock } from '../world/simulation';
import type { CapturedPhoto, InventoryItem, Resident } from '../world/types';

interface BagAndAlbumModalProps {
  inventory: InventoryItem[];
  photos: CapturedPhoto[];
  residents: Resident[];
  nearestResidentId?: string | null;
  cloudPhotoIds?: Set<string>;
  givingBusy?: boolean;
  initialTab?: 'bag' | 'photos';
  onConsumeItem: (item: InventoryItem) => void;
  onGiveItem: (item: InventoryItem, residentId: string) => Promise<void>;
  onDeletePhoto: (photoId: string) => void;
  onClose: () => void;
}

const ITEM_KIND_BADGE: Record<InventoryItem['kind'], string> = {
  food: 'خوراکی',
  drink: 'نوشیدنی',
  item: 'وسیله',
  photo: 'عکس',
  clue: 'سرنخ',
};

export function BagAndAlbumModal({
  inventory,
  photos,
  residents,
  nearestResidentId,
  cloudPhotoIds,
  givingBusy = false,
  initialTab = 'photos',
  onConsumeItem,
  onGiveItem,
  onDeletePhoto,
  onClose,
}: BagAndAlbumModalProps) {
  const [tab, setTab] = useState<'bag' | 'photos'>(initialTab);
  const [targetByItem, setTargetByItem] = useState<Record<string, string>>({});

  const defaultRecipientId = nearestResidentId || residents[0]?.id || '';

  return (
    <div
      className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/55 p-0 sm:p-4"
      onClick={onClose}
      dir="rtl"
    >
      <div
        className="w-full sm:max-w-lg max-h-[82dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-[#131a23] border border-[#2c3849] text-[#f4f0e8] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="کوله‌پشتی و آلبوم عکس"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#253244] bg-[#161f2b]">
          <h2 className="text-sm font-bold">کوله و آلبوم عکس</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="cursor-pointer rounded-lg p-1.5 text-[#a8b5c4] hover:bg-[#223042] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1 p-2 border-b border-[#253244] bg-[#10161e]">
          <button
            type="button"
            onClick={() => setTab('photos')}
            className={`cursor-pointer min-h-[38px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 ${
              tab === 'photos'
                ? 'bg-[#e0a84b] text-[#141b24]'
                : 'text-[#aeb9c6] hover:bg-[#1a2431] hover:text-white'
            }`}
          >
            <Camera className="h-3.5 w-3.5" />
            آلبوم عکس ({photos.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('bag')}
            className={`cursor-pointer min-h-[38px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 ${
              tab === 'bag'
                ? 'bg-[#e0a84b] text-[#141b24]'
                : 'text-[#aeb9c6] hover:bg-[#1a2431] hover:text-white'
            }`}
          >
            <Backpack className="h-3.5 w-3.5" />
            کوله‌پشتی ({inventory.length})
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
          {tab === 'photos' ? (
            photos.length === 0 ? (
              <div className="text-center py-10 text-[#8fa1b6] leading-relaxed">
                هنوز عکسی گرفته نشده است.
                <br />
                به کیان محمدی (عکاس شهر) بگویید «از من عکس بگیر» تا واقعاً با دوربین از شما عکس بگیرد!
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {photos.map((photo) => {
                  const synced = cloudPhotoIds?.has(photo.id) ?? false;
                  return (
                    <div
                      key={photo.id}
                      className="rounded-xl overflow-hidden border border-[#2c3a4d] bg-[#19222e] flex flex-col"
                    >
                      <div className="relative">
                        <img
                          src={photo.dataUrl}
                          alt={photo.caption}
                          className="w-full h-36 object-cover bg-[#0e141c]"
                        />
                        <span
                          className="absolute top-1.5 right-1.5 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] font-bold flex items-center gap-1"
                          style={{ color: synced ? '#8ef0c2' : '#cfd8e3' }}
                        >
                          <Cloud className="h-2.5 w-2.5" />
                          {synced ? 'ابری' : 'محلی'}
                        </span>
                      </div>
                      <div className="p-2.5 space-y-1 flex-1 flex flex-col justify-between">
                        <div>
                          <div className="font-bold text-[#f4f0e8] leading-snug">{photo.caption}</div>
                          <div className="text-[10px] text-[#9cb0c5] mt-1">
                            عکاس: {photo.photographerName} · {photo.locationName} · روز {photo.day} ({formatWorldClock(photo.timeMinutes)})
                          </div>
                        </div>
                        <div className="mt-2 flex items-center gap-1.5">
                          <a
                            href={photo.dataUrl}
                            download={`bamshahr-${photo.id}.jpg`}
                            className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-[#243244] hover:bg-[#2f4259] py-1.5 text-[11px] font-bold text-[#dbe4ee]"
                          >
                            <Download className="h-3 w-3" />
                            ذخیره
                          </a>
                          <button
                            type="button"
                            onClick={() => onDeletePhoto(photo.id)}
                            aria-label="حذف عکس"
                            className="cursor-pointer rounded-lg bg-[#3f1f1d] hover:bg-[#572b28] p-1.5 text-[#ffb4ab]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : inventory.length === 0 ? (
            <div className="text-center py-10 text-[#8fa1b6] leading-relaxed">
              کوله‌پشتی شما فعلاً خالی است.
              <br />
              وقتی ساکنان نان، قهوه، کتاب، سرنخ یا هدیه‌ای واقعی به شما بدهند اینجا قرار می‌گیرد.
            </div>
          ) : (
            <div className="space-y-2.5">
              {inventory.map((item) => {
                const selectedRecipient = targetByItem[item.id] ?? defaultRecipientId;
                const canConsume = item.kind === 'food' || item.kind === 'drink';
                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-[#2c3a4d] bg-[#19222e] p-3 space-y-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-[#f4f0e8]">{item.name}</span>
                        <span className="text-[10px] text-[#e0a84b]">
                          {ITEM_KIND_BADGE[item.kind] ?? 'وسیله'}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#c7d3e0] mt-1 leading-relaxed">{item.description}</p>
                      <div className="text-[10px] text-[#8fa1b6] mt-1">
                        از طرف: {item.fromName} · روز {item.day} ({formatWorldClock(item.timeMinutes)})
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#263344]">
                      {canConsume && (
                        <button
                          type="button"
                          disabled={givingBusy}
                          onClick={() => onConsumeItem(item)}
                          className="cursor-pointer rounded-lg bg-[#243d33] hover:bg-[#2f5244] border border-[#3cd08f]/40 px-2.5 py-1.5 text-[11px] font-bold text-[#a4f5cf] flex items-center gap-1 disabled:opacity-50"
                        >
                          <Utensils className="h-3 w-3" />
                          مصرف
                        </button>
                      )}
                      {residents.length > 0 && (
                        <div className="flex-1 flex items-center gap-1.5 min-w-[180px]">
                          <select
                            value={selectedRecipient}
                            onChange={(e) =>
                              setTargetByItem((prev) => ({ ...prev, [item.id]: e.target.value }))
                            }
                            className="flex-1 rounded-lg bg-[#10161e] border border-[#2e3c50] px-2 py-1.5 text-[11px] text-[#f4f0e8]"
                          >
                            {residents.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name}
                                {r.id === nearestResidentId ? ' (نزدیک)' : ''}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={givingBusy || !selectedRecipient}
                            onClick={() => void onGiveItem(item, selectedRecipient)}
                            className="cursor-pointer rounded-lg bg-[#e0a84b] hover:bg-[#ebb65e] px-2.5 py-1.5 text-[11px] font-bold text-[#141b24] flex items-center gap-1 disabled:opacity-50"
                          >
                            <Gift className="h-3 w-3" />
                            تحویل
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
