import { useState } from 'react';
import { CrosshairSvg } from './CrosshairSvg';
import { computeCmPer360 } from '../game/weapons';
import { formatRunTime } from '../game/parkour';
import {
  LIGHTING_PRESETS,
  applyGraphicsPreset,
  type GraphicsConfig,
  type GraphicsPreset,
  type LightingPresetId,
  type ToneMappingMode,
} from '../game/graphicsConfig';
import {
  DEFAULT_CROSSHAIR,
  SCENARIOS,
  type CrosshairConfig,
  type ScenarioId,
  type SettingsConfig,
} from '../game/types';
import {
  MUSIC_TRACKS,
  MUSIC_TRACK_MAP,
  type MusicTrackId,
  type MusicTrackSelection,
} from '../game/breakcoreMusic';

interface MenuModalProps {
  mode: 'pause' | 'title-settings';
  currentScenario: ScenarioId;
  activeMusicTrack: MusicTrackId;
  bestScores: Record<ScenarioId, number>;
  parkourPbMs: number | null;
  crosshair: CrosshairConfig;
  settings: SettingsConfig;
  graphics: GraphicsConfig;
  onUpdateCrosshair: (next: CrosshairConfig) => void;
  onUpdateSettings: (next: SettingsConfig) => void;
  onUpdateGraphics: (patch: Partial<GraphicsConfig>) => void;
  onSelectScenario: (id: ScenarioId) => void;
  onResume: () => void;
  onRestart: () => void;
  onReturnToTitle: () => void;
}

type TabId = 'scenarios' | 'graphics' | 'crosshair' | 'aim';

const CROSSHAIR_COLORS = ['#00ffd5', '#ffffff', '#ff3b1f', '#ffd02f', '#39ff14', '#ff4fd8'];
const SCENARIO_ORDER: ScenarioId[] = [
  'strafe-flick',
  'volumetric-tracking',
  'duel-trial',
  'brutalist-run',
  'online-1v1',
];
const LIGHTING_ORDER: LightingPresetId[] = ['golden-sun', 'overcast-day', 'lunar-dusk'];
const PRESET_ORDER: { id: GraphicsPreset; label: string; desc: string }[] = [
  { id: 'ultra', label: 'Ultra', desc: 'All volumetric, PBR & HDR passes' },
  { id: 'high', label: 'High', desc: 'Bloom + fog + puddles, no blur' },
  { id: 'low', label: 'Low / Fast', desc: 'Disables heavy GPU passes' },
];

