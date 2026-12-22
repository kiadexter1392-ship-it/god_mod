import type { HudSnapshot } from '../game/types';

interface StatusModalProps {
  hud: HudSnapshot;
  onResume: () => void;
  onRestart: () => void;
  onNextStorm: () => void;
  onTitle: () => void;
}

export function StatusModal({
  hud,
  onResume,
  onRestart,
  onNextStorm,
  onTitle,
}: StatusModalProps) {
  const isPaused = hud.mode === 'paused';
  const hasNextStorm = hud.victory && hud.stormLevel < 3;

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ background: 'rgba(18, 28, 40, 0.62)' }}
      role="dialog"
      aria-modal="true"
      aria-label={isPaused ? 'Paused' : hud.victory ? 'Shift Complete' : 'Storm Ended'}
    >
      <div className="hud-panel w-full max-w-md rounded-2xl p-6 sm:p-7 text-center">
        <h2 className="font-display text-3xl font-bold text-[#1c2430]">
          {isPaused ? 'Paused' : hud.victory ? 'Shift Complete' : 'Time Up'}
        </h2>
        <p className="mt-1 text-sm font-semibold text-[#4b5868]">
          Storm {hud.stormLevel} · {hud.stormName}
        </p>

        <div className="mt-5 grid grid-cols-3 gap-2.5">
          <div className="rounded-xl bg-[#fffaf0] border-2 border-[#2c3542]/80 p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#4b5868]">Cleared</div>
            <div className="font-mono-num text-xl font-bold text-[#2f7f5f]">
              {Math.round(hud.clearedPercent)}%
            </div>
          </div>
          <div className="rounded-xl bg-[#fffaf0] border-2 border-[#2c3542]/80 p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#4b5868]">Best Combo</div>
            <div className="font-mono-num text-xl font-bold text-[#c83f33]">
              x{hud.maxCombo}
            </div>
          </div>
          <div className="rounded-xl bg-[#fffaf0] border-2 border-[#2c3542]/80 p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#4b5868]">Earned</div>
            <div className="font-mono-num text-xl font-bold text-[#b87d14]">
              ${hud.runCoins}
            </div>
          </div>
        </div>

        {!isPaused && (
          <div className="mt-3 text-sm font-bold text-[#1c2430] tabular-nums">
            Score {hud.totalScore.toLocaleString()} · Best {hud.bestScore.toLocaleString()}
          </div>
        )}

        <div className="mt-6 flex flex-col gap-2.5">
          {isPaused ? (
            <button
              type="button"
              onClick={onResume}
              className="cursor-pointer w-full rounded-xl bg-[#2f7f5f] py-3 text-base font-bold text-[#fffaf0] border-2 border-[#1c2430] shadow-[0_4px_0_#1c2430] hover:bg-[#358f6b] active:translate-y-0.5"
            >
              Resume Shift
            </button>
          ) : hasNextStorm ? (
            <button
              type="button"
              data-start="true"
              onClick={onNextStorm}
              className="cursor-pointer w-full rounded-xl bg-[#c83f33] py-3 text-base font-bold text-[#fffaf0] border-2 border-[#1c2430] shadow-[0_4px_0_#1c2430] hover:bg-[#d8483b] active:translate-y-0.5"
            >
              Next Storm
            </button>
          ) : (
            <button
              type="button"
              data-start="true"
              onClick={onRestart}
              className="cursor-pointer w-full rounded-xl bg-[#c83f33] py-3 text-base font-bold text-[#fffaf0] border-2 border-[#1c2430] shadow-[0_4px_0_#1c2430] hover:bg-[#d8483b] active:translate-y-0.5"
            >
              Play Again
            </button>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onRestart}
              className="cursor-pointer rounded-xl bg-[#fffaf0] py-2.5 text-sm font-bold text-[#1c2430] border-2 border-[#1c2430] hover:bg-[#f0e9da]"
            >
              Restart
            </button>
            <button
              type="button"
              onClick={onTitle}
              className="cursor-pointer rounded-xl bg-[#fffaf0] py-2.5 text-sm font-bold text-[#1c2430] border-2 border-[#1c2430] hover:bg-[#f0e9da]"
            >
              Title Screen
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
