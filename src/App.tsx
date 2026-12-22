import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { ShopModal } from './components/ShopModal';
import { StatusModal } from './components/StatusModal';
import { TitleOverlay } from './components/TitleOverlay';
import { SnowplowEngine } from './game/engine';
import type { HudSnapshot, InputState, UpgradeKey } from './game/types';

const INITIAL_HUD: HudSnapshot = {
  mode: 'title',
  cameraMode: 'isometric',
  muted: false,
  stormLevel: 1,
  stormName: 'Powder Flurry',
  targetPercent: 55,
  coins: 0,
  runCoins: 0,
  totalScore: 0,
  bestScore: 0,
  clearedPercent: 0,
  timeRemaining: 120,
  speedKmh: 0,
  isDrifting: false,
  driftCombo: 1,
  driftScore: 0,
  comboGraceRatio: 0,
  maxCombo: 1,
  driftsBanked: 0,
  inShopZone: false,
  victory: false,
  upgrades: {
    bladeWidth: 1,
    enginePower: 1,
    driftTires: 1,
    saltSpreader: 1,
  },
  lastToast: null,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<SnowplowEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const engine = new SnowplowEngine(el, {
      onHudUpdate: (snapshot) => {
        setHud(snapshot);
      },
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleMountMinimap = useCallback((canvas: HTMLCanvasElement | null) => {
    engineRef.current?.setMinimapCanvas(canvas);
  }, []);

  const handleStart = useCallback(() => engineRef.current?.startShift(1), []);
  const handleRestart = useCallback(() => engineRef.current?.restartCurrentStorm(), []);
  const handleNextStorm = useCallback(() => engineRef.current?.nextStorm(), []);
  const handleTitle = useCallback(() => engineRef.current?.returnToTitle(), []);
  const handlePause = useCallback(() => engineRef.current?.togglePause(), []);
  const handleOpenShop = useCallback(() => engineRef.current?.openShop(), []);
  const handleCloseShop = useCallback(() => engineRef.current?.closeShop(), []);
  const handleBuy = useCallback((key: UpgradeKey) => {
    engineRef.current?.buyUpgrade(key);
  }, []);
  const handleToggleCamera = useCallback(() => engineRef.current?.toggleCameraMode(), []);
  const handleToggleMute = useCallback(() => engineRef.current?.toggleMute(), []);
  const handleTouchControl = useCallback((control: keyof InputState, active: boolean) => {
    engineRef.current?.setTouchControl(control, active);
  }, []);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#cfe0f2]">
      {/* Isolated WebGL canvas host */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {hud.mode === 'title' && (
        <TitleOverlay onStart={handleStart} bestScore={hud.bestScore} />
      )}

      {hud.mode === 'playing' && (
        <GameHud
          hud={hud}
          onMountMinimap={handleMountMinimap}
          onOpenShop={handleOpenShop}
          onToggleCamera={handleToggleCamera}
          onToggleMute={handleToggleMute}
          onTogglePause={handlePause}
          onTouchControl={handleTouchControl}
        />
      )}

      {hud.mode === 'shop' && (
        <ShopModal hud={hud} onBuy={handleBuy} onClose={handleCloseShop} />
      )}

      {(hud.mode === 'paused' || hud.mode === 'gameover') && (
        <StatusModal
          hud={hud}
          onResume={handlePause}
          onRestart={handleRestart}
          onNextStorm={handleNextStorm}
          onTitle={handleTitle}
        />
      )}
    </main>
  );
}
