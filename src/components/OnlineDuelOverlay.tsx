import { useEffect, useState } from 'react';
import { Check, Copy, Link2, Music, Radio, Shield, Swords, Volume2, VolumeX, Wifi } from 'lucide-react';
import {
  MUSIC_TRACKS,
  MUSIC_TRACK_MAP,
  type MusicTrackId,
  type MusicTrackSelection,
} from '../game/breakcoreMusic';
import type { OnlineDuelHudSnapshot, RoundsToWinOption, SettingsConfig } from '../game/types';

interface OnlineDuelOverlayProps {
  duel: OnlineDuelHudSnapshot;
  settings: SettingsConfig;
  activeMusicTrack: MusicTrackId;
  initialJoinCode?: string;
  onHost: (roundsToWin: RoundsToWinOption, name: string) => void;
  onJoin: (roomCode: string, name: string, customHost?: string) => void;
  onChangeRoundsToWin: (roundsToWin: RoundsToWinOption) => void;
  onStartMatch: () => void;
  onRematch: () => void;
  onReturnToMenu: () => void;
  onUpdateSettings: (next: SettingsConfig) => void;
}

const ROUNDS_OPTIONS: RoundsToWinOption[] = [5, 7, 10];

export function OnlineDuelOverlay({
  duel,
  settings,
  activeMusicTrack,
  initialJoinCode = '',
  onHost,
  onJoin,
  onChangeRoundsToWin,
  onStartMatch,
  onRematch,
  onReturnToMenu,
  onUpdateSettings,
}: OnlineDuelOverlayProps) {
  const [callsign, setCallsign] = useState('OPERATOR');
  const [hostRounds, setHostRounds] = useState<RoundsToWinOption>(5);
  const [joinCode, setJoinCode] = useState(initialJoinCode);
  const [customHost, setCustomHost] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (initialJoinCode) {
      setJoinCode(initialJoinCode.toUpperCase());
    }
  }, [initialJoinCode]);

  const handleCopyCode = () => {
    if (!duel.roomCode) return;
    navigator.clipboard?.writeText(duel.roomCode).catch(() => {});
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleCopyInviteLink = () => {
    if (!duel.roomCode) return;
    const url = `${window.location.origin}${window.location.pathname}?join=${encodeURIComponent(duel.roomCode)}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1800);
  };

  const activeTrackMeta = MUSIC_TRACK_MAP[activeMusicTrack];

  const renderSoundtrackBar = () => (
    <div className="bg-[#11141a]/95 border border-white/12 px-4 py-3 flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Music className="w-3.5 h-3.5 text-[#00e5ff]" />
          <span className="font-display text-xs uppercase tracking-wider text-white font-semibold">
            Soundtrack · {activeTrackMeta.title} ({activeTrackMeta.bpm} BPM)
          </span>
        </div>
        <button
          type="button"
          onClick={() => onUpdateSettings({ ...settings, musicEnabled: !settings.musicEnabled })}
          className={`px-2.5 py-1 text-[11px] font-mono-num uppercase border cursor-pointer ${
            settings.musicEnabled && !settings.muted
              ? 'bg-[#1c232d] border-[#00e5ff] text-[#00e5ff]'
              : 'bg-[#15181e] border-white/15 text-[#9aa3af]'
          }`}
        >
          {settings.musicEnabled && !settings.muted ? 'Music ON' : 'Music OFF'}
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5" role="radiogroup" aria-label="Lobby soundtrack">
        {(
          [
            { id: 'auto-shuffle' as MusicTrackSelection, label: 'Auto-Shuffle', sub: 'Context Mix' },
            ...MUSIC_TRACKS.map((t) => ({ id: t.id as MusicTrackSelection, label: t.title, sub: `${t.bpm} BPM` })),
          ] as const
        ).map((item) => {
          const selected = settings.musicTrack === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={selected}
              data-testid={`lobby-track-${item.id}`}
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  musicTrack: item.id,
                  musicEnabled: true,
                })
              }
              className={`px-2.5 py-2 border text-left transition-colors cursor-pointer ${
                selected
                  ? 'bg-[#202632] border-[#ff5a1f] text-white'
                  : 'bg-[#151921] border-white/10 text-[#b8c0ca] hover:border-white/25'
              }`}
            >
              <div className="font-display text-[11px] font-semibold uppercase tracking-wide truncate">
                {item.label}
              </div>
              <div className="font-mono-num text-[10px] text-[#9aa3af]">{item.sub}</div>
            </button>
          );
        })}
      </div>

      <label className="flex items-center gap-3 text-xs text-[#cbd2da]">
        {settings.musicEnabled && !settings.muted ? (
          <Volume2 className="w-3.5 h-3.5 text-[#ff5a1f] shrink-0" />
        ) : (
          <VolumeX className="w-3.5 h-3.5 text-[#9aa3af] shrink-0" />
        )}
        <span className="text-[11px] uppercase tracking-wider text-[#9aa3af] whitespace-nowrap">
          Music Vol
        </span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          data-testid="lobby-music-volume"
          value={settings.musicVolume}
          onChange={(e) =>
            onUpdateSettings({
              ...settings,
              musicVolume: Number(e.target.value),
              musicEnabled: Number(e.target.value) > 0,
            })
          }
          className="kineta-range flex-1"
        />
        <span className="font-mono-num text-xs text-white w-10 text-right">
          {!settings.musicEnabled || settings.muted ? 'OFF' : `${Math.round(settings.musicVolume * 100)}%`}
        </span>
      </label>
    </div>
  );

  // 1. Live 3-Second Round Countdown Overlay
  if (duel.phase === 'countdown') {
    return (
      <div className="fixed inset-0 z-20 pointer-events-none flex flex-col items-center justify-center">
        <div className="bg-[#11141a]/92 border-2 border-[#ff5a1f] px-10 py-6 text-center">
          <div className="font-mono-num text-xs uppercase tracking-widest text-[#00e5ff]">
            Megastructure Complex · Round {duel.roundNumber} · First to {duel.roundsToWin}
          </div>
          <div
            className="font-display font-bold text-7xl text-white leading-none my-2"
            data-testid="duel-countdown-num"
          >
            {Math.max(1, duel.countdownSec)}
          </div>
          <div className="font-mono-num text-xs text-[#cbd2da]">
            {duel.hostName} {duel.hostScore} — {duel.clientScore} {duel.clientName}
          </div>
        </div>
      </div>
    );
  }

  // 2. Active Duel: no blocking overlay (PlayingHud renders live scoreboard + HP)
  if (duel.phase === 'active') {
    return null;
  }

  // 3. Brief Round-Win Banner
  if (duel.phase === 'round_end') {
    const isPositive = duel.roundBannerText === 'ROUND SECURED';
    return (
      <div className="fixed inset-0 z-20 pointer-events-none flex items-center justify-center">
        <div
          className={`bg-[#11141a]/94 border-2 px-10 py-5 text-center ${
            isPositive ? 'border-[#22ff7a]' : 'border-[#ff3b5c]'
          }`}
        >
          <div
            className={`font-display font-bold text-4xl uppercase tracking-wider ${
              isPositive ? 'text-[#22ff7a]' : 'text-[#ff3b5c]'
            }`}
          >
            {duel.roundBannerText}
          </div>
          <div className="font-mono-num text-xs text-[#cbd2da] mt-1.5 uppercase tracking-wider">
            {duel.roundBannerSub}
          </div>
          <div className="font-mono-num font-bold text-2xl text-white mt-2">
            {duel.hostScore} — {duel.clientScore}
          </div>
        </div>
      </div>
    );
  }

  // 4. Final Match Summary Modal (with instant Rematch & Return to Menu)
  if (duel.phase === 'match_end') {
    const iWon = duel.matchWinner === duel.role;
    const isHost = duel.role === 'host';
    return (
      <div
        className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#0d1014]/84"
        role="dialog"
        aria-modal="true"
        aria-label="Online 1v1 match summary"
      >
        <div className="w-full max-w-lg bg-[#151921] border border-white/15 p-6 flex flex-col gap-5">
          <div className="border-b border-white/12 pb-4 flex items-center justify-between">
            <div>
              <div className="font-mono-num text-[11px] uppercase tracking-widest text-[#9aa3af]">
                Megastructure Complex · Match Complete
              </div>
              <h2
                className={`font-display font-bold text-4xl uppercase tracking-wider mt-1 ${
                  iWon ? 'text-[#22ff7a]' : 'text-[#ff3b5c]'
                }`}
              >
                {iWon ? 'Victory' : 'Defeat'}
              </h2>
            </div>
            <div className="text-right font-mono-num">
              <div className="text-[11px] text-[#9aa3af] uppercase">Final Score</div>
              <div className="text-3xl font-bold text-white">
                {duel.hostScore} — {duel.clientScore}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 bg-[#11141a] border border-[#ff5a1f]/40">
              <div className="text-[#ff5a1f] font-mono-num text-[10px] uppercase">Host · Sector Amber</div>
              <div className="font-display font-bold text-base text-white mt-0.5">{duel.hostName}</div>
              <div className="font-mono-num text-xl font-bold text-white mt-1">{duel.hostScore} RDS</div>
            </div>
            <div className="p-3 bg-[#11141a] border border-[#00e5ff]/40">
              <div className="text-[#00e5ff] font-mono-num text-[10px] uppercase">Client · Sector Cyan</div>
              <div className="font-display font-bold text-base text-white mt-0.5">{duel.clientName}</div>
              <div className="font-mono-num text-xl font-bold text-white mt-1">{duel.clientScore} RDS</div>
            </div>
          </div>

          <div className="flex items-center gap-3 pt-1">
            {isHost ? (
              <button
                type="button"
                data-testid="duel-rematch-btn"
                disabled={!duel.clientConnected}
                onClick={onRematch}
                className="flex-1 px-5 py-3 bg-[#ff5a1f] hover:bg-[#ff6d38] disabled:opacity-40 text-[#111317] font-display font-bold text-sm uppercase tracking-wider cursor-pointer"
              >
                Instant Rematch
              </button>
            ) : (
              <div className="flex-1 px-4 py-3 bg-[#11141a] border border-white/12 text-center font-mono-num text-xs text-[#cbd2da]">
                Waiting for Host to launch Rematch...
              </div>
            )}
            <button
              type="button"
              data-testid="duel-return-menu-btn"
              onClick={onReturnToMenu}
              className="px-5 py-3 bg-[#202632] hover:bg-[#2a3242] border border-white/15 text-white font-display font-semibold text-sm uppercase tracking-wider cursor-pointer"
            >
              Return to Menu
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 5. Pre-Match Lobby (Host Waiting Room / Connected 2-Player Ready Screen)
  if (duel.phase === 'lobby') {
    const isHost = duel.role === 'host';
    const readyToStart = isHost && duel.hostConnected && duel.clientConnected;
    return (
      <div
        className="fixed inset-0 z-25 flex items-center justify-center p-4 bg-[#0d1014]/72"
        role="dialog"
        aria-modal="true"
        aria-label="Online 1v1 lobby"
      >
        <div className="w-full max-w-2xl bg-[#141820]/96 border border-white/18 p-4 flex flex-col gap-2.5 max-h-[96vh] overflow-y-auto">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/12 pb-2.5">
            <div>
              <div className="flex items-center gap-2 text-[#00e5ff] font-mono-num text-[11px] uppercase tracking-widest">
                <Radio className="w-3.5 h-3.5" />
                <span>Online 1v1 Listen-Server · Megastructure Complex (124m)</span>
              </div>
              <h2 className="font-display font-bold text-xl text-white uppercase tracking-wider mt-0.5">
                {isHost ? 'Host Duel Lobby' : 'Connected to Duel Lobby'}
              </h2>
            </div>

            <div className="flex items-center gap-2 font-mono-num text-xs bg-[#101319] border border-white/12 px-3 py-1.5">
              <Wifi className="w-3.5 h-3.5 text-[#22ff7a]" />
              <span className="text-[#9aa3af]">PING</span>
              <span className="text-white font-bold" data-testid="duel-live-ping">
                {duel.pingMs > 0 ? `${duel.pingMs} ms` : '-- ms'}
              </span>
            </div>
          </div>

          {/* Room Code + Copy Invite Link */}
          <div className="bg-[#101319] border border-[#ff5a1f]/45 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-mono-num text-[10px] uppercase tracking-widest text-[#9aa3af]">
                Room Code / Session ID
              </div>
              <div
                className="font-mono-num font-bold text-2xl tracking-[0.22em] text-[#ff5a1f]"
                data-testid="duel-room-code"
              >
                {duel.roomCode || 'CREATING...'}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyCode}
                className="px-3 py-1.5 bg-[#1c222d] hover:bg-[#262e3d] border border-white/15 text-xs font-mono-num text-white flex items-center gap-1.5 cursor-pointer"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5 text-[#22ff7a]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCode ? 'Copied Code' : 'Copy Code'}</span>
              </button>
              <button
                type="button"
                onClick={handleCopyInviteLink}
                className="px-3 py-1.5 bg-[#1c222d] hover:bg-[#262e3d] border border-white/15 text-xs font-mono-num text-[#00e5ff] flex items-center gap-1.5 cursor-pointer"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-[#22ff7a]" /> : <Link2 className="w-3.5 h-3.5" />}
                <span>{copiedLink ? 'Copied URL' : 'Copy Join URL'}</span>
              </button>
            </div>
          </div>

          {/* Connection Status Cards (P1 Host vs P2 Client) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="px-3.5 py-2.5 bg-[#11141a] border border-[#ff5a1f]/40 flex items-center justify-between">
              <div>
                <div className="font-mono-num text-[10px] uppercase tracking-wider text-[#ff5a1f]">
                  Player 1 · Host (Amber)
                </div>
                <div className="font-display font-bold text-base text-white">{duel.hostName}</div>
              </div>
              <span className="font-mono-num text-[11px] uppercase px-2 py-0.5 bg-[#22ff7a]/15 border border-[#22ff7a]/50 text-[#22ff7a]">
                {duel.hostConnected ? 'READY' : 'OFFLINE'}
              </span>
            </div>

            <div className="px-3.5 py-2.5 bg-[#11141a] border border-[#00e5ff]/40 flex items-center justify-between">
              <div>
                <div className="font-mono-num text-[10px] uppercase tracking-wider text-[#00e5ff]">
                  Player 2 · Client (Cyan)
                </div>
                <div className="font-display font-bold text-base text-white">{duel.clientName}</div>
              </div>
              <span
                data-testid="duel-client-status"
                className={`font-mono-num text-[11px] uppercase px-2 py-0.5 border ${
                  duel.clientConnected
                    ? 'bg-[#22ff7a]/15 border-[#22ff7a]/50 text-[#22ff7a]'
                    : 'bg-[#ffd02f]/10 border-[#ffd02f]/40 text-[#ffd02f]'
                }`}
              >
                {duel.clientConnected ? 'CONNECTED' : 'WAITING'}
              </span>
            </div>
          </div>

          {/* Rounds to Win Selector */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 bg-[#11141a] border border-white/10 px-4 py-2.5">
            <div>
              <div className="font-display text-sm font-semibold uppercase tracking-wide text-white">
                Rounds to Win
              </div>
              <div className="text-xs text-[#9aa3af]">
                Swaps opposite distant Megastructure spawns every round.
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {ROUNDS_OPTIONS.map((opt) => {
                const active = duel.roundsToWin === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    disabled={!isHost}
                    data-testid={`rounds-opt-${opt}`}
                    onClick={() => onChangeRoundsToWin(opt)}
                    className={`px-3 py-1.5 font-mono-num text-xs font-bold border transition-colors ${
                      active
                        ? 'bg-[#ff5a1f] border-[#ff5a1f] text-[#111317]'
                        : 'bg-[#171b24] border-white/15 text-[#cbd2da] hover:border-white/35'
                    } ${isHost ? 'cursor-pointer' : 'opacity-80 cursor-default'}`}
                  >
                    First to {opt}
                  </button>
                );
              })}
            </div>
          </div>

          {renderSoundtrackBar()}

          {duel.errorMessage && (
            <div className="px-4 py-2 bg-[#ff3b5c]/15 border border-[#ff3b5c]/60 text-xs font-mono-num text-[#ff8aa0]">
              {duel.errorMessage}
            </div>
          )}

          {/* Action Bar */}
          <div className="flex items-center justify-between gap-3 pt-0.5">
            <button
              type="button"
              data-testid="duel-leave-btn"
              onClick={onReturnToMenu}
              className="px-4 py-2.5 bg-[#1b2029] hover:bg-[#242b37] border border-white/15 text-xs font-display font-semibold uppercase tracking-wider text-[#cbd2da] cursor-pointer"
            >
              Leave Lobby & Unload Arena
            </button>
            {isHost ? (
              <button
                type="button"
                data-testid="duel-start-match-btn"
                disabled={!readyToStart}
                onClick={onStartMatch}
                className="px-6 py-2.5 bg-[#ff5a1f] hover:bg-[#ff6d38] disabled:bg-[#2a2f3a] disabled:text-[#788292] text-[#111317] font-display font-bold text-sm uppercase tracking-wider flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed"
              >
                <Swords className="w-4 h-4" />
                <span>{readyToStart ? 'Start 1v1 Match' : 'Waiting for Player 2...'}</span>
              </button>
            ) : (
              <div className="px-4 py-2.5 bg-[#11141a] border border-[#00e5ff]/40 font-mono-num text-xs text-[#00e5ff]">
                Connected · Waiting for Host to start...
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 6. Entry Menu: Host Lobby OR Join Lobby (with Megastructure Complex flyover behind!)
  return (
    <div
      className="fixed inset-0 z-25 flex items-center justify-center p-4 bg-[#0d1014]/68"
      role="dialog"
      aria-modal="true"
      aria-label="Online 1v1 Duel setup"
    >
      <div className="w-full max-w-2xl bg-[#141820]/95 border border-white/18 p-6 flex flex-col gap-5 max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 border-b border-white/12 pb-4">
          <div>
            <div className="font-mono-num text-[11px] uppercase tracking-widest text-[#00e5ff]">
              Dedicated Online Arena · 124m × 124m × 42m Vertical Complex
            </div>
            <h2 className="font-display font-bold text-2xl text-white uppercase tracking-wider mt-0.5">
              Online 1v1 Duel · Megastructure Complex
            </h2>
          </div>
          <button
            type="button"
            data-testid="duel-back-title-btn"
            onClick={onReturnToMenu}
            className="px-3.5 py-1.5 bg-[#1d222c] hover:bg-[#272e3b] border border-white/15 text-xs font-mono-num text-[#cbd2da] cursor-pointer"
          >
            Back to Title
          </button>
        </div>

        {/* Callsign Bar */}
        <label className="flex items-center justify-between gap-4 bg-[#101319] border border-white/10 px-4 py-2.5">
          <span className="font-mono-num text-xs uppercase tracking-wider text-[#9aa3af]">
            Duelist Callsign
          </span>
          <input
            type="text"
            maxLength={14}
            value={callsign}
            onChange={(e) => setCallsign(e.target.value.toUpperCase())}
            className="bg-[#181d26] border border-white/15 px-3 py-1 font-mono-num text-sm text-white uppercase w-44 focus:outline-none focus:border-[#ff5a1f]"
          />
        </label>

        {/* Split Host / Join Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* HOST CARD */}
          <div className="bg-[#11141a] border border-[#ff5a1f]/40 p-4 flex flex-col justify-between gap-4">
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2 text-[#ff5a1f]">
                <Shield className="w-4 h-4" />
                <span className="font-display font-bold text-base uppercase tracking-wider">
                  Host Lobby (Player 1)
                </span>
              </div>
              <p className="text-xs text-[#9aa3af] leading-relaxed">
                Spin up a Listen-Server session on this host and share the Room Code or invite link with Player 2.
              </p>
              <div className="flex flex-col gap-1.5">
                <span className="font-mono-num text-[10px] uppercase tracking-wider text-[#9aa3af]">
                  Rounds to Win
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {ROUNDS_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setHostRounds(opt)}
                      className={`py-1.5 font-mono-num text-xs font-bold border cursor-pointer ${
                        hostRounds === opt
                          ? 'bg-[#ff5a1f] border-[#ff5a1f] text-[#111317]'
                          : 'bg-[#171c25] border-white/12 text-[#cbd2da]'
                      }`}
                    >
                      FT {opt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <button
              type="button"
              data-testid="duel-host-btn"
              onClick={() => onHost(hostRounds, callsign || 'HOST P1')}
              className="w-full py-2.5 bg-[#ff5a1f] hover:bg-[#ff6d38] text-[#111317] font-display font-bold text-sm uppercase tracking-wider cursor-pointer"
            >
              Host 1v1 Session
            </button>
          </div>

          {/* JOIN CARD */}
          <div className="bg-[#11141a] border border-[#00e5ff]/40 p-4 flex flex-col justify-between gap-4">
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2 text-[#00e5ff]">
                <Swords className="w-4 h-4" />
                <span className="font-display font-bold text-base uppercase tracking-wider">
                  Join Lobby (Player 2)
                </span>
              </div>
              <label className="flex flex-col gap-1">
                <span className="font-mono-num text-[10px] uppercase tracking-wider text-[#9aa3af]">
                  Room Code
                </span>
                <input
                  type="text"
                  maxLength={8}
                  placeholder="E.G. K7X9M2"
                  data-testid="duel-join-code-input"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  className="bg-[#181d26] border border-white/15 px-3 py-2 font-mono-num text-base tracking-[0.2em] text-white uppercase focus:outline-none focus:border-[#00e5ff]"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-mono-num text-[10px] uppercase tracking-wider text-[#9aa3af]">
                  Optional Custom Server (Blank = Global P2P + Auto)
                </span>
                <input
                  type="text"
                  placeholder="192.168.1.42:3000"
                  value={customHost}
                  onChange={(e) => setCustomHost(e.target.value)}
                  className="bg-[#181d26] border border-white/12 px-3 py-1.5 font-mono-num text-xs text-[#cbd2da] focus:outline-none focus:border-[#00e5ff]"
                />
              </label>
            </div>
            <button
              type="button"
              data-testid="duel-connect-btn"
              disabled={duel.role === 'client' && duel.phase === 'menu' && Boolean(duel.roomCode) && !duel.errorMessage}
              onClick={() => onJoin(joinCode, callsign || 'CLIENT P2', customHost)}
              className="w-full py-2.5 bg-[#00e5ff] hover:bg-[#38efff] disabled:opacity-60 text-[#111317] font-display font-bold text-sm uppercase tracking-wider cursor-pointer"
            >
              {duel.role === 'client' && duel.phase === 'menu' && Boolean(duel.roomCode) && !duel.errorMessage
                ? 'Connecting P2P...'
                : 'Connect to Lobby'}
            </button>
          </div>
        </div>

        {duel.errorMessage && (
          <div className="px-4 py-2.5 bg-[#ff3b5c]/15 border border-[#ff3b5c]/60 text-xs font-mono-num text-[#ff8aa0]">
            {duel.errorMessage}
          </div>
        )}

        {renderSoundtrackBar()}
      </div>
    </div>
  );
}
