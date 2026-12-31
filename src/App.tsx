import { useCallback, useEffect, useRef, useState } from 'react';
import { KinetaEngine } from './game/engine';
import { loadBestScores } from './game/metrics';
import { createInactiveParkourSnapshot, loadParkourPb } from './game/parkour';
import {
  DEFAULT_GRAPHICS,
  type GraphicsConfig,
} from './game/graphicsConfig';
import {
  DEFAULT_CROSSHAIR,
  DEFAULT_SETTINGS,
  SCENARIOS,
  createInactiveOnlineDuelSnapshot,
  type CrosshairConfig,
  type HudSnapshot,
  type RoundsToWinOption,
  type ScenarioId,
  type SettingsConfig,
  type WeaponId,
} from './game/types';
import { TitleOverlay } from './components/TitleOverlay';
import { PlayingHud } from './components/PlayingHud';
import { MenuModal } from './components/MenuModal';
import { ResultsModal } from './components/ResultsModal';
import { VhsOsd } from './components/VhsOsd';
import { OnlineDuelOverlay } from './components/OnlineDuelOverlay';

const CROSSHAIR_STORAGE_KEY = 'kineta_crosshair_v1';
const SETTINGS_STORAGE_KEY = 'kineta_settings_v1';
const GRAPHICS_STORAGE_KEY = 'kineta_graphics_v1';

function loadStored<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...(JSON.parse(raw) as Partial<T>) };
  } catch {
    return fallback;
  }
}

