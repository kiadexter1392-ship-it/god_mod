import { UPGRADE_DEFS } from '../game/config';
import type { HudSnapshot, UpgradeKey } from '../game/types';

interface ShopModalProps {
  hud: HudSnapshot;
  onBuy: (key: UpgradeKey) => void;
  onClose: () => void;
}

export function ShopModal({ hud, onBuy, onClose }: ShopModalProps) {
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ background: 'rgba(18, 28, 40, 0.62)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Summit Plow Shop"
    >
      <div className="hud-panel w-full max-w-2xl rounded-2xl p-6 sm:p-7">
        <div className="flex items-start justify-between gap-4 border-b-2 border-[#2c3542]/15 pb-4">
          <div>
            <h2 className="font-display text-3xl font-bold text-[#1c2430]">Summit Plow Shop</h2>
            <p className="mt-1 text-sm font-medium text-[#4b5868]">
              Tune your truck between drifts. Upgrades apply right away.
            </p>
          </div>

          <div className="text-right shrink-0">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#4b5868]">Available</div>
            <div className="font-mono-num text-3xl font-bold text-[#b87d14]" data-testid="shop-coins">
              ${hud.coins}
            </div>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {UPGRADE_DEFS.map((def) => {
            const level = hud.upgrades[def.key];
            const isMax = level >= def.maxLevel;
            const cost = isMax ? null : def.costs[level - 1];
            const canAfford = cost !== null && hud.coins >= cost;

            return (
              <div
                key={def.key}
                className="rounded-xl bg-[#fffaf0] border-2 border-[#2c3542] p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="font-display text-xl font-bold text-[#1c2430]">{def.label}</h3>
                    <span className="font-mono-num text-sm font-bold text-[#2f7f5f]">
                      {def.statLabel(level)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs font-medium text-[#4b5868]">{def.shortEffect}</p>

                  {/* Level pips */}
                  <div className="mt-3 flex items-center gap-1.5" aria-label={`Level ${level} of ${def.maxLevel}`}>
                    {Array.from({ length: def.maxLevel }).map((_, i) => (
                      <div
                        key={i}
                        className={`h-2.5 flex-1 rounded-sm border border-[#2c3542] ${
                          i < level ? 'bg-[#f0b429]' : 'bg-[#dde4eb]'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!canAfford}
                  onClick={() => onBuy(def.key)}
                  className={`cursor-pointer w-full rounded-lg py-2.5 px-4 text-sm font-bold border-2 border-[#1c2430] transition-transform ${
                    isMax
                      ? 'bg-[#d5dde6] text-[#4b5868] cursor-default'
                      : canAfford
                        ? 'bg-[#c83f33] text-[#fffaf0] shadow-[0_3px_0_#1c2430] hover:bg-[#d8483b] active:translate-y-0.5'
                        : 'bg-[#e5e9ee] text-[#6d7988] cursor-not-allowed'
                  }`}
                >
                  {isMax ? 'Maxed Out' : `Upgrade · $${cost}`}
                </button>
              </div>
            );
          })}
        </div>

        <div className="mt-6 flex items-center justify-between gap-3">
          <span className="text-xs font-semibold text-[#4b5868]">Press E or Esc to return to plowing</span>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-xl bg-[#2c3542] px-6 py-2.5 text-sm font-bold text-[#fffaf0] hover:bg-[#3a4556]"
          >
            Back to Road
          </button>
        </div>
      </div>
    </div>
  );
}
