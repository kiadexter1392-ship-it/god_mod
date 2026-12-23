import { useRef, useState } from 'react';

interface VirtualJoystickProps {
  onChange: (vec: { x: number; y: number }) => void;
  size?: number;
}

export function VirtualJoystick({ onChange, size = 116 }: VirtualJoystickProps) {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [active, setActive] = useState(false);

  const maxDist = size * 0.34;

  const updateFromClientPoint = (clientX: number, clientY: number) => {
    const el = baseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxDist) {
      dx = (dx / dist) * maxDist;
      dy = (dy / dist) * maxDist;
    }
    setKnob({ x: dx, y: dy });
    const normX = Math.abs(dx) < 3 ? 0 : dx / maxDist;
    const normY = Math.abs(dy) < 3 ? 0 : dy / maxDist;
    onChange({ x: normX, y: normY });
  };

  const reset = () => {
    pointerIdRef.current = null;
    setActive(false);
    setKnob({ x: 0, y: 0 });
    onChange({ x: 0, y: 0 });
  };

  return (
    <div
      ref={baseRef}
      dir="ltr"
      role="application"
      aria-label="جویستیک حرکت"
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        pointerIdRef.current = e.pointerId;
        setActive(true);
        updateFromClientPoint(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (pointerIdRef.current !== e.pointerId) return;
        e.preventDefault();
        updateFromClientPoint(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        if (pointerIdRef.current !== e.pointerId) return;
        e.preventDefault();
        reset();
      }}
      onPointerCancel={reset}
      className="touch-btn relative rounded-full border-2 border-[#e0a84b]/65 bg-[#131a23]/86 flex items-center justify-center shadow-[0_8px_24px_rgba(0,0,0,0.38)]"
      style={{ width: size, height: size }}
    >
      {/* Subtle directional crosshairs */}
      <span className="pointer-events-none absolute top-2 text-[10px] font-bold text-[#98a8ba]">▲</span>
      <span className="pointer-events-none absolute bottom-2 text-[10px] font-bold text-[#98a8ba]">▼</span>
      <span className="pointer-events-none absolute left-2 text-[10px] font-bold text-[#98a8ba]">◀</span>
      <span className="pointer-events-none absolute right-2 text-[10px] font-bold text-[#98a8ba]">▶</span>

      {/* Analog Thumb Puck */}
      <div
        className={`pointer-events-none rounded-full border-2 border-[#141b24] transition-colors ${
          active ? 'bg-[#e0a84b]' : 'bg-[#f0ebe1]/90'
        }`}
        style={{
          width: size * 0.4,
          height: size * 0.4,
          transform: `translate(${knob.x}px, ${knob.y}px)`,
          boxShadow: '0 4px 12px rgba(0,0,0,0.35)',
        }}
      />
    </div>
  );
}
