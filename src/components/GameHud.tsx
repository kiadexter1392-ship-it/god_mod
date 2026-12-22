import { useEffect, useRef } from 'react';
import type { HudSnapshot, InputState } from '../game/types';

interface GameHudProps {
  hud: HudSnapshot;
  onMountMinimap: (canvas: HTMLCanvasElement | null) => void;
  onOpenShop: () => void;
  onToggleCamera: () => void;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onTouchControl: (control: keyof InputState, active: boolean) => void;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function GameHud({
  hud,
  onMountMinimap,
  onOpenShop,
  onToggleCamera,
  onToggleMute,
  onTogglePause,
  onTouchControl,
}: GameHudProps) {
  const minimapRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    onMountMinimap(minimapRef.current);
    return () => onMountMinimap(null);
  }, [onMountMinimap]);

  const clearedRounded = Math.round(hud.clearedPercent);
  const targetRatio = Math.min(100, Math.max(0, hud.targetPercent));
  const progressRatio = Math.min(100, Math.max(0, hud.clearedPercent));
  const lowTime = hud.timeRemaining <= 20;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-3 sm:p-5">
      {/* Top Perimeter Clusters */}
      <div className="flex items-start justify-between gap-3">
        {/* Top-Left: Snow Cleared Progress & Coins */}
        <div className="hud-panel rounded-xl px-4 py-2.5 flex items-center gap-5 min-w-[230px] sm:min-w-[280px]">
          <div className="flex-1">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#4b5868]">
                Cleared
              </span>
              <span className="text-[10px] font-bold text-[#4b5868] tabular-nums">
                Goal {hud.targetPercent}%
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="font-mono-num text-2xl sm:text-3xl font-bold leading-none text-[#1c2430]">
                {clearedRounded}%
              </span>
            </div>
            <div className="relative mt-1.5 h-2.5 w-full rounded-full bg-[#d4dde7] border border-[#2c3542]/40 overflow-hidden">
              <div
                className="h-full bg-[#2f7f5f] transition-[width] duration-150"
                style={{ width: `${progressRatio}%` }}
              />
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-[#c83f33]"
                style={{ left: `${targetRatio}%` }}
                aria-hidden="true"
              />
            </div>
          </div>

          <div className="h-10 w-px bg-[#2c3542]/20" aria-hidden="true" />

          <div className="flex items-center gap-2 shrink-0">
            <svg viewBox="0 0 24 24" className="w-7 h-7" aria-hidden="true">
              <circle cx="12" cy="12" r="10" fill="#f0b429" stroke="#2c3542" strokeWidth="2.2" />
              <circle cx="12" cy="12" r="6.2" fill="#f8d268" stroke="#c78a12" strokeWidth="1.2" />
              <path d="M12 7.8v8.4M9.8 10.2c0-1 1-1.5 2.2-1.5s2.2.5 2.2 1.4-1 1.4-2.2 1.7-2.2.8-2.2 1.8 1 1.5 2.2 1.5 2.2-.5 2.2-1.4" fill="none" stroke="#6b4608" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#4b5868] leading-none">
                Coins
              </div>
              <div className="font-mono-num text-xl sm:text-2xl font-bold leading-tight text-[#1c2430]" data-testid="hud-coins">
                ${hud.coins}
              </div>
            </div>
          </div>
        </div>

        {/* Center Transient Toast */}
        <div className="hidden md:flex flex-col items-center pt-1 min-h-[42px]">
          {hud.lastToast && (
            <div
              key={hud.lastToast.id}
              className={`rounded-lg px-4 py-1.5 text-sm font-bold border-2 border-[#1c2430] shadow-[0_3px_0_#1c2430] ${
                hud.lastToast.tone === 'combo'
                  ? 'bg-[#f5be41] text-[#1c2430]'
                  : hud.lastToast.tone === 'bonus'
                    ? 'bg-[#c83f33] text-[#fffaf0]'
                    : 'bg-[#2f7f5f] text-[#fffaf0]'
              }`}
            >
              {hud.lastToast.text}
            </div>
          )}
        </div>

        {/* Top-Right: Timer & Square Utility Buttons */}
        <div className="flex items-start gap-2 pointer-events-auto">
          <div className="hud-panel rounded-xl px-3.5 py-2 text-right">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#4b5868] leading-none">
              {hud.stormName}
            </div>
            <div
              className={`font-mono-num text-2xl font-bold leading-tight ${
                lowTime ? 'text-[#c83f33]' : 'text-[#1c2430]'
              }`}
              data-testid="hud-timer"
            >
              {formatClock(hud.timeRemaining)}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onOpenShop();
                }}
                aria-label="Open Plow Shop"
                title="Plow Shop (E)"
                className={`cursor-pointer h-10 px-3 rounded-lg border-2 border-[#1c2430] font-bold text-xs flex items-center gap-1.5 shadow-[0_3px_0_#1c2430] active:translate-y-0.5 active:shadow-[0_1px_0_#1c2430] ${
                  hud.inShopZone
                    ? 'bg-[#f5be41] text-[#1c2430]'
                    : 'bg-[#f8f5ee] text-[#1c2430] hover:bg-[#fffaf0]'
                }`}
              >
                <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.3">
                  <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
                </svg>
                <span>Shop</span>
              </button>

              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleCamera();
                }}
                aria-label={hud.cameraMode === 'isometric' ? 'Switch to Chase Camera' : 'Switch to Isometric Camera'}
                title="Toggle Camera (C)"
                className="cursor-pointer h-10 w-10 rounded-lg bg-[#f8f5ee] border-2 border-[#1c2430] text-[#1c2430] flex items-center justify-center shadow-[0_3px_0_#1c2430] hover:bg-[#fffaf0] active:translate-y-0.5"
              >
                <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                  <circle cx="12" cy="13" r="4" />
                </svg>
              </button>

              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleMute();
                }}
                aria-label={hud.muted ? 'Unmute Audio' : 'Mute Audio'}
                title="Mute Audio (M)"
                className="cursor-pointer h-10 w-10 rounded-lg bg-[#f8f5ee] border-2 border-[#1c2430] text-[#1c2430] flex items-center justify-center shadow-[0_3px_0_#1c2430] hover:bg-[#fffaf0] active:translate-y-0.5"
              >
                {hud.muted ? (
                  <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <path d="M11 5L6 9H2v6h4l5 4V5z" />
                    <path d="M23 9l-6 6M17 9l6 6" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <path d="M11 5L6 9H2v6h4l5 4V5z" />
                    <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                    <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                  </svg>
                )}
              </button>

              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onTogglePause();
                }}
                aria-label="Pause Game"
                title="Pause (Esc)"
                className="cursor-pointer h-10 w-10 rounded-lg bg-[#f8f5ee] border-2 border-[#1c2430] text-[#1c2430] flex items-center justify-center shadow-[0_3px_0_#1c2430] hover:bg-[#fffaf0] active:translate-y-0.5"
              >
                <svg viewBox="0 0 24 24" className="w-5 h-5" fill="currentColor">
                  <rect x="6" y="4" width="4" height="16" rx="1" />
                  <rect x="14" y="4" width="4" height="16" rx="1" />
                </svg>
              </button>
            </div>

            {hud.inShopZone && (
              <div className="text-right text-xs font-bold text-[#fffaf0] hud-text-shadow">
                Press E to enter Plow Shop
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Perimeter Clusters */}
      <div className="flex items-end justify-between gap-3">
        {/* Bottom-Left: Live Town Minimap */}
        <div className="hidden sm:block hud-panel rounded-xl p-1.5">
          <canvas
            ref={minimapRef}
            width={116}
            height={116}
            className="block rounded-lg border border-[#2c3542]/35"
            aria-label="Town minimap showing cleared roads and plow shop"
          />
          <div className="mt-1 flex items-center justify-between px-1 text-[10px] font-bold text-[#4b5868]">
            <span>Town Map</span>
            <span className="flex items-center gap-1">
              <span className="inline-block w-2 h-2 bg-[#f0b429] border border-[#242d3a]" aria-hidden="true" />
              Shop
            </span>
          </div>
        </div>

        {/* Mobile Touch Controls */}
        <div className="flex sm:hidden items-center gap-2 pointer-events-auto">
          <button
            type="button"
            aria-label="Steer Left"
            onPointerDown={() => onTouchControl('left', true)}
            onPointerUp={() => onTouchControl('left', false)}
            onPointerLeave={() => onTouchControl('left', false)}
            className="h-12 w-12 rounded-xl bg-[#f8f5ee]/90 border-2 border-[#1c2430] font-bold text-lg text-[#1c2430]"
          >
            ◀
          </button>
          <button
            type="button"
            aria-label="Steer Right"
            onPointerDown={() => onTouchControl('right', true)}
            onPointerUp={() => onTouchControl('right', false)}
            onPointerLeave={() => onTouchControl('right', false)}
            className="h-12 w-12 rounded-xl bg-[#f8f5ee]/90 border-2 border-[#1c2430] font-bold text-lg text-[#1c2430]"
          >
            ▶
          </button>
        </div>

        {/* Bottom-Right: Live Drift Combo + Speedometer */}
        <div className="flex items-end gap-3">
          {(hud.driftScore > 0 || hud.isDrifting) && (
            <div className="rounded-xl bg-[#c83f33] border-2 border-[#1c2430] px-4 py-2 text-[#fffaf0] shadow-[0_5px_0_#1c2430] min-w-[132px]">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#ffe2b3]">
                  Drift
                </span>
                <span className="font-mono-num text-xl font-bold text-[#ffd666]">
                  x{hud.driftCombo}
                </span>
              </div>
              <div className="font-mono-num text-lg font-bold leading-tight">
                +{hud.driftScore}
              </div>
              <div className="mt-1 h-1.5 w-full rounded-full bg-[#1c2430]/35 overflow-hidden">
                <div
                  className="h-full bg-[#ffd666]"
                  style={{ width: `${Math.round(hud.comboGraceRatio * 100)}%` }}
                />
              </div>
            </div>
          )}

          <div className="hud-panel rounded-xl px-4 py-2.5 text-right min-w-[96px]">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#4b5868] leading-none">
              Speed
            </div>
            <div className="flex items-baseline justify-end gap-1">
              <span className="font-mono-num text-2xl sm:text-3xl font-bold leading-none text-[#1c2430]">
                {hud.speedKmh}
              </span>
              <span className="text-[10px] font-bold text-[#4b5868]">km/h</span>
            </div>
          </div>

          <div className="flex sm:hidden items-center gap-2 pointer-events-auto">
            <button
              type="button"
              aria-label="Drive Forward"
              onPointerDown={() => onTouchControl('forward', true)}
              onPointerUp={() => onTouchControl('forward', false)}
              onPointerLeave={() => onTouchControl('forward', false)}
              className="h-12 px-4 rounded-xl bg-[#2f7f5f] border-2 border-[#1c2430] font-bold text-sm text-[#fffaf0]"
            >
              Gas
            </button>
            <button
              type="button"
              aria-label="Drift"
              onPointerDown={() => onTouchControl('drift', true)}
              onPointerUp={() => onTouchControl('drift', false)}
              onPointerLeave={() => onTouchControl('drift', false)}
              className="h-12 px-3 rounded-xl bg-[#f5be41] border-2 border-[#1c2430] font-bold text-sm text-[#1c2430]"
            >
              Drift
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