const INITIAL_HUD: HudSnapshot = {
  phase: 'title',
  scenario: 'strafe-flick',
  weapon: 'revolver',
  unarmed: false,
  timeRemaining: SCENARIOS['strafe-flick'].durationSeconds,
  score: 0,
  bestScore: 0,
  kills: 0,
  shotsFired: 0,
  shotsHit: 0,
  headshots: 0,
  accuracy: 100,
  avgTtkMs: 0,
  kpm: 0,
  combo: 0,
  speed: 0,
  peakSpeed: 0,
  movementState: 'GROUND',
  dashCooldownRatio: 1,
  nearPole: false,
  isGrounded: true,
  isSliding: false,
  isWallRunning: false,
  leanDir: 0,
  playerHp: 100,
  maxPlayerHp: 100,
  duelTargetKills: 12,
  pointerLocked: false,
  dynamicSpreadPx: 0,
  hitmarker: { active: false, isCrit: false, isKill: false, intensity: 0 },
  damagePopups: [],
  damageFlash: 0,
  outcome: 'none',
  parkour: createInactiveParkourSnapshot(),
  onlineDuel: createInactiveOnlineDuelSnapshot(),
  activeMusicTrack: 'concrete-static',
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<KinetaEngine | null>(null);

  const [crosshair, setCrosshair] = useState<CrosshairConfig>(() =>
    loadStored(CROSSHAIR_STORAGE_KEY, DEFAULT_CROSSHAIR)
  );
  const [settings, setSettings] = useState<SettingsConfig>(() =>
    loadStored(SETTINGS_STORAGE_KEY, DEFAULT_SETTINGS)
  );
  const [graphics, setGraphics] = useState<GraphicsConfig>(() =>
    loadStored(GRAPHICS_STORAGE_KEY, DEFAULT_GRAPHICS)
  );
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [bestScores, setBestScores] = useState<Record<ScenarioId, number>>(() => loadBestScores());
  const [parkourPbMs, setParkourPbMs] = useState<number | null>(() => loadParkourPb()?.bestTimeMs ?? null);
  const [titleSettingsOpen, setTitleSettingsOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [initialJoinCode, setInitialJoinCode] = useState('');

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const graphicsRef = useRef(graphics);
  graphicsRef.current = graphics;

  // Mount Three.js KinetaEngine strictly ONCE in an isolated container
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new KinetaEngine(
      container,
      settingsRef.current,
      graphicsRef.current,
      (snapshot) => {
        setHud(snapshot);
        if (snapshot.phase === 'gameover') {
          setBestScores(loadBestScores());
          setParkourPbMs(loadParkourPb()?.bestTimeMs ?? null);
        }
      },
      (vhsEnabled) => {
        setGraphics((prev) => {
          const next = { ...prev, vhsEnabled };
          try {
            window.localStorage.setItem(GRAPHICS_STORAGE_KEY, JSON.stringify(next));
          } catch {
            // Ignore storage errors
          }
          return next;
        });
      },
      (fs) => {
        setIsFullscreen(fs);
      }
    );
    engineRef.current = engine;

    // Support ?join=ROOMCODE, ?autostart=1 & ?scenario=... query params
    const params = new URLSearchParams(window.location.search);
    const joinParam = params.get('join');
    const reqScenario = params.get('scenario') as ScenarioId | null;
    if (joinParam) {
      setInitialJoinCode(joinParam.trim().toUpperCase());
      engine.enterOnlineDuelMenu();
    } else {
      if (reqScenario && reqScenario in SCENARIOS) {
        engine.selectScenario(reqScenario, false);
      }
      if (params.get('autostart') === '1') {
        engine.startScenario(reqScenario && reqScenario in SCENARIOS ? reqScenario : undefined);
      }
    }

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleUpdateCrosshair = useCallback((next: CrosshairConfig) => {
    setCrosshair(next);
    try {
      window.localStorage.setItem(CROSSHAIR_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleUpdateSettings = useCallback((next: SettingsConfig) => {
    setSettings(next);
    engineRef.current?.updateSettings(next);
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleUpdateGraphics = useCallback((patch: Partial<GraphicsConfig>) => {
    setGraphics((prev) => {
      const next = { ...prev, ...patch };
      engineRef.current?.updateGraphics(next);
      try {
        window.localStorage.setItem(GRAPHICS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const handleToggleMute = useCallback(() => {
    setSettings((prev) => {
      const next = { ...prev, muted: !prev.muted };
      engineRef.current?.updateSettings(next);
      return next;
    });
  }, []);

  const handleToggleVhs = useCallback(() => {
    handleUpdateGraphics({ vhsEnabled: !graphicsRef.current.vhsEnabled });
  }, [handleUpdateGraphics]);

  const handleToggleFullscreen = useCallback(() => {
    engineRef.current?.toggleFullscreen();
  }, []);

  const handleSelectScenarioFromTitle = useCallback((id: ScenarioId) => {
    engineRef.current?.selectScenario(id, false);
  }, []);

  const handleStartFromTitle = useCallback(() => {
    setTitleSettingsOpen(false);
    engineRef.current?.startScenario();
  }, []);

  const handleSelectScenarioInPause = useCallback((id: ScenarioId) => {
    engineRef.current?.selectScenario(id, true);
  }, []);

  const handleResume = useCallback(() => {
    engineRef.current?.setPhase('playing');
  }, []);

  const handleRestart = useCallback(() => {
    engineRef.current?.restartScenario();
  }, []);

  const handleReturnToTitle = useCallback(() => {
    setBestScores(loadBestScores());
    setParkourPbMs(loadParkourPb()?.bestTimeMs ?? null);
    if (hud.scenario === 'online-1v1' || hud.onlineDuel.active) {
      engineRef.current?.leaveOnlineDuelToMenu();
    } else {
      engineRef.current?.setPhase('title');
    }
  }, [hud.scenario, hud.onlineDuel.active]);

  const handleHostOnlineDuel = useCallback((roundsToWin: RoundsToWinOption, name: string) => {
    engineRef.current?.hostOnlineDuel(roundsToWin, name);
  }, []);

  const handleJoinOnlineDuel = useCallback((roomCode: string, name: string, customHost?: string) => {
    engineRef.current?.joinOnlineDuel(roomCode, name, customHost);
  }, []);

  const handleChangeDuelRounds = useCallback((roundsToWin: RoundsToWinOption) => {
    engineRef.current?.setOnlineDuelRoundsToWin(roundsToWin);
  }, []);

  const handleStartDuelMatch = useCallback(() => {
    engineRef.current?.startOnlineDuelMatch();
  }, []);

  const handleRematchDuel = useCallback(() => {
    engineRef.current?.rematchOnlineDuel();
  }, []);

  const handleLeaveDuelToMenu = useCallback(() => {
    setInitialJoinCode('');
    engineRef.current?.leaveOnlineDuelToMenu();
  }, []);

  const handleSelectWeapon = useCallback((weapon: WeaponId) => {
    engineRef.current?.selectWeapon(weapon);
  }, []);

  const handleRequestLock = useCallback(() => {
    engineRef.current?.requestPointerLock();
  }, []);

  // Active timecode synced cleanly to current timer (parkour elapsed ms or combat elapsed ms)
  const osdTimecodeMs =
    hud.scenario === 'brutalist-run'
      ? hud.parkour.elapsedMs
      : Math.max(0, (SCENARIOS[hud.scenario].durationSeconds - hud.timeRemaining) * 1000);

  const osdVisible = graphics.vhsEnabled && graphics.vhsOsdEnabled && graphics.vhsIntensity > 0.01;
  const isPlayingCombat = hud.phase === 'playing' && !hud.unarmed;

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#16181c]">
      {/* Dedicated isolated WebGL canvas mount (VHS shader runs strictly on this 3D layer) */}
      <div
        ref={mountRef}
        data-testid="webgl-viewport"
        className="fixed inset-0 w-full h-full"
      />

      {/* Crisp 1990s VCR Camcorder OSD rendered cleanly ABOVE the VHS post-processed 3D canvas */}
      <VhsOsd
        visible={osdVisible}
        timeMs={osdTimecodeMs}
        hasTopLeftHud={isPlayingCombat}
        hasBottomLeftHud={hud.phase === 'playing' && (hud.scenario === 'duel-trial' || hud.scenario === 'online-1v1')}
        isTitleScreen={hud.phase === 'title'}
      />

      {/* Title Screen Shell (hidden when inside Online 1v1 Lobby overlay) */}
      {hud.phase === 'title' && !titleSettingsOpen && !hud.onlineDuel.active && (
        <TitleOverlay
          selectedScenario={hud.scenario}
          bestScores={bestScores}
          parkourPbMs={parkourPbMs}
          onSelectScenario={handleSelectScenarioFromTitle}
          onStart={handleStartFromTitle}
          onOpenSettings={() => setTitleSettingsOpen(true)}
        />
      )}

      {/* Pre-Start Settings & Graphics Modal */}
      {hud.phase === 'title' && titleSettingsOpen && (
        <MenuModal
          mode="title-settings"
          currentScenario={hud.scenario}
          activeMusicTrack={hud.activeMusicTrack}
          bestScores={bestScores}
          parkourPbMs={parkourPbMs}
          crosshair={crosshair}
          settings={settings}
          graphics={graphics}
          onUpdateCrosshair={handleUpdateCrosshair}
          onUpdateSettings={handleUpdateSettings}
          onUpdateGraphics={handleUpdateGraphics}
          onSelectScenario={handleSelectScenarioFromTitle}
          onResume={() => setTitleSettingsOpen(false)}
          onRestart={handleStartFromTitle}
          onReturnToTitle={() => setTitleSettingsOpen(false)}
        />
      )}

      {/* Active Playing HUD (unblurred crisp UI overlay above VHS canvas) */}
      {hud.phase === 'playing' && (
        <PlayingHud
          hud={hud}
          crosshair={crosshair}
          muted={settings.muted}
          vhsEnabled={graphics.vhsEnabled}
          isFullscreen={isFullscreen}
          onToggleMute={handleToggleMute}
          onToggleVhs={handleToggleVhs}
          onToggleFullscreen={handleToggleFullscreen}
          onRestart={handleRestart}
          onPause={() => engineRef.current?.setPhase('paused')}
          onSelectWeapon={handleSelectWeapon}
          onRequestLock={handleRequestLock}
        />
      )}

      {/* Isolated Online 1v1 Duel Lobby, Countdown, Round Banner & Match Summary Overlay */}
      {hud.onlineDuel.active && hud.phase !== 'paused' && (
        <OnlineDuelOverlay
          duel={hud.onlineDuel}
          settings={settings}
          activeMusicTrack={hud.activeMusicTrack}
          initialJoinCode={initialJoinCode}
          onHost={handleHostOnlineDuel}
          onJoin={handleJoinOnlineDuel}
          onChangeRoundsToWin={handleChangeDuelRounds}
          onStartMatch={handleStartDuelMatch}
          onRematch={handleRematchDuel}
          onReturnToMenu={handleLeaveDuelToMenu}
          onUpdateSettings={handleUpdateSettings}
        />
      )}

      {/* Pause & Configuration Modal */}
      {hud.phase === 'paused' && (
        <MenuModal
          mode="pause"
          currentScenario={hud.scenario}
          activeMusicTrack={hud.activeMusicTrack}
          bestScores={bestScores}
          parkourPbMs={parkourPbMs}
          crosshair={crosshair}
          settings={settings}
          graphics={graphics}
          onUpdateCrosshair={handleUpdateCrosshair}
          onUpdateSettings={handleUpdateSettings}
          onUpdateGraphics={handleUpdateGraphics}
          onSelectScenario={handleSelectScenarioInPause}
          onResume={handleResume}
          onRestart={handleRestart}
          onReturnToTitle={handleReturnToTitle}
        />
      )}

      {/* End-of-Run Results Modal */}
      {hud.phase === 'gameover' && (
        <ResultsModal
          hud={hud}
          onPlayAgain={handleRestart}
          onOpenScenarios={() => engineRef.current?.setPhase('paused')}
          onReturnToTitle={handleReturnToTitle}
        />
      )}
    </main>
  );
}

