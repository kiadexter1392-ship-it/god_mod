import { useState } from 'react';
import type { User } from 'firebase/auth';
import { Cloud, CloudCheck, CloudOff, Loader2, LogOut, RefreshCw } from 'lucide-react';

export type SyncStatus = 'offline' | 'idle' | 'saving' | 'synced' | 'error';

interface CloudSyncButtonProps {
  user: User | null;
  authReady: boolean;
  syncStatus: SyncStatus;
  lastSyncedLabel: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onManualSave: () => void;
  onManualLoad: () => void;
}

export function CloudSyncButton({
  user,
  authReady,
  syncStatus,
  lastSyncedLabel,
  onSignIn,
  onSignOut,
  onManualSave,
  onManualLoad,
}: CloudSyncButtonProps) {
  const [open, setOpen] = useState(false);

  if (!authReady) {
    return (
      <div className="h-[38px] px-2.5 rounded-xl bg-[#131a23] border border-[#2c3849] flex items-center text-[#98a8ba]">
        <Loader2 className="h-4 w-4 animate-spin" />
      </div>
    );
  }

  if (!user) {
    return (
      <button
        type="button"
        onClick={onSignIn}
        title="ورود با گوگل برای ذخیره و همگام‌سازی ابری بین دستگاه‌ها"
        className="cursor-pointer min-h-[38px] px-2.5 sm:px-3 rounded-xl bg-[#131a23] hover:bg-[#1d2735] border border-[#3a4a60] text-[#dce4ee] text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shadow-md"
      >
        <Cloud className="h-3.5 w-3.5 text-[#7cc4fa]" />
        <span className="hidden sm:inline">ذخیره ابری</span>
      </button>
    );
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="cursor-pointer min-h-[38px] px-2.5 rounded-xl bg-[#131a23] hover:bg-[#1d2735] border border-[#2f8465]/70 text-[#e8f4ee] text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shadow-md"
      >
        {syncStatus === 'saving' ? (
          <Loader2 className="h-3.5 w-3.5 text-[#e0a84b] animate-spin" />
        ) : syncStatus === 'error' ? (
          <CloudOff className="h-3.5 w-3.5 text-[#f07466]" />
        ) : (
          <CloudCheck className="h-3.5 w-3.5 text-[#58d19e]" />
        )}
        <span className="hidden md:inline max-w-[96px] truncate">
          {user.displayName?.split(' ')[0] || 'ابری'}
        </span>
      </button>

      {open && (
        <div
          dir="rtl"
          className="absolute left-0 mt-2 w-60 rounded-2xl bg-[#141c27] border border-[#2f3e52] shadow-xl p-3 space-y-2.5 z-50 text-xs text-[#f4f0e8]"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#263345]">
            <div className="min-w-0">
              <div className="font-bold truncate">{user.displayName || 'کاربر گوگل'}</div>
              <div className="text-[10px] text-[#9fb0c4] truncate">{user.email}</div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="cursor-pointer text-[#9fb0c4] hover:text-white px-1 font-bold text-sm"
            >
              ×
            </button>
          </div>

          <div className="text-[11px] text-[#b8c7d8]">
            {syncStatus === 'saving' && 'در حال ذخیره در فضای ابری...'}
            {syncStatus === 'synced' && `همگام شده ${lastSyncedLabel ? `· ${lastSyncedLabel}` : ''}`}
            {syncStatus === 'error' && 'خطا در همگام‌سازی؛ دوباره تلاش کنید.'}
            {syncStatus === 'idle' && 'آماده همگام‌سازی بین دستگاه‌ها'}
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                onManualSave();
                setOpen(false);
              }}
              className="cursor-pointer rounded-xl bg-[#2f8465] hover:bg-[#389b77] py-2 px-2 text-[11px] font-bold text-white flex items-center justify-center gap-1"
            >
              <Cloud className="h-3.5 w-3.5" />
              ذخیره الآن
            </button>
            <button
              type="button"
              onClick={() => {
                onManualLoad();
                setOpen(false);
              }}
              className="cursor-pointer rounded-xl bg-[#1d2735] hover:bg-[#273549] border border-[#344459] py-2 px-2 text-[11px] font-bold text-[#e6edf5] flex items-center justify-center gap-1"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              بارگذاری
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              onSignOut();
              setOpen(false);
            }}
            className="cursor-pointer w-full rounded-xl border border-[#4f2d2a] bg-[#2a1816] hover:bg-[#3b201e] py-2 text-[11px] font-bold text-[#ffb9b0] flex items-center justify-center gap-1.5"
          >
            <LogOut className="h-3.5 w-3.5" />
            خروج از حساب
          </button>
        </div>
      )}
    </div>
  );
}