export function MenuModal({
  mode,
  currentScenario,
  activeMusicTrack,
  bestScores,
  parkourPbMs,
  crosshair,
  settings,
  graphics,
  onUpdateCrosshair,
  onUpdateSettings,
  onUpdateGraphics,
  onSelectScenario,
  onResume,
  onRestart,
  onReturnToTitle,
}: MenuModalProps) {
  const [activeTab, setActiveTab] = useState<TabId>(mode === 'title-settings' ? 'graphics' : 'scenarios');
  const cmPer360 = computeCmPer360(settings.sensitivity, settings.dpi);
  const activeTrackMeta = MUSIC_TRACK_MAP[activeMusicTrack];

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#0d1014]/82"
      role="dialog"
      aria-modal="true"
      aria-label="Game menu and configuration"
    >
      <div className="w-full max-w-2xl bg-[#161920] border border-white/15 flex flex-col max-h-[90vh]">
        {/* Header Bar */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/12">
          <h2 className="font-display font-bold text-xl tracking-wider uppercase text-white">
            {mode === 'pause' ? 'Paused · Arena Configuration' : 'Settings & Graphics'}
          </h2>
          <button
            type="button"
            onClick={onResume}
            className="px-3.5 py-1.5 bg-[#ff5a1f] hover:bg-[#ff6d38] text-[#111317] font-display font-bold text-xs uppercase tracking-wider cursor-pointer whitespace-nowrap"
          >
            {mode === 'pause' ? 'Resume' : 'Done'}
          </button>
        </div>

        {/* Clean Segmented Tabs */}
        <div className="flex items-center gap-1 px-6 pt-4 border-b border-white/10 overflow-x-auto" role="tablist">
          {mode === 'pause' && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'scenarios'}
              onClick={() => setActiveTab('scenarios')}
              className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'scenarios'
                  ? 'border-[#ff5a1f] text-white'
                  : 'border-transparent text-[#9aa3af] hover:text-white'
              }`}
            >
              Scenarios
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'graphics'}
            onClick={() => setActiveTab('graphics')}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'graphics'
                ? 'border-[#ff5a1f] text-white'
                : 'border-transparent text-[#9aa3af] hover:text-white'
            }`}
          >
            Graphics & Atmosphere
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'crosshair'}
            onClick={() => setActiveTab('crosshair')}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'crosshair'
                ? 'border-[#ff5a1f] text-white'
                : 'border-transparent text-[#9aa3af] hover:text-white'
            }`}
          >
            Crosshair
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'aim'}
            onClick={() => setActiveTab('aim')}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'aim'
                ? 'border-[#ff5a1f] text-white'
                : 'border-transparent text-[#9aa3af] hover:text-white'
            }`}
          >
            Aim, FOV & Audio
          </button>
        </div>

        {/* Tab Body */}
        <div className="p-6 overflow-y-auto flex-1">
          {activeTab === 'graphics' && (
            <div className="flex flex-col gap-5">
              {/* Quality Preset Selector */}
              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium tracking-wider uppercase text-[#9aa3af]">
                  Render Quality Preset
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {PRESET_ORDER.map((item) => {
                    const active = graphics.preset === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onUpdateGraphics(applyGraphicsPreset(graphics, item.id))}
                        className={`text-left px-3.5 py-2.5 border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#212732] border-[#ff5a1f] text-white'
                            : 'bg-[#12151b] border-white/10 text-[#cbd2da] hover:border-white/25'
                        }`}
                      >
                        <div className="font-display font-semibold text-sm uppercase tracking-wide">
                          {item.label}
                        </div>
                        <div className="text-[11px] text-[#9aa3af] mt-0.5">{item.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Physically-Based Lighting & Kelvin Atmosphere */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-medium tracking-wider uppercase text-[#9aa3af]">
                    Physical Lighting (Lux / Kelvin)
                  </span>
                  <div className="flex flex-col gap-1.5">
                    {LIGHTING_ORDER.map((id) => {
                      const lp = LIGHTING_PRESETS[id];
                      const active = graphics.lightingMode === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onUpdateGraphics({ lightingMode: id })}
                          className={`flex items-center justify-between px-3 py-2 border text-xs transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#212732] border-[#ff5a1f] text-white'
                              : 'bg-[#12151b] border-white/10 text-[#cbd2da] hover:border-white/25'
                          }`}
                        >
                          <span className="font-medium">{lp.label}</span>
                          <span className="font-mono-num text-[11px] text-[#9aa3af]">
                            {(lp.sunLux / 1000).toFixed(0)}k lx
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* HDR Tone Mapping */}
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-medium tracking-wider uppercase text-[#9aa3af]">
                    HDR Tone Mapping
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {(['AgX', 'ACES'] as ToneMappingMode[]).map((tm) => {
                      const active = graphics.toneMapping === tm;
                      return (
                        <button
                          key={tm}
                          type="button"
                          onClick={() => onUpdateGraphics({ toneMapping: tm })}
                          className={`px-3 py-2.5 border text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#212732] border-[#ff5a1f] text-white'
                              : 'bg-[#12151b] border-white/10 text-[#cbd2da] hover:border-white/25'
                          }`}
                        >
                          <div className="font-display font-semibold text-sm">{tm === 'ACES' ? 'ACES Filmic' : 'AgX'}</div>
                          <div className="text-[11px] text-[#9aa3af] mt-0.5">
                            {tm === 'AgX' ? 'Natural highlight roll-off' : 'High-contrast cinema curve'}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-[#9aa3af] leading-relaxed mt-1">
                    Disable individual passes below to maximize frame pacing on integrated or low-end GPUs.
                  </p>
                </div>
              </div>

              {/* Per-Pass GPU Feature Toggles */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 pt-2 border-t border-white/10">
                <label className="flex items-center justify-between text-xs text-[#cbd2da] cursor-pointer py-1">
                  <span>Volumetric Fog & Mie God Rays</span>
                  <input
                    type="checkbox"
                    checked={graphics.volumetricFog}
                    onChange={(e) => onUpdateGraphics({ volumetricFog: e.target.checked })}
                    className="accent-[#ff5a1f] w-4 h-4 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-[#cbd2da] cursor-pointer py-1">
                  <span>Restrained HDR Lens Bloom</span>
                  <input
                    type="checkbox"
                    checked={graphics.bloom}
                    onChange={(e) => onUpdateGraphics({ bloom: e.target.checked })}
                    className="accent-[#ff5a1f] w-4 h-4 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-[#cbd2da] cursor-pointer py-1">
                  <span>Wet Puddles & Planar Reflections</span>
                  <input
                    type="checkbox"
                    checked={graphics.wetReflections}
                    onChange={(e) => onUpdateGraphics({ wetReflections: e.target.checked })}
                    className="accent-[#ff5a1f] w-4 h-4 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-[#cbd2da] cursor-pointer py-1">
                  <span>Per-Object & Speed Motion Blur</span>
                  <input
                    type="checkbox"
                    checked={graphics.motionBlur}
                    onChange={(e) => onUpdateGraphics({ motionBlur: e.target.checked })}
                    className="accent-[#ff5a1f] w-4 h-4 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-[#cbd2da] cursor-pointer py-1">
                  <span>Crevice Ambient Occlusion</span>
                  <input
                    type="checkbox"
                    checked={graphics.ambientOcclusion}
                    onChange={(e) => onUpdateGraphics({ ambientOcclusion: e.target.checked })}
                    className="accent-[#ff5a1f] w-4 h-4 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-[#cbd2da] cursor-pointer py-1">
                  <span>GPU Rain, Dust, Smoke & Embers</span>
                  <input
                    type="checkbox"
                    checked={graphics.gpuParticles}
                    onChange={(e) => onUpdateGraphics({ gpuParticles: e.target.checked })}
                    className="accent-[#ff5a1f] w-4 h-4 cursor-pointer"
                  />
                </label>
              </div>

              {/* 1990s VHS Camcorder Visual & Audio Pipeline */}
              <div className="flex flex-col gap-3 pt-4 border-t border-white/12">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium tracking-wider uppercase text-[#ff5a1f]">
                    VHS Camcorder Pipeline (World Layer Only)
                  </span>
                  <span className="font-mono-num text-[11px] text-[#9aa3af]">Hotkey [V] Clean Mode</span>
                </div>

                <label className="flex flex-col gap-1.5 text-xs text-[#cbd2da]">
                  <span className="flex justify-between">
                    <span>Deep-Fried VHS Intensity (Edge Crunch, Chroma Bleed, Scanlines & Grain)</span>
                    <span className="font-mono-num text-white">
                      {graphics.vhsEnabled ? `${Math.round(graphics.vhsIntensity * 100)}%` : 'CLEAN MODE'}
                    </span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    data-testid="vhs-intensity-slider"
                    value={Math.round(graphics.vhsIntensity * 100)}
                    onChange={(e) =>
                      onUpdateGraphics({
                        vhsIntensity: Number(e.target.value) / 100,
                        vhsEnabled: Number(e.target.value) > 0,
                      })
                    }
                    className="kineta-range"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
                  <label className="flex items-center justify-between text-xs text-[#cbd2da] cursor-pointer py-1">
                    <span>VHS Camcorder Shader [V]</span>
                    <input
                      type="checkbox"
                      checked={graphics.vhsEnabled}
                      onChange={(e) => onUpdateGraphics({ vhsEnabled: e.target.checked })}
                      className="accent-[#ff5a1f] w-4 h-4 cursor-pointer"
                    />
                  </label>
                  <label className="flex items-center justify-between text-xs text-[#cbd2da] cursor-pointer py-1">
                    <span>VCR OSD (REC / Timecode / Date)</span>
                    <input
                      type="checkbox"
                      checked={graphics.vhsOsdEnabled}
                      onChange={(e) => onUpdateGraphics({ vhsOsdEnabled: e.target.checked })}
                      className="accent-[#ff5a1f] w-4 h-4 cursor-pointer"
                    />
                  </label>
                  <label className="flex items-center justify-between text-xs text-[#cbd2da] cursor-pointer py-1">
                    <span>540p Viewport Downsampling</span>
                    <input
                      type="checkbox"
                      checked={graphics.vhsDownsample}
                      onChange={(e) => onUpdateGraphics({ vhsDownsample: e.target.checked })}
                      className="accent-[#ff5a1f] w-4 h-4 cursor-pointer"
                    />
                  </label>
                  <label className="flex items-center justify-between text-xs text-[#cbd2da] cursor-pointer py-1">
                    <span>Lo-Fi Tape Audio Filter</span>
                    <input
                      type="checkbox"
                      checked={graphics.vhsAudioFilter}
                      onChange={(e) => onUpdateGraphics({ vhsAudioFilter: e.target.checked })}
                      className="accent-[#ff5a1f] w-4 h-4 cursor-pointer"
                    />
                  </label>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'scenarios' && mode === 'pause' && (
            <div className="flex flex-col gap-3">
              {SCENARIO_ORDER.map((id, idx) => {
                const sc = SCENARIOS[id];
                const isCurrent = id === currentScenario;
                const badge = isCurrent
                  ? 'Active Scenario'
                  : id === 'online-1v1'
                    ? 'Online Lobby'
                    : id === 'brutalist-run'
                      ? parkourPbMs !== null
                        ? `PB ${formatRunTime(parkourPbMs)}`
                        : 'Time Trial'
                      : bestScores[id] > 0
                        ? `Best ${bestScores[id].toLocaleString()}`
                        : `${sc.durationSeconds}s`;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onSelectScenario(id)}
                    className={`w-full text-left p-4 border transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-[#212732] border-[#ff5a1f] text-white'
                        : 'bg-[#12151b] border-white/10 text-[#cbd2da] hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-4">
                      <span className="font-display font-semibold text-base tracking-wide">
                        0{idx + 1}. {sc.name}
                      </span>
                      <span className="font-mono-num text-xs text-[#9aa3af]">{badge}</span>
                    </div>
                    <div className="text-xs text-[#9aa3af] mt-1">{sc.description}</div>
                  </button>
                );
              })}

              {/* Brutalist Run Parkour Mode Options */}
              <div className="mt-2 p-4 bg-[#111419] border border-white/10 flex flex-col gap-2.5">
                <span className="text-xs font-medium tracking-wider uppercase text-[#22ff7a]">
                  Brutalist Run Options
                </span>
                <label className="flex items-center justify-between text-xs text-[#cbd2da] cursor-pointer">
                  <span>Practice Mode (Void fall respawns at last checkpoint)</span>
                  <input
                    type="checkbox"
                    checked={settings.parkourPracticeMode}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, parkourPracticeMode: e.target.checked })
                    }
                    className="accent-[#ff5a1f] w-4 h-4 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-[#cbd2da] cursor-pointer">
                  <span>Show Wireframe VHS Ghost (PB Replay)</span>
                  <input
                    type="checkbox"
                    checked={settings.parkourGhostEnabled}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, parkourGhostEnabled: e.target.checked })
                    }
                    className="accent-[#ff5a1f] w-4 h-4 cursor-pointer"
                  />
                </label>
              </div>
            </div>
          )}

          {activeTab === 'crosshair' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
              {/* Live Split Concrete/Dark Crosshair Preview */}
              <div className="flex flex-col gap-3">
                <div className="relative h-48 border border-white/12 overflow-hidden flex items-center justify-center">
                  <div className="absolute inset-y-0 left-0 w-1/2 bg-[#20242c]" />
                  <div className="absolute inset-y-0 right-0 w-1/2 bg-[#c5ccd3]" />
                  <div className="relative z-10">
                    <CrosshairSvg config={crosshair} size={112} />
                  </div>
                </div>

                {/* Color Swatches */}
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#9aa3af]">Reticle Color</span>
                  <div className="flex items-center gap-2">
                    {CROSSHAIR_COLORS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Set crosshair color ${hex}`}
                        onClick={() => onUpdateCrosshair({ ...crosshair, color: hex })}
                        className={`w-6 h-6 border cursor-pointer ${
                          crosshair.color === hex ? 'border-white scale-110' : 'border-black/50'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onUpdateCrosshair(DEFAULT_CROSSHAIR)}
                  className="self-start text-xs text-[#9aa3af] hover:text-white underline cursor-pointer mt-1"
                >
                  Reset Default Crosshair
                </button>
              </div>

              {/* Crosshair Controls */}
              <div className="flex flex-col gap-4">
                <label className="flex flex-col gap-1.5 text-xs text-[#cbd2da]">
                  <span className="flex justify-between">
                    <span>Center Gap</span>
                    <span className="font-mono-num text-white">{crosshair.gap} px</span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={18}
                    step={1}
                    value={crosshair.gap}
                    onChange={(e) => onUpdateCrosshair({ ...crosshair, gap: Number(e.target.value) })}
                    className="kineta-range"
                  />
                </label>

                <label className="flex flex-col gap-1.5 text-xs text-[#cbd2da]">
                  <span className="flex justify-between">
                    <span>Line Thickness</span>
                    <span className="font-mono-num text-white">{crosshair.thickness} px</span>
                  </span>
                  <input
                    type="range"
                    min={1}
                    max={6}
                    step={1}
                    value={crosshair.thickness}
                    onChange={(e) => onUpdateCrosshair({ ...crosshair, thickness: Number(e.target.value) })}
                    className="kineta-range"
                  />
                </label>

                <label className="flex flex-col gap-1.5 text-xs text-[#cbd2da]">
                  <span className="flex justify-between">
                    <span>Line Length</span>
                    <span className="font-mono-num text-white">{crosshair.length} px</span>
                  </span>
                  <input
                    type="range"
                    min={2}
                    max={22}
                    step={1}
                    value={crosshair.length}
                    onChange={(e) => onUpdateCrosshair({ ...crosshair, length: Number(e.target.value) })}
                    className="kineta-range"
                  />
                </label>

                <div className="flex flex-col gap-2.5 pt-1">
                  <label className="flex items-center justify-between text-xs text-[#cbd2da] cursor-pointer">
                    <span>Center Dot</span>
                    <input
                      type="checkbox"
                      checked={crosshair.dot}
                      onChange={(e) => onUpdateCrosshair({ ...crosshair, dot: e.target.checked })}
                      className="accent-[#ff5a1f] w-4 h-4 cursor-pointer"
                    />
                  </label>
                  <label className="flex items-center justify-between text-xs text-[#cbd2da] cursor-pointer">
                    <span>Dynamic Movement Expansion</span>
                    <input
                      type="checkbox"
                      checked={crosshair.dynamic}
                      onChange={(e) => onUpdateCrosshair({ ...crosshair, dynamic: e.target.checked })}
                      className="accent-[#ff5a1f] w-4 h-4 cursor-pointer"
                    />
                  </label>
                  <label className="flex items-center justify-between text-xs text-[#cbd2da] cursor-pointer">
                    <span>High-Contrast Outline</span>
                    <input
                      type="checkbox"
                      checked={crosshair.outline}
                      onChange={(e) => onUpdateCrosshair({ ...crosshair, outline: e.target.checked })}
                      className="accent-[#ff5a1f] w-4 h-4 cursor-pointer"
                    />
                  </label>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'aim' && (
            <div className="flex flex-col gap-5">
              <label className="flex flex-col gap-1.5 text-sm text-[#cbd2da]">
                <span className="flex justify-between">
                  <span>Horizontal Field of View (KovaaK Standard)</span>
                  <span className="font-mono-num text-white">{settings.horizontalFov}°</span>
                </span>
                <input
                  type="range"
                  min={90}
                  max={115}
                  step={1}
                  value={settings.horizontalFov}
                  onChange={(e) => onUpdateSettings({ ...settings, horizontalFov: Number(e.target.value) })}
                  className="kineta-range"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-sm text-[#cbd2da]">
                <span className="flex justify-between">
                  <span>Source / Quake Sensitivity (0.022 yaw)</span>
                  <span className="font-mono-num text-white">{settings.sensitivity.toFixed(2)}</span>
                </span>
                <input
                  type="range"
                  min={0.3}
                  max={6.0}
                  step={0.05}
                  value={settings.sensitivity}
                  onChange={(e) => onUpdateSettings({ ...settings, sensitivity: Number(e.target.value) })}
                  className="kineta-range"
                />
              </label>

              <div className="flex items-center justify-between gap-4 py-3 px-4 bg-[#111419] border border-white/10">
                <div className="flex items-center gap-3">
                  <label htmlFor="dpi-select" className="text-xs text-[#9aa3af]">
                    Reference Mouse DPI
                  </label>
                  <select
                    id="dpi-select"
                    value={settings.dpi}
                    onChange={(e) => onUpdateSettings({ ...settings, dpi: Number(e.target.value) })}
                    className="bg-[#1b2029] border border-white/15 px-2.5 py-1 text-xs font-mono-num text-white"
                  >
                    <option value={400}>400 DPI</option>
                    <option value={800}>800 DPI</option>
                    <option value={1600}>1600 DPI</option>
                    <option value={3200}>3200 DPI</option>
                  </select>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-[#9aa3af]">True Turn Distance</div>
                  <div className="font-mono-num font-bold text-base text-[#00f0ff]">
                    {cmPer360.toFixed(1)} cm / 360°
                  </div>
                </div>
              </div>

              <label className="flex items-center justify-between gap-4 py-3 px-4 bg-[#111419] border border-white/10 cursor-pointer">
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs font-medium text-white">
                    Raw Mouse Input (Unadjusted + High-Hz Polling)
                  </span>
                  <span className="text-[11px] text-[#9aa3af]">
                    Bypasses OS mouse acceleration via unadjustedMovement and reads native HID packets.
                  </span>
                </div>
                <input
                  type="checkbox"
                  data-testid="raw-input-toggle"
                  checked={settings.rawInput}
                  onChange={(e) => onUpdateSettings({ ...settings, rawInput: e.target.checked })}
                  className="accent-[#ff5a1f] w-4 h-4 shrink-0 cursor-pointer"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-sm text-[#cbd2da]">
                <span className="flex justify-between">
                  <span>Master Audio Volume</span>
                  <span className="font-mono-num text-white">
                    {settings.muted ? 'Muted' : `${Math.round(settings.volume * 100)}%`}
                  </span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.volume}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, volume: Number(e.target.value), muted: false })
                  }
                  className="kineta-range"
                />
              </label>

              {/* Breakcore & Dreamcore Procedural Soundtrack Controls */}
              <div className="pt-3 border-t border-white/10 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex flex-col">
                    <span className="text-xs uppercase tracking-wider font-medium text-[#ff5a1f]">
                      Breakcore / Dreamcore Soundtrack
                    </span>
                    <span className="font-mono-num text-[11px] text-[#00e5ff]" data-testid="settings-now-playing">
                      Now Playing: {activeTrackMeta.title} ({activeTrackMeta.bpm} BPM · {activeTrackMeta.genre})
                    </span>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-[#cbd2da] cursor-pointer">
                    <span>Enabled</span>
                    <input
                      type="checkbox"
                      checked={settings.musicEnabled}
                      onChange={(e) =>
                        onUpdateSettings({ ...settings, musicEnabled: e.target.checked })
                      }
                      className="accent-[#ff5a1f] w-4 h-4 cursor-pointer"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" role="radiogroup" aria-label="Select soundtrack track">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={settings.musicTrack === 'auto-shuffle'}
                    data-testid="track-opt-auto-shuffle"
                    onClick={() =>
                      onUpdateSettings({
                        ...settings,
                        musicTrack: 'auto-shuffle' as MusicTrackSelection,
                        musicEnabled: true,
                      })
                    }
                    className={`text-left px-3 py-2 border transition-colors cursor-pointer ${
                      settings.musicTrack === 'auto-shuffle'
                        ? 'bg-[#212732] border-[#ff5a1f] text-white'
                        : 'bg-[#12151b] border-white/10 text-[#cbd2da] hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-display font-semibold text-xs uppercase tracking-wide">
                        Auto-Shuffle
                      </span>
                      <span className="font-mono-num text-[10px] text-[#00e5ff]">DYNAMIC</span>
                    </div>
                    <div className="text-[11px] text-[#9aa3af] mt-0.5">
                      Cycles tracks seamlessly; favors Liminal Overpass in lobby/parkour
                    </div>
                  </button>

                  {MUSIC_TRACKS.map((track) => {
                    const selected = settings.musicTrack === track.id;
                    return (
                      <button
                        key={track.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        data-testid={`track-opt-${track.id}`}
                        onClick={() =>
                          onUpdateSettings({
                            ...settings,
                            musicTrack: track.id,
                            musicEnabled: true,
                          })
                        }
                        className={`text-left px-3 py-2 border transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[#212732] border-[#ff5a1f] text-white'
                            : 'bg-[#12151b] border-white/10 text-[#cbd2da] hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-display font-semibold text-xs uppercase tracking-wide">
                            {track.title}
                          </span>
                          <span className="font-mono-num text-[10px] text-[#9aa3af]">
                            {track.bpm} BPM
                          </span>
                        </div>
                        <div className="text-[11px] text-[#9aa3af] mt-0.5 line-clamp-1">
                          {track.genre} · {track.vibe}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <label className="flex flex-col gap-1.5 text-xs text-[#cbd2da]">
                  <span className="flex justify-between">
                    <span>Music Volume (Muffles softly in Pause / Lobby; Hitmarkers stay dry)</span>
                    <span className="font-mono-num text-white">
                      {!settings.musicEnabled || settings.muted
                        ? 'OFF'
                        : `${Math.round(settings.musicVolume * 100)}%`}
                    </span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    data-testid="settings-music-volume"
                    value={settings.musicVolume}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        musicVolume: Number(e.target.value),
                        musicEnabled: Number(e.target.value) > 0,
                      })
                    }
                    className="kineta-range"
                  />
                </label>
              </div>

              {/* Brutalist Run Speedrun Settings (accessible pre-start too) */}
              <div className="pt-3 border-t border-white/10 flex flex-col gap-2.5">
                <span className="text-xs font-medium tracking-wider uppercase text-[#22ff7a]">
                  Brutalist Run Parkour Mode
                </span>
                <label className="flex items-center justify-between text-xs text-[#cbd2da] cursor-pointer">
                  <span>Practice Mode (Respawn at last checkpoint instead of Start Gate)</span>
                  <input
                    type="checkbox"
                    checked={settings.parkourPracticeMode}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, parkourPracticeMode: e.target.checked })
                    }
                    className="accent-[#ff5a1f] w-4 h-4 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-[#cbd2da] cursor-pointer">
                  <span>Wireframe VHS PB Ghost Runner</span>
                  <input
                    type="checkbox"
                    checked={settings.parkourGhostEnabled}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, parkourGhostEnabled: e.target.checked })
                    }
                    className="accent-[#ff5a1f] w-4 h-4 cursor-pointer"
                  />
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        {mode === 'pause' && (
          <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-white/12 bg-[#12151b]">
            <button
              type="button"
              onClick={onReturnToTitle}
              className="px-4 py-2 text-xs font-medium text-[#cbd2da] hover:text-white border border-white/15 cursor-pointer"
            >
              Title Screen
            </button>
            <div className="flex items-center gap-2.5">
              {currentScenario !== 'online-1v1' && (
                <button
                  type="button"
                  onClick={onRestart}
                  className="px-4 py-2 text-xs font-medium text-white bg-[#232933] hover:bg-[#2d3542] border border-white/15 cursor-pointer"
                >
                  Restart Scenario [R]
                </button>
              )}
              <button
                type="button"
                onClick={onResume}
                className="px-5 py-2 text-xs font-display font-bold uppercase tracking-wider text-[#111317] bg-[#ff5a1f] hover:bg-[#ff6d38] cursor-pointer"
              >
                Resume Play
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
