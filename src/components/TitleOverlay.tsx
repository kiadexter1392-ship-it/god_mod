interface TitleOverlayProps {
  onStart: () => void;
  bestScore: number;
}

export function TitleOverlay({ onStart, bestScore }: TitleOverlayProps) {
  return (
    <div
      className="fixed inset-0 z-20 flex flex-col justify-between p-8 sm:p-12 pointer-events-none"
      style={{
        background:
          'linear-gradient(105deg, rgba(22, 34, 48, 0.56) 0%, rgba(22, 34, 48, 0.2) 44%, rgba(22, 34, 48, 0) 72%)',
      }}
    >
      <div className="max-w-lg pt-4 sm:pt-8 pointer-events-auto">
        {/* Bespoke inline SVG Alpine Plow Crest */}
        <svg
          viewBox="0 0 380 124"
          className="w-[310px] sm:w-[390px] h-auto overflow-visible"
          role="img"
          aria-label="Pinecrest Plow"
        >
          {/* Mountain & Snowplow Emblem */}
          <g transform="translate(2, 10)">
            <path
              d="M4 54 L28 16 L44 38 L58 10 L82 54 Z"
              fill="#f3eee2"
              stroke="#1c2430"
              strokeWidth="4"
              strokeLinejoin="round"
            />
            <path
              d="M28 16 L36 28 L28 25 L20 29 Z"
              fill="#7ba8d4"
            />
            <path
              d="M58 10 L68 27 L58 23 L48 27 Z"
              fill="#7ba8d4"
            />
            <path
              d="M0 54 L86 54"
              stroke="#f0ae22"
              strokeWidth="6"
              strokeLinecap="round"
            />
          </g>

          {/* Wordmark */}
          <text
            x="104"
            y="50"
            fontFamily="Fraunces, Georgia, serif"
            fontWeight="700"
            fontSize="44"
            fill="#fffaf0"
            stroke="#1b2430"
            strokeWidth="7"
            paintOrder="stroke fill"
            letterSpacing="-0.5"
          >
            Pinecrest
          </text>
          <text
            x="106"
            y="96"
            fontFamily="Fraunces, Georgia, serif"
            fontWeight="700"
            fontSize="46"
            fill="#f5be41"
            stroke="#1b2430"
            strokeWidth="7"
            paintOrder="stroke fill"
            letterSpacing="0.5"
          >
            Plow
          </text>
        </svg>

        <div className="mt-6 flex flex-wrap items-center gap-4">
          <button
            type="button"
            data-start="true"
            onClick={onStart}
            className="cursor-pointer rounded-xl bg-[#c83f33] px-8 py-3.5 text-lg font-bold text-[#fffaf0] border-2 border-[#1b2430] shadow-[0_5px_0_#1b2430] transition-transform duration-150 hover:bg-[#d8483b] active:translate-y-0.5 active:shadow-[0_2px_0_#1b2430] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#f5be41]"
          >
            Start Shift
          </button>

          {bestScore > 0 && (
            <div className="text-sm font-semibold text-[#f8f3e6] hud-text-shadow tabular-nums">
              Best {bestScore.toLocaleString()}
            </div>
          )}
        </div>
      </div>

      {/* Single flat borderless control hint line */}
      <div className="flex items-center justify-between">
        <span className="text-xs sm:text-sm font-bold text-[#fffaf0] tracking-wide px-3 py-1 rounded-md bg-[#1c2430]/65">
          WASD / Arrows Drive · Space Drift · E Shop · C Camera · M Audio · Esc Pause
        </span>
      </div>
    </div>
  );
}
