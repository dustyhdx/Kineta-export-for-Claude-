import { formatRunTime } from '../game/parkour';
import { SCENARIOS, type ScenarioId } from '../game/types';

interface TitleOverlayProps {
  selectedScenario: ScenarioId;
  bestScores: Record<ScenarioId, number>;
  parkourPbMs: number | null;
  onSelectScenario: (id: ScenarioId) => void;
  onStart: () => void;
  onOpenSettings: () => void;
}

const SCENARIO_ORDER: ScenarioId[] = [
  'strafe-flick',
  'volumetric-tracking',
  'duel-trial',
  'brutalist-run',
  'online-1v1',
];

export function TitleOverlay({
  selectedScenario,
  bestScores,
  parkourPbMs,
  onSelectScenario,
  onStart,
  onOpenSettings,
}: TitleOverlayProps) {
  const activeMeta = SCENARIOS[selectedScenario];

  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between p-5 md:p-8 pointer-events-none">
      {/* Architectural left-third scrim for crisp text legibility while leaving the sunlit 3D arena clear on the right */}
      <div
        className="fixed inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(95deg, rgba(16, 19, 24, 0.88) 0%, rgba(16, 19, 24, 0.72) 34%, rgba(16, 19, 24, 0.08) 56%, rgba(16, 19, 24, 0.0) 100%)',
        }}
      />

      {/* Top-left Asymmetric Brutalist Title Lockup & Scenario Picker */}
      <div className="relative z-10 max-w-md flex flex-col gap-3.5 my-auto pointer-events-auto">
        {/* Custom Inline SVG Architectural Emblem & Title Lockup */}
        <div className="flex flex-col gap-1.5">
          <svg
            viewBox="0 0 360 76"
            className="w-56 md:w-72 h-auto"
            role="img"
            aria-label="KINETA"
          >
            {/* Brutalist Monolith Geometric Mark */}
            <polygon points="0,8 44,8 30,68 0,68" fill="#ff5a1f" />
            <polygon points="18,8 36,8 56,68 38,68" fill="#f2f4f7" />
            <rect x="0" y="64" width="60" height="4" fill="#111317" />
            {/* Angular Display Wordmark */}
            <text
              x="76"
              y="55"
              fill="#f4f6f8"
              fontFamily="'Chakra Petch', sans-serif"
              fontWeight="700"
              fontSize="56"
              letterSpacing="6"
            >
              KINETA
            </text>
            <rect x="78" y="64" width="246" height="2" fill="rgba(255,255,255,0.28)" />
            <rect x="78" y="64" width="76" height="2" fill="#ff5a1f" />
          </svg>
          <p className="text-sm text-[#cbd2da] leading-relaxed max-w-sm">
            Movement is combat, aim is rhythm. Chain Quake air-strafes, downhill slides, wall-runs, and kinetic poles with zero-latency hitscan precision.
          </p>
        </div>

        {/* 4 Playable Scenario Selector */}
        <div className="flex flex-col gap-2" role="radiogroup" aria-label="Select training scenario">
          <span className="text-xs font-medium tracking-wider uppercase text-[#9aa3af]">
            Select Scenario
          </span>
          <div className="flex flex-col gap-1.5">
            {SCENARIO_ORDER.map((id, idx) => {
              const sc = SCENARIOS[id];
              const isSelected = id === selectedScenario;
              const best = bestScores[id] || 0;
              const rightBadge =
                id === 'online-1v1'
                  ? 'HOST / JOIN'
                  : id === 'brutalist-run'
                    ? parkourPbMs !== null
                      ? `PB ${formatRunTime(parkourPbMs)}`
                      : 'TIME TRIAL'
                    : best > 0
                      ? `Best ${best.toLocaleString()}`
                      : `${sc.durationSeconds}s`;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  data-scenario={id}
                  onClick={() => onSelectScenario(id)}
                  className={`w-full text-left px-3.5 py-2 border transition-colors cursor-pointer ${
                    isSelected
                      ? id === 'online-1v1'
                        ? 'bg-[#1a2430] border-[#00e5ff] text-white'
                        : 'bg-[#20252e] border-[#ff5a1f] text-white'
                      : 'bg-[#15181e]/85 border-white/12 text-[#b8c0ca] hover:bg-[#1c2028] hover:border-white/25'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-display font-semibold text-base tracking-wide whitespace-nowrap">
                      0{idx + 1}. {sc.name}
                    </span>
                    <span
                      className={`font-mono-num text-xs whitespace-nowrap ${
                        id === 'online-1v1'
                          ? 'text-[#00e5ff]'
                          : id === 'brutalist-run'
                            ? 'text-[#22ff7a]'
                            : 'text-[#9aa3af]'
                      }`}
                    >
                      {rightBadge}
                    </span>
                  </div>
                  <div className="text-xs text-[#9aa3af] mt-0.5">{sc.subtitle}</div>
                </button>
              );
            })}
          </div>
          <p className="text-xs text-[#b5bec9] leading-snug mt-0.5">{activeMeta.description}</p>
        </div>

        {/* Primary Play CTA + Secondary Settings Action */}
        <div className="flex items-center gap-3 pt-0.5">
          <button
            type="button"
            data-start="true"
            onClick={onStart}
            className={`flex-1 px-5 py-2.5 font-display font-bold text-base tracking-wider uppercase transition-colors cursor-pointer whitespace-nowrap ${
              selectedScenario === 'online-1v1'
                ? 'bg-[#00e5ff] hover:bg-[#38efff] active:bg-[#00c8e0] text-[#111317]'
                : 'bg-[#ff5a1f] hover:bg-[#ff6d38] active:bg-[#e54b14] text-[#111317]'
            }`}
          >
            {selectedScenario === 'online-1v1' ? 'Open Online 1v1 Lobby' : `Play ${activeMeta.name}`}
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="px-4 py-2.5 bg-[#1b1f26] hover:bg-[#252b35] border border-white/15 text-[#e6ebf0] text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            Settings & Graphics
          </button>
        </div>
      </div>

      {/* Bottom Safe-Margin Single Flat Borderless Control Hint */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 text-xs text-[#c2cad4] font-mono-num">
        <span>
          WASD Move · Space Jump · Shift Dash · C/Ctrl Slide · Q/E Lean · Space/E Speed Pole · V Clean Mode · R Reset · P Menu
        </span>
      </div>
    </div>
  );
}

