interface VhsOsdProps {
  visible: boolean;
  /** Elapsed time in milliseconds synced to the active timer */
  timeMs: number;
  /** Offset top-left REC indicator cleanly below top-left metrics card during combat modes */
  hasTopLeftHud: boolean;
  /** Offset bottom-left timecode cleanly above HP bar during Duel Trial */
  hasBottomLeftHud: boolean;
  /** Hide top-left REC on title screen so title lockup stays completely uncluttered */
  isTitleScreen: boolean;
}

function formatVhsTimecode(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const hours = Math.floor(safe / 3600000);
  const mins = Math.floor((safe % 3600000) / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const frames = Math.floor(((safe % 1000) / 1000) * 30);
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}:${String(frames).padStart(2, '0')}`;
}

/**
 * Clean 1990s Handheld VHS Camcorder OSD Overlay
 * Rendered strictly in the crisp DOM UI layer ABOVE the VHS WebGL shader so text stays razor-sharp.
 */
export function VhsOsd({
  visible,
  timeMs,
  hasTopLeftHud,
  hasBottomLeftHud,
  isTitleScreen,
}: VhsOsdProps) {
  if (!visible) return null;

  const blinkOn = Math.floor(timeMs / 650) % 2 === 0;

  return (
    <div
      className="fixed inset-0 z-[9] pointer-events-none select-none overflow-hidden font-mono-num"
      aria-hidden="true"
      data-testid="vhs-osd"
    >
      {/* Subtle White Corner Viewfinder Brackets */}
      <div className="fixed top-3 left-3 w-5 h-5 border-t-2 border-l-2 border-white/45" />
      <div className="fixed top-3 right-3 w-5 h-5 border-t-2 border-r-2 border-white/45" />
      <div className="fixed bottom-3 left-3 w-5 h-5 border-b-2 border-l-2 border-white/45" />
      <div className="fixed bottom-3 right-3 w-5 h-5 border-b-2 border-r-2 border-white/45" />

      {/* Top-Left: Blinking Red REC + SP Mode (shifted cleanly below metrics when combat HUD is active) */}
      {!isTitleScreen && (
        <div
          className={`fixed left-5 flex items-center gap-3 text-xs tracking-[0.2em] uppercase hud-stroke ${
            hasTopLeftHud ? 'top-[86px]' : 'top-5'
          }`}
        >
          <span className="flex items-center gap-1.5 text-white font-bold">
            <span
              className="inline-block w-2.5 h-2.5 rounded-full bg-[#ff2a1f]"
              style={{ opacity: blinkOn ? 1 : 0.15 }}
            />
            REC
          </span>
          <span className="text-white/85 font-semibold">SP</span>
          <span className="text-white/55 text-[10px]">[V] CLEAN</span>
        </div>
      )}

      {/* Bottom-Left: Live Ticking Timecode + Retro Date Stamp OCT 14 1997 */}
      {!isTitleScreen && (
        <div
          className={`fixed left-5 flex flex-col gap-0.5 text-white/90 hud-stroke tracking-[0.16em] ${
            hasBottomLeftHud ? 'bottom-[104px]' : 'bottom-5'
          }`}
        >
          <div className="text-sm font-bold leading-none">{formatVhsTimecode(timeMs)}</div>
          <div className="text-xs text-white/80 leading-tight">OCT 14 1997</div>
        </div>
      )}
    </div>
  );
}
