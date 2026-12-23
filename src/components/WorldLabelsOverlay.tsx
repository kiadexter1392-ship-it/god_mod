import type { PlayerMode, ResidentProjection } from '../world/types';

interface WorldLabelsOverlayProps {
  projections: ResidentProjection[];
  playerMode: PlayerMode;
  onSelect: (id: string) => void;
}

export function WorldLabelsOverlay({ projections, playerMode, onSelect }: WorldLabelsOverlayProps) {
  return (
    <div className="fixed inset-0 z-10 pointer-events-none overflow-hidden" dir="rtl">
      {projections.map((p) => {
        if (!p.visible || p.y < 96) return null;
        const padX = p.speech ? 116 : 52;
        const safeLeft = Math.max(padX, Math.min(window.innerWidth - padX, p.x));
        return (
          <div
            key={p.id}
            className="absolute -translate-x-1/2 -translate-y-full pointer-events-auto flex flex-col items-center"
            style={{
              left: `${safeLeft}px`,
              top: `${p.y}px`,
              willChange: 'transform',
            }}
          >
            {p.speech && (
              <div className="mb-1.5 min-w-[148px] max-w-[210px] sm:max-w-[240px] w-max rounded-xl bg-[#f7f3eb] text-[#17202b] border border-[#243040]/25 px-2.5 py-1.5 text-[11px] sm:text-xs font-medium leading-relaxed shadow-[0_6px_16px_rgba(12,18,26,0.22)] text-right">
                {p.speech}
              </div>
            )}
            <button
              type="button"
              onClick={() => onSelect(p.id)}
              className={`cursor-pointer flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-bold transition-colors border ${
                p.isSelected
                  ? 'bg-[#e0a84b] text-[#141b24] border-[#141b24]'
                  : p.believesPlayerIsGod && playerMode === 'god'
                    ? 'bg-[#2a2315]/92 text-[#f7d88b] border-[#e0a84b]/60'
                    : p.isNearby
                      ? 'bg-[#2f8465] text-[#f8f5ef] border-[#f8f5ef]/40'
                      : 'bg-[#141b24]/82 text-[#f3efe7] border-[#313e50]'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full shrink-0 ${
                  p.believesPlayerIsGod && playerMode === 'god'
                    ? 'bg-[#f7c85c]'
                    : p.isNearby
                      ? 'bg-[#64f0b7]'
                      : 'bg-[#7db4ff]'
                }`}
              />
              <span>{p.name}</span>
              {p.isNearby && playerMode === 'human' && (
                <span className="text-[10px] font-semibold opacity-90">· گفتگو</span>
              )}
            </button>
          </div>
        );
      })}
    </div>
  );
}
