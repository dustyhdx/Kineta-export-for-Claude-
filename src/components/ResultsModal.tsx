import { PARKOUR_CHECKPOINTS, formatRunTime, formatSplitDelta } from '../game/parkour';
import { SCENARIOS, type HudSnapshot } from '../game/types';

interface ResultsModalProps {
  hud: HudSnapshot;
  onPlayAgain: () => void;
  onOpenScenarios: () => void;
  onReturnToTitle: () => void;
}

export function ResultsModal({
  hud,
  onPlayAgain,
  onOpenScenarios,
  onReturnToTitle,
}: ResultsModalProps) {
  const sc = SCENARIOS[hud.scenario];
  const isParkour = hud.scenario === 'brutalist-run';

  if (isParkour) {
    const pk = hud.parkour;
    return (
      <div
        className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#0d1014]/86"
        role="dialog"
        aria-modal="true"
        aria-label="Brutalist Run results summary"
      >
        <div className="w-full max-w-xl bg-[#161920] border border-white/15 p-7 flex flex-col gap-6">
          <div className="flex items-baseline justify-between gap-4 border-b border-white/12 pb-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs uppercase tracking-wider text-[#9aa3af]">{sc.name}</span>
                {pk.isNewRecord && (
                  <span className="px-2 py-0.5 bg-[#22ff7a] text-[#0d1014] font-display font-bold text-[10px] uppercase tracking-wider">
                    NEW RECORD
                  </span>
                )}
              </div>
              <h2 className="font-display font-bold text-3xl uppercase tracking-wide mt-1 text-white">
                Course Cleared
              </h2>
            </div>
            <div className="text-right">
              <div className="text-xs uppercase tracking-wider text-[#9aa3af]">Final Time</div>
              <div className="font-mono-num font-bold text-3xl text-[#22ff7a]">
                {formatRunTime(pk.elapsedMs)}
              </div>
              <div className="font-mono-num text-xs text-[#9aa3af]">
                PB {pk.pbMs !== null ? formatRunTime(pk.pbMs) : '--:--.---'}
              </div>
            </div>
          </div>

          {/* Speed & Mode Telemetry */}
          <div className="grid grid-cols-3 gap-4">
            <div className="bg-[#111419] border border-white/10 p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-[#9aa3af]">Peak Speed</div>
              <div className="font-mono-num font-bold text-2xl text-[#00f0ff] mt-1">
                {hud.peakSpeed.toFixed(1)}
              </div>
              <div className="font-mono-num text-xs text-[#9aa3af]">m/s</div>
            </div>
            <div className="bg-[#111419] border border-white/10 p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-[#9aa3af]">Avg Speed</div>
              <div className="font-mono-num font-bold text-2xl text-white mt-1">
                {pk.avgSpeed.toFixed(1)}
              </div>
              <div className="font-mono-num text-xs text-[#9aa3af]">m/s</div>
            </div>
            <div className="bg-[#111419] border border-white/10 p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-[#9aa3af]">Run Mode</div>
              <div className="font-display font-bold text-lg text-[#ff5a1f] mt-1.5 uppercase">
                {pk.practiceMode ? 'Practice' : 'Official'}
              </div>
              <div className="font-mono-num text-[11px] text-[#9aa3af]">
                {pk.hasPbGhost ? 'VHS Ghost Saved' : 'Ghost Ready'}
              </div>
            </div>
          </div>

          {/* Checkpoint Split Breakdown */}
          <div className="bg-[#111419] border border-white/10 p-4 flex flex-col gap-2">
            <div className="text-[11px] uppercase tracking-wider text-[#9aa3af]">Section Splits</div>
            <div className="grid grid-cols-2 gap-2 max-h-52 overflow-y-auto pr-1">
              {PARKOUR_CHECKPOINTS.map((cp, idx) => {
                const split = pk.splitsMs[idx];
                const pbSplit = pk.pbSplitsMs[idx];
                const delta =
                  typeof split === 'number' && typeof pbSplit === 'number' && !pk.isNewRecord
                    ? split - pbSplit
                    : null;
                return (
                  <div
                    key={cp.id}
                    className="flex items-center justify-between px-3 py-1.5 bg-[#161a22] border border-white/8 text-xs font-mono-num"
                  >
                    <span className="text-[#9aa3af]">{cp.label}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-white font-semibold">
                        {typeof split === 'number' ? formatRunTime(split) : '--:--.---'}
                      </span>
                      {delta !== null && (
                        <span className={delta <= 0 ? 'text-[#22ff7a]' : 'text-[#ff3b2f]'}>
                          {formatSplitDelta(delta)}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onReturnToTitle}
                className="px-4 py-2.5 text-xs font-medium text-[#cbd2da] hover:text-white border border-white/15 cursor-pointer"
              >
                Title Screen
              </button>
              <button
                type="button"
                onClick={onOpenScenarios}
                className="px-4 py-2.5 text-xs font-medium text-white bg-[#232933] hover:bg-[#2d3542] border border-white/15 cursor-pointer"
              >
                Switch Scenario
              </button>
            </div>
            <button
              type="button"
              data-start="true"
              onClick={onPlayAgain}
              className="px-6 py-2.5 bg-[#ff5a1f] hover:bg-[#ff6d38] text-[#111317] font-display font-bold text-sm uppercase tracking-wider cursor-pointer"
            >
              Run Again [R]
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isDefeat = hud.outcome === 'defeat';
  const headline =
    hud.outcome === 'victory'
      ? 'Duel Trial Cleared'
      : isDefeat
        ? 'Integrity Depleted'
        : 'Scenario Complete';
  const headshotPct = hud.shotsHit > 0 ? Math.round((hud.headshots / hud.shotsHit) * 100) : 0;

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#0d1014]/86"
      role="dialog"
      aria-modal="true"
      aria-label="Scenario results summary"
    >
      <div className="w-full max-w-xl bg-[#161920] border border-white/15 p-7 flex flex-col gap-6">
        <div className="flex items-baseline justify-between gap-4 border-b border-white/12 pb-4">
          <div>
            <div className="text-xs uppercase tracking-wider text-[#9aa3af]">{sc.name}</div>
            <h2
              className={`font-display font-bold text-3xl uppercase tracking-wide mt-1 ${
                isDefeat ? 'text-[#ff3b1f]' : 'text-white'
              }`}
            >
              {headline}
            </h2>
          </div>
          <div className="text-right">
            <div className="text-xs uppercase tracking-wider text-[#9aa3af]">Final Score</div>
            <div className="font-mono-num font-bold text-3xl text-[#ff5a1f]">
              {hud.score.toLocaleString()}
            </div>
            <div className="font-mono-num text-xs text-[#9aa3af]">
              Best {hud.bestScore.toLocaleString()}
            </div>
          </div>
        </div>

        {/* KovaaK's Post-Run Metrics Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          <div className="bg-[#111419] border border-white/10 p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-[#9aa3af]">Accuracy</div>
            <div className="font-mono-num font-bold text-2xl text-white mt-1">
              {Math.round(hud.accuracy)}%
            </div>
            <div className="font-mono-num text-xs text-[#9aa3af]">
              {hud.shotsHit} / {hud.shotsFired} hits
            </div>
          </div>

          <div className="bg-[#111419] border border-white/10 p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-[#9aa3af]">Crit / Headshot</div>
            <div className="font-mono-num font-bold text-2xl text-[#ffd02f] mt-1">
              {headshotPct}%
            </div>
            <div className="font-mono-num text-xs text-[#9aa3af]">{hud.headshots} criticals</div>
          </div>

          <div className="bg-[#111419] border border-white/10 p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-[#9aa3af]">
              {hud.scenario === 'duel-trial' ? 'Eliminations' : 'Targets Shattered'}
            </div>
            <div className="font-mono-num font-bold text-2xl text-[#00f0ff] mt-1">{hud.kills}</div>
            <div className="font-mono-num text-xs text-[#9aa3af]">{Math.round(hud.kpm)} KPM</div>
          </div>

          <div className="bg-[#111419] border border-white/10 p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-[#9aa3af]">Average TTK</div>
            <div className="font-mono-num font-bold text-2xl text-white mt-1">
              {hud.avgTtkMs > 0 ? `${Math.round(hud.avgTtkMs)}ms` : '--'}
            </div>
          </div>

          <div className="bg-[#111419] border border-white/10 p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-[#9aa3af]">Peak Speed</div>
            <div className="font-mono-num font-bold text-2xl text-[#00f0ff] mt-1">
              {hud.peakSpeed.toFixed(1)}
            </div>
            <div className="font-mono-num text-xs text-[#9aa3af]">m/s</div>
          </div>

          <div className="bg-[#111419] border border-white/10 p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-[#9aa3af]">Best Streak</div>
            <div className="font-mono-num font-bold text-2xl text-white mt-1">x{hud.combo}</div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onReturnToTitle}
              className="px-4 py-2.5 text-xs font-medium text-[#cbd2da] hover:text-white border border-white/15 cursor-pointer"
            >
              Title Screen
            </button>
            <button
              type="button"
              onClick={onOpenScenarios}
              className="px-4 py-2.5 text-xs font-medium text-white bg-[#232933] hover:bg-[#2d3542] border border-white/15 cursor-pointer"
            >
              Switch Scenario
            </button>
          </div>
          <button
            type="button"
            data-start="true"
            onClick={onPlayAgain}
            className="px-6 py-2.5 bg-[#ff5a1f] hover:bg-[#ff6d38] text-[#111317] font-display font-bold text-sm uppercase tracking-wider cursor-pointer"
          >
            {isDefeat ? 'Try Again [R]' : 'Play Again [R]'}
          </button>
        </div>
      </div>
    </div>
  );
}

