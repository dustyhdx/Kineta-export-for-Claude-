import { Film, Maximize2, Minimize2, Pause, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { CrosshairSvg } from './CrosshairSvg';
import { WEAPON_LIST } from '../game/weapons';
import { formatRunTime, formatSplitDelta } from '../game/parkour';
import { SCENARIOS, type CrosshairConfig, type HudSnapshot, type WeaponId } from '../game/types';

interface PlayingHudProps {
  hud: HudSnapshot;
  crosshair: CrosshairConfig;
  muted: boolean;
  vhsEnabled: boolean;
  isFullscreen: boolean;
  onToggleMute: () => void;
  onToggleVhs: () => void;
  onToggleFullscreen: () => void;
  onRestart: () => void;
  onPause: () => void;
  onSelectWeapon: (weapon: WeaponId) => void;
  onRequestLock: () => void;
}

export function PlayingHud({
  hud,
  crosshair,
  muted,
  vhsEnabled,
  isFullscreen,
  onToggleMute,
  onToggleVhs,
  onToggleFullscreen,
  onRestart,
  onPause,
  onSelectWeapon,
  onRequestLock,
}: PlayingHudProps) {
  const scenarioMeta = SCENARIOS[hud.scenario];
  const isParkour = hud.unarmed && hud.parkour.active;
  const isOnlineDuel = hud.scenario === 'online-1v1' && hud.onlineDuel.active;
  const speedRatio = Math.max(0, Math.min(1, (hud.speed - 15) / 14));
  const timerFormatted = hud.timeRemaining.toFixed(1);
  const accuracyFormatted = Math.round(hud.accuracy);
  const speedFormatted = hud.speed.toFixed(1);
  const peakFormatted = hud.peakSpeed.toFixed(1);
  const lastSplit = hud.parkour.lastSplit;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none select-none overflow-hidden">
      {/* Screen-Edge Wind / Speed Lines when velocity > 15 m/s */}
      {speedRatio > 0.02 && (
        <svg
          className="fixed inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 1000 600"
          preserveAspectRatio="none"
          style={{ opacity: speedRatio * 0.55 }}
          aria-hidden="true"
        >
          <g stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round">
            <line x1="0" y1="70" x2="115" y2="115" />
            <line x1="0" y1="210" x2="88" y2="230" />
            <line x1="0" y1="390" x2="88" y2="370" />
            <line x1="0" y1="530" x2="115" y2="485" />
            <line x1="1000" y1="70" x2="885" y2="115" />
            <line x1="1000" y1="210" x2="912" y2="230" />
            <line x1="1000" y1="390" x2="912" y2="370" />
            <line x1="1000" y1="530" x2="885" y2="485" />
            <line x1="210" y1="0" x2="255" y2="65" />
            <line x1="790" y1="0" x2="745" y2="65" />
            <line x1="210" y1="600" x2="255" y2="535" />
            <line x1="790" y1="600" x2="745" y2="535" />
          </g>
        </svg>
      )}

      {/* Damage Vignette Flash in Duel Trial (hidden in unarmed parkour) */}
      {!isParkour && hud.damageFlash > 0.02 && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            opacity: hud.damageFlash,
            boxShadow: 'inset 0 0 110px 28px rgba(255, 42, 24, 0.72)',
          }}
        />
      )}

      {/* Exact Center Reticle (2px minimal dot for Brutalist Run, full KovaaK Crosshair for combat) */}
      <div
        className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
        data-testid="crosshair-container"
      >
        {isParkour ? (
          <div
            data-testid="parkour-center-dot"
            className="w-[2px] h-[2px] bg-white"
            style={{ boxShadow: '0 0 0 1px rgba(0, 0, 0, 0.9)' }}
          />
        ) : (
          <CrosshairSvg
            config={crosshair}
            dynamicSpreadPx={hud.dynamicSpreadPx}
            hitmarker={hud.hitmarker}
          />
        )}
      </div>

      {/* Kinetic Speed Pole Slingshot Prompt (just below center reticle when in range) */}
      {hud.nearPole && (
        <div className="fixed left-1/2 top-[58%] -translate-x-1/2 px-3 py-1 bg-[#14181f]/90 border border-[#00e5ff] text-[#00f0ff] font-display text-xs tracking-wider uppercase">
          Aim + Press Space or E to Slingshot (Look Up to Climb)
        </div>
      )}

      {/* Top-Left: Compact Combat Telemetry (hidden in unarmed parkour so VCR REC OSD breathes cleanly) */}
      {!isParkour && (
        <div
          className="fixed top-4 left-5 flex flex-col gap-1.5 bg-[#12151a]/82 px-4 py-2.5 border border-white/12"
          data-testid="hud-metrics"
        >
          <div className="text-[11px] font-medium tracking-wider uppercase text-[#9aa3af]">
            {scenarioMeta.name}
          </div>
          <div className="flex items-baseline gap-5">
            <div className="flex flex-col">
              <span className="text-[10px] uppercase tracking-wider text-[#9aa3af]">Accuracy</span>
              <span className="font-mono-num font-bold text-lg text-[#f4f6f8] leading-tight">
                {accuracyFormatted}%
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] uppercase tracking-wider text-[#9aa3af]">KPM</span>
              <span className="font-mono-num font-bold text-lg text-[#f4f6f8] leading-tight">
                {Math.round(hud.kpm)}
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] uppercase tracking-wider text-[#9aa3af]">Avg TTK</span>
              <span className="font-mono-num font-bold text-lg text-[#f4f6f8] leading-tight">
                {hud.avgTtkMs > 0 ? `${Math.round(hud.avgTtkMs)}ms` : '--'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Top-Center: Dedicated Parkour Millisecond Timer + Splits OR Combat Scoreboard */}
      {isParkour ? (
        <div
          className="fixed top-4 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5"
          data-testid="hud-parkour-timer"
        >
          <div className="flex items-center gap-5 bg-[#12151a]/88 px-6 py-2 border border-white/15">
            <div className="flex flex-col items-center">
              <span className="text-[10px] uppercase tracking-wider text-[#9aa3af]">
                {hud.parkour.runState === 'ready' ? 'Cross Green Gate' : hud.parkour.sectionName}
              </span>
              <span
                className={`font-mono-num font-bold text-3xl leading-none tracking-tight ${
                  hud.parkour.runState === 'ready' ? 'text-[#22ff7a]' : 'text-white'
                }`}
                data-testid="parkour-clock"
              >
                {formatRunTime(hud.parkour.elapsedMs)}
              </span>
            </div>

            <div className="h-8 w-px bg-white/15" />

            <div className="flex flex-col items-center">
              <span className="text-[10px] uppercase tracking-wider text-[#9aa3af]">PB</span>
              <span className="font-mono-num font-semibold text-base text-[#cbd2da] leading-tight">
                {hud.parkour.pbMs !== null ? formatRunTime(hud.parkour.pbMs) : '--:--.---'}
              </span>
            </div>

            <div className="h-8 w-px bg-white/15" />

            <div className="flex flex-col items-center">
              <span className="text-[10px] uppercase tracking-wider text-[#9aa3af]">
                {hud.parkour.practiceMode ? 'Practice' : 'Run Mode'}
              </span>
              <span className="font-mono-num font-bold text-base text-[#00f0ff] leading-tight">
                CP {hud.parkour.currentCheckpoint}/{hud.parkour.totalCheckpoints}
              </span>
            </div>
          </div>

          {/* Live Flashing Checkpoint Split Delta */}
          {lastSplit && (
            <div
              className="flex items-center gap-2.5 bg-[#12151a]/92 px-3.5 py-1 border border-white/15"
              style={{ opacity: lastSplit.intensity }}
              data-testid="parkour-split-delta"
            >
              <span className="font-mono-num text-[11px] uppercase tracking-wider text-[#cbd2da]">
                {lastSplit.label}
              </span>
              <span className="font-mono-num text-xs font-bold text-white">
                {formatRunTime(lastSplit.timeMs)}
              </span>
              {lastSplit.deltaMs !== null && (
                <span
                  className={`font-mono-num text-xs font-bold ${
                    lastSplit.deltaMs <= 0 ? 'text-[#22ff7a]' : 'text-[#ff3b2f]'
                  }`}
                >
                  {formatSplitDelta(lastSplit.deltaMs)}
                </span>
              )}
            </div>
          )}
        </div>
      ) : isOnlineDuel ? (
        <div
          className="fixed top-4 left-1/2 -translate-x-1/2 flex items-center gap-5 bg-[#12151a]/90 px-6 py-2 border border-white/15"
          data-testid="hud-online-duel-scoreboard"
        >
          <div className="flex flex-col items-end">
            <span className="text-[10px] uppercase tracking-wider text-[#ff5a1f] font-mono-num">
              {hud.onlineDuel.hostName}
            </span>
            <span className="font-mono-num font-bold text-2xl text-white leading-none">
              {hud.onlineDuel.hostScore}
            </span>
          </div>

          <div className="h-7 w-px bg-white/15" />

          <div className="flex flex-col items-center">
            <span className="text-[10px] uppercase tracking-wider text-[#9aa3af] font-mono-num">
              RD {hud.onlineDuel.roundNumber} · FT {hud.onlineDuel.roundsToWin}
            </span>
            <span className="font-mono-num text-xs text-[#22ff7a]">
              {hud.onlineDuel.pingMs > 0 ? `${hud.onlineDuel.pingMs} ms` : 'LAN'}
            </span>
          </div>

          <div className="h-7 w-px bg-white/15" />

          <div className="flex flex-col items-start">
            <span className="text-[10px] uppercase tracking-wider text-[#00e5ff] font-mono-num">
              {hud.onlineDuel.clientName}
            </span>
            <span className="font-mono-num font-bold text-2xl text-white leading-none">
              {hud.onlineDuel.clientScore}
            </span>
          </div>
        </div>
      ) : (
        <div
          className="fixed top-4 left-1/2 -translate-x-1/2 flex items-center gap-6 bg-[#12151a]/85 px-6 py-2 border border-white/12"
          data-testid="hud-scoreboard"
        >
          <div className="flex flex-col items-center">
            <span className="text-[10px] uppercase tracking-wider text-[#9aa3af]">Time</span>
            <span
              className={`font-mono-num font-bold text-2xl leading-none ${
                hud.timeRemaining <= 10 ? 'text-[#ff5a1f]' : 'text-white'
              }`}
            >
              {timerFormatted}
            </span>
          </div>

          <div className="h-7 w-px bg-white/15" />

          <div className="flex flex-col items-center">
            <span className="text-[10px] uppercase tracking-wider text-[#9aa3af]">Score</span>
            <span className="font-mono-num font-bold text-2xl text-white leading-none" data-testid="hud-score">
              {hud.score.toLocaleString()}
            </span>
          </div>

          <div className="h-7 w-px bg-white/15" />

          <div className="flex flex-col items-center">
            <span className="text-[10px] uppercase tracking-wider text-[#9aa3af]">
              {hud.scenario === 'duel-trial' ? 'Elims' : 'Targets'}
            </span>
            <span className="font-mono-num font-bold text-2xl text-[#00f0ff] leading-none">
              {hud.scenario === 'duel-trial' ? `${hud.kills}/${hud.duelTargetKills}` : hud.kills}
            </span>
          </div>

          {hud.combo >= 3 && (
            <>
              <div className="h-7 w-px bg-white/15" />
              <div className="flex flex-col items-center">
                <span className="text-[10px] uppercase tracking-wider text-[#ffd02f]">Streak</span>
                <span className="font-mono-num font-bold text-xl text-[#ffd02f] leading-none">
                  x{hud.combo}
                </span>
              </div>
            </>
          )}
        </div>
      )}

      {/* Top-Right: Compact Square Utility Controls (VHS [V], Sound [M], Reset [R], Menu [P]) */}
      <div className="fixed top-4 right-5 flex items-center gap-2 pointer-events-auto">
        {!hud.pointerLocked && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onRequestLock();
            }}
            className="h-10 px-3 bg-[#ff5a1f] hover:bg-[#ff6d38] text-[#111317] font-display font-bold text-xs uppercase tracking-wider cursor-pointer whitespace-nowrap"
          >
            Click Viewport to Lock Aim
          </button>
        )}
        <button
          type="button"
          tabIndex={-1}
          aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen and lock Ctrl+W'}
          title="Fullscreen & Lock Ctrl+W [F]"
          data-testid="toggle-fullscreen-btn"
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleFullscreen();
          }}
          className={`w-10 h-10 flex items-center justify-center border cursor-pointer ${
            isFullscreen
              ? 'bg-[#202630] border-[#22ff7a] text-[#22ff7a]'
              : 'bg-[#12151a]/85 hover:bg-[#222833] border-white/15 text-[#e6ebf0]'
          }`}
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-label={vhsEnabled ? 'Switch to Clean Mode' : 'Enable VHS Mode'}
          title="VHS / Clean Mode [V]"
          data-testid="toggle-vhs-btn"
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleVhs();
          }}
          className={`h-10 px-2.5 flex items-center gap-1.5 border text-xs font-mono-num cursor-pointer ${
            vhsEnabled
              ? 'bg-[#202630] border-[#ff5a1f] text-white'
              : 'bg-[#12151a]/85 hover:bg-[#222833] border-white/15 text-[#9aa3af]'
          }`}
        >
          <Film className="w-3.5 h-3.5" />
          <span>{vhsEnabled ? 'VHS' : 'CLN'}</span>
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-label={muted ? 'Unmute audio' : 'Mute audio'}
          title="Mute [M]"
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleMute();
          }}
          className="w-10 h-10 flex items-center justify-center bg-[#12151a]/85 hover:bg-[#222833] border border-white/15 text-[#e6ebf0] cursor-pointer"
        >
          {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>
        {!isOnlineDuel && (
          <button
            type="button"
            tabIndex={-1}
            aria-label="Instant restart scenario"
            title="Instant Reset [R]"
            onClick={(e) => {
              e.currentTarget.blur();
              onRestart();
            }}
            className="w-10 h-10 flex items-center justify-center bg-[#12151a]/85 hover:bg-[#222833] border border-white/15 text-[#e6ebf0] cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        )}
        <button
          type="button"
          tabIndex={-1}
          aria-label="Open pause and settings menu"
          title="Menu [Esc / P]"
          onClick={(e) => {
            e.currentTarget.blur();
            onPause();
          }}
          className="w-10 h-10 flex items-center justify-center bg-[#12151a]/85 hover:bg-[#222833] border border-white/15 text-[#e6ebf0] cursor-pointer"
        >
          <Pause className="w-4 h-4" />
        </button>
      </div>

      {/* Bottom-Center: Live Movement Speedometer + Peak Speed (in Parkour) + State + Dash Bar */}
      <div
        className="fixed bottom-5 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5"
        data-testid="hud-speedometer"
      >
        <div className="flex items-baseline gap-2.5 bg-[#12151a]/85 px-5 py-2 border border-white/12">
          <span
            className={`font-mono-num font-bold text-3xl leading-none ${
              hud.speed >= 15
                ? 'text-[#00f0ff]'
                : hud.speed >= 10
                  ? 'text-[#ffd02f]'
                  : 'text-white'
            }`}
          >
            {speedFormatted}
          </span>
          <span className="font-mono-num text-xs text-[#9aa3af]">m/s</span>
          <span className="h-4 w-px bg-white/15 mx-1" />
          <span className="font-display font-semibold text-xs tracking-wider uppercase text-[#ff5a1f] min-w-[74px] text-center">
            {hud.movementState}
          </span>
          {isParkour && (
            <>
              <span className="h-4 w-px bg-white/15 mx-1" />
              <span className="font-mono-num text-[11px] text-[#9aa3af] whitespace-nowrap">
                PEAK <span className="text-[#00f0ff] font-bold">{peakFormatted}</span>
              </span>
            </>
          )}
        </div>

        {/* Dash Charge Meter */}
        <div className="w-52 h-1.5 bg-[#12151a]/90 border border-white/12 overflow-hidden">
          <div
            className="h-full transition-transform duration-75 origin-left"
            style={{
              transform: `scaleX(${hud.dashCooldownRatio})`,
              backgroundColor: hud.dashCooldownRatio >= 0.99 ? '#ff5a1f' : '#64748b',
            }}
          />
        </div>
      </div>

      {/* Bottom-Left: Duel HP Bar (when in STRAFTAT 1v1 Duel Trial or Online 1v1 Duel) */}
      {(hud.scenario === 'duel-trial' || isOnlineDuel) && (
        <div className="fixed bottom-5 left-5 bg-[#12151a]/85 px-4 py-2.5 border border-white/12 min-w-[196px]">
          <div className="flex items-baseline justify-between mb-1.5">
            <span className="text-[11px] uppercase tracking-wider text-[#9aa3af]">Integrity</span>
            <span
              className={`font-mono-num font-bold text-xl leading-none ${
                hud.playerHp <= 30 ? 'text-[#ff3b1f]' : 'text-white'
              }`}
            >
              {Math.round(hud.playerHp)}
            </span>
          </div>
          <div className="w-full h-2 bg-white/10 overflow-hidden">
            <div
              className="h-full transition-all duration-150"
              style={{
                width: `${(hud.playerHp / hud.maxPlayerHp) * 100}%`,
                backgroundColor: hud.playerHp <= 30 ? '#ff3b1f' : '#00f0ff',
              }}
            />
          </div>
        </div>
      )}

      {/* Bottom-Right: Compact 3-Weapon Rack (completely hidden in unarmed parkour!) */}
      {!isParkour && (
        <div className="fixed bottom-5 right-5 flex items-center gap-1.5 pointer-events-auto">
          {WEAPON_LIST.map((w) => {
            const active = hud.weapon === w.id;
            return (
              <button
                key={w.id}
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onSelectWeapon(w.id);
                }}
                className={`px-3 py-2 text-left border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#202630] border-[#ff5a1f] text-white'
                    : 'bg-[#12151a]/82 border-white/12 text-[#9aa3af] hover:text-white'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span className="font-mono-num text-[11px] text-[#ff5a1f] font-bold">{w.slot}</span>
                  <span className="font-display font-semibold text-xs tracking-wide whitespace-nowrap">
                    {w.name}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

