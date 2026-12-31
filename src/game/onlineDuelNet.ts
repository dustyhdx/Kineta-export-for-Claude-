import Peer, { type DataConnection } from 'peerjs';
import type { HitZone, OnlineDuelRole, RoundsToWinOption, Vec3, WeaponId } from './types';

export interface RemotePoseSnapshot {
  /** Sender monotonic ms (or local arrival ms adjusted cleanly for interpolation) */
  ts: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  capsuleHeight: number;
  leanDir: -1 | 0 | 1;
  isSliding: boolean;
  isWallRunning: boolean;
  wallSide: -1 | 0 | 1;
  weapon: WeaponId;
}

export interface RemoteShotEvent {
  origin: Vec3;
  hitPos: Vec3;
  weapon: WeaponId;
}

export interface RemoteHitEvent {
  zone: HitZone;
  damage: number;
  weapon: WeaponId;
  attackerRole: OnlineDuelRole;
}

export interface RoomStatePayload {
  roomCode: string;
  hostConnected: boolean;
  clientConnected: boolean;
  hostName: string;
  clientName: string;
  roundsToWin: RoundsToWinOption;
}

export interface MatchEventPayload {
  action: 'countdown' | 'round_start' | 'round_end' | 'match_end' | 'back_to_lobby';
  roundNumber: number;
  roundsToWin: RoundsToWinOption;
  hostScore: number;
  clientScore: number;
  hostSpawn?: { position: Vec3; yaw: number };
  clientSpawn?: { position: Vec3; yaw: number };
  roundWinner?: 'host' | 'client' | null;
  matchWinner?: 'host' | 'client' | null;
  reason?: string;
}

export interface OnlineDuelNetCallbacks {
  onRoomJoined: (roomCode: string, role: OnlineDuelRole, roundsToWin: RoundsToWinOption) => void;
  onRoomState: (state: RoomStatePayload) => void;
  onRoomError: (message: string) => void;
  onPeerLeft: (role: OnlineDuelRole, reason: string) => void;
  onPose: (pose: RemotePoseSnapshot) => void;
  onShot: (shot: RemoteShotEvent) => void;
  onHit: (hit: RemoteHitEvent) => void;
  onMatchEvent: (ev: MatchEventPayload) => void;
  onPingUpdate: (pingMs: number) => void;
  onConnectionClosed: () => void;
}

export const DUEL_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const DUEL_PEER_PREFIX = 'kineta-duel-v1-';

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export function sanitizeRoomCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

export function generateClientRoomCode(length = 6): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += DUEL_CODE_ALPHABET[Math.floor(Math.random() * DUEL_CODE_ALPHABET.length)];
  }
  return code;
}

export function buildDuelPeerId(roomCode: string): string {
  return `${DUEL_PEER_PREFIX}${sanitizeRoomCode(roomCode)}`;
}

function sanitizeDuelCallsign(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9 _-]/g, '').slice(0, 18);
  return cleaned.length > 0 ? cleaned : fallback;
}

/**
 * Shortest-path angular interpolation (radians) so remote player yaw never spins 360 deg across +/-PI.
 */
export function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

/**
 * Compute authoritative hitzone damage (Head = 2.0x, Torso = 1.0x, Limb = 0.85x).
 */
export function computeDuelZoneDamage(baseDamage: number, zone: HitZone): number {
  if (zone === 'head') return Math.round(baseDamage * 2.0);
  if (zone === 'limb') return Math.round(baseDamage * 0.85);
  return Math.round(baseDamage);
}

/**
 * Ring-buffer Snapshot Interpolator for high-speed 20-60Hz multiplayer movement.
 * Renders the remote opponent smoothly ~85ms behind real time with bounded velocity
 * dead-reckoning (max 90ms) when a packet arrives slightly late — zero rubber-banding!
 */
export class SnapshotInterpolator {
  private buffer: RemotePoseSnapshot[] = [];
  private readonly maxBuffer = 24;
  private readonly interpDelayMs: number;
  private readonly maxExtrapMs: number;

  constructor(interpDelayMs = 85, maxExtrapMs = 90) {
    this.interpDelayMs = interpDelayMs;
    this.maxExtrapMs = maxExtrapMs;
  }

  public clear(): void {
    this.buffer.length = 0;
  }

  public push(snap: RemotePoseSnapshot): void {
    const len = this.buffer.length;
    if (len > 0 && snap.ts <= this.buffer[len - 1].ts) {
      // Ensure strictly monotonic timestamps when packets arrive in same tick
      snap = { ...snap, ts: this.buffer[len - 1].ts + 1 };
    }
    this.buffer.push(snap);
    if (this.buffer.length > this.maxBuffer) {
      this.buffer.shift();
    }
  }

  public hasData(): boolean {
    return this.buffer.length > 0;
  }

  public sample(nowMs: number): RemotePoseSnapshot | null {
    const len = this.buffer.length;
    if (len === 0) return null;
    if (len === 1) return this.buffer[0];

    const renderTs = nowMs - this.interpDelayMs;

    // Older than buffer: clamp to oldest snapshot
    if (renderTs <= this.buffer[0].ts) {
      return this.buffer[0];
    }

    // Newer than newest snapshot: smooth bounded velocity dead-reckoning
    const latest = this.buffer[len - 1];
    if (renderTs >= latest.ts) {
      const extrapSec = Math.min(renderTs - latest.ts, this.maxExtrapMs) / 1000;
      return {
        ...latest,
        x: latest.x + latest.vx * extrapSec,
        y: latest.y + latest.vy * extrapSec,
        z: latest.z + latest.vz * extrapSec,
      };
    }

    // Find bracketing snapshots [a, b] where a.ts <= renderTs <= b.ts
    for (let i = len - 2; i >= 0; i--) {
      const a = this.buffer[i];
      const b = this.buffer[i + 1];
      if (renderTs >= a.ts && renderTs <= b.ts) {
        const span = Math.max(1, b.ts - a.ts);
        const t = Math.max(0, Math.min(1, (renderTs - a.ts) / span));
        return {
          ts: renderTs,
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          z: a.z + (b.z - a.z) * t,
          vx: a.vx + (b.vx - a.vx) * t,
          vy: a.vy + (b.vy - a.vy) * t,
          vz: a.vz + (b.vz - a.vz) * t,
          yaw: lerpAngle(a.yaw, b.yaw, t),
          pitch: a.pitch + (b.pitch - a.pitch) * t,
          capsuleHeight: a.capsuleHeight + (b.capsuleHeight - a.capsuleHeight) * t,
          leanDir: t < 0.5 ? a.leanDir : b.leanDir,
          isSliding: t < 0.5 ? a.isSliding : b.isSliding,
          isWallRunning: t < 0.5 ? a.isWallRunning : b.isWallRunning,
          wallSide: t < 0.5 ? a.wallSide : b.wallSide,
          weapon: b.weapon,
        };
      }
    }

    return latest;
  }
}

/**
 * Resolve the WebSocket URL for the KINETA Duel server (same-origin /ws/duel or optional LAN host).
 */
export function buildDuelWsUrl(customHost?: string): string {
  const trimmed = customHost?.trim() ?? '';
  if (trimmed.length > 0) {
    if (trimmed.startsWith('ws://') || trimmed.startsWith('wss://')) {
      return trimmed.includes('/ws/duel') ? trimmed : `${trimmed.replace(/\/$/, '')}/ws/duel`;
    }
    const proto = typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'wss' : 'ws';
    return `${proto}://${trimmed.replace(/\/$/, '')}/ws/duel`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${window.location.host}/ws/duel`;
}

type ActiveTransport = 'none' | 'ws' | 'p2p';

/**
 * Dual-Transport Listen-Server / Host-Client for Online 1v1 Duel:
 * - Global WebRTC P2P DataChannels via PeerJS (works seamlessly across different URLs,
 *   dev vs shared preview links, multiple cloud instances, and standalone desktop builds!)
 * - Automatic Same-Server WebSocket (/ws/duel) fallback for LAN or strict NAT firewalls.
 * Both transports share the exact same 6-character Room Code and race cleanly on join.
 */
export class OnlineDuelClient {
  private ws: WebSocket | null = null;
  private peer: Peer | null = null;
  private p2pConn: DataConnection | null = null;

  private activeTransport: ActiveTransport = 'none';
  private role: OnlineDuelRole | null = null;
  private roomCode = '';
  private hostName = 'HOST P1';
  private clientName = 'WAITING...';
  private roundsToWin: RoundsToWinOption = 5;
  private hostJoinedNotified = false;
  private wsClientConnected = false;

  private callbacks: OnlineDuelNetCallbacks;
  private pingTimer: number | null = null;
  private joinTimeoutTimer: number | null = null;
  private sessionToken = 0;
  private closedByUser = false;

  constructor(callbacks: OnlineDuelNetCallbacks) {
    this.callbacks = callbacks;
  }

  public isConnected(): boolean {
    if (this.activeTransport === 'p2p') {
      return Boolean(this.p2pConn && this.p2pConn.open);
    }
    if (this.activeTransport === 'ws') {
      return Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
    }
    return Boolean(
      (this.peer && !this.peer.destroyed && this.peer.open) ||
        (this.ws && this.ws.readyState === WebSocket.OPEN)
    );
  }

  public hostLobby(roundsToWin: RoundsToWinOption, name = 'HOST P1'): void {
    this.disconnect();
    this.closedByUser = false;
    const token = ++this.sessionToken;

    const code = generateClientRoomCode(6);
    this.role = 'host';
    this.roomCode = code;
    this.hostName = sanitizeDuelCallsign(name, 'HOST P1');
    this.clientName = 'WAITING...';
    this.roundsToWin = roundsToWin;
    this.hostJoinedNotified = false;
    this.wsClientConnected = false;
    this.activeTransport = 'none';

    let p2pDead = false;
    let wsDead = false;

    const notifyHostReady = () => {
      if (this.sessionToken !== token || this.hostJoinedNotified) return;
      this.hostJoinedNotified = true;
      this.callbacks.onRoomJoined(this.roomCode, 'host', this.roundsToWin);
      this.callbacks.onRoomState({
        roomCode: this.roomCode,
        hostConnected: true,
        clientConnected: false,
        hostName: this.hostName,
        clientName: this.clientName,
        roundsToWin: this.roundsToWin,
      });
    };

    const failIfBothDead = (reason: string) => {
      if (this.sessionToken !== token || this.closedByUser) return;
      if (p2pDead && wsDead && !this.hostJoinedNotified) {
        this.callbacks.onRoomError(reason);
      }
    };

    // 1. Global PeerJS WebRTC Listen-Server (connects across dev/shared URLs & the internet!)
    try {
      const peer = new Peer(buildDuelPeerId(code), {
        debug: 0,
        config: { iceServers: DEFAULT_ICE_SERVERS },
      });
      this.peer = peer;

      peer.on('open', () => {
        if (this.sessionToken !== token || this.peer !== peer) return;
        notifyHostReady();
      });

      peer.on('connection', (conn) => {
        if (this.sessionToken !== token || this.peer !== peer) {
          conn.close();
          return;
        }
        // Reject second challenger if lobby is already 2/2
        if ((this.p2pConn && this.p2pConn.open) || this.wsClientConnected) {
          conn.on('open', () => {
            this.sendP2pRaw(conn, {
              type: 'room:error',
              message: `Room "${this.roomCode}" is already full (2/2 players).`,
            });
            window.setTimeout(() => conn.close(), 150);
          });
          return;
        }

        this.p2pConn = conn;
        conn.on('data', (raw) => {
          if (this.sessionToken !== token || this.p2pConn !== conn) return;
          const msg = this.parseIncoming(raw);
          if (!msg) return;

          if (msg.type === 'p2p:hello') {
            this.activeTransport = 'p2p';
            this.clientName = sanitizeDuelCallsign(msg.name, 'CLIENT P2');
            this.sendP2pRaw(conn, {
              type: 'room:joined',
              roomCode: this.roomCode,
              role: 'client',
              roundsToWin: this.roundsToWin,
            });
            const statePayload: RoomStatePayload = {
              roomCode: this.roomCode,
              hostConnected: true,
              clientConnected: true,
              hostName: this.hostName,
              clientName: this.clientName,
              roundsToWin: this.roundsToWin,
            };
            this.sendP2pRaw(conn, { type: 'room:state', ...statePayload });
            this.callbacks.onRoomState(statePayload);
            this.startPingLoop();
            return;
          }

          if (msg.type === 'room:leave') {
            this.handleP2pClientDisconnect(token, conn, 'Challenger left the lobby');
            return;
          }

          this.handleProtocolMessage(msg, 'p2p', conn);
        });

        conn.on('close', () => {
          this.handleP2pClientDisconnect(token, conn, 'Challenger disconnected');
        });

        conn.on('error', () => {
          this.handleP2pClientDisconnect(token, conn, 'Challenger connection lost');
        });
      });

      peer.on('error', (err) => {
        if (this.sessionToken !== token || this.peer !== peer) return;
        const errType = (err as { type?: string })?.type;
        // If PeerJS signaling failed completely before opening, mark p2pDead
        if (!peer.open || errType === 'unavailable-id' || errType === 'network' || errType === 'server-error') {
          p2pDead = true;
          failIfBothDead('Could not initialize Online 1v1 Host session.');
        }
      });
    } catch {
      p2pDead = true;
    }

    // 2. Same-Server WebSocket Listener (shares exact same room code for zero-NAT local/same-server play)
    this.openHostWebSocket(token, code, roundsToWin, this.hostName, notifyHostReady, () => {
      wsDead = true;
      failIfBothDead('Could not connect to Online 1v1 duel server.');
    });
  }

  public joinLobby(roomCode: string, name = 'CLIENT P2', customHost?: string): void {
    this.disconnect();
    this.closedByUser = false;
    const token = ++this.sessionToken;

    const cleanCode = sanitizeRoomCode(roomCode);
    if (cleanCode.length < 4) {
      this.callbacks.onRoomError('Enter a valid 6-character Room Code.');
      return;
    }

    this.role = 'client';
    this.roomCode = cleanCode;
    this.clientName = sanitizeDuelCallsign(name, 'CLIENT P2');
    this.activeTransport = 'none';

    const trimmedCustomHost = customHost?.trim() ?? '';

    // Explicit custom LAN server address -> connect directly via WebSocket
    if (trimmedCustomHost.length > 0) {
      this.connectClientWsOnly(token, cleanCode, this.clientName, trimmedCustomHost);
      return;
    }

    // Default global mode: race Same-Server WebSocket AND Global WebRTC P2P simultaneously!
    // Whichever finds the Host first wins and cleanly cancels the other.
    let connected = false;
    let wsFailed = false;
    let p2pFailed = false;

    const maybeReportBothFailed = (fallbackMsg?: string) => {
      if (this.sessionToken !== token || this.closedByUser || connected) return;
      if (wsFailed && p2pFailed) {
        this.clearJoinTimeout();
        this.callbacks.onRoomError(
          fallbackMsg ||
            `Room "${cleanCode}" not found or closed. Confirm the code and make sure the Host lobby is still open.`
        );
      }
    };

    this.clearJoinTimeout();
    this.joinTimeoutTimer = window.setTimeout(() => {
      if (this.sessionToken !== token || connected || this.closedByUser) return;
      this.cleanupTransportsOnly();
      this.callbacks.onRoomError(
        `Could not reach Room "${cleanCode}". Confirm the Room Code is exact and the Host lobby is still open.`
      );
    }, 12_000);

    // Attempt A: Same-Server WebSocket (/ws/duel)
    try {
      const ws = new WebSocket(buildDuelWsUrl());
      this.ws = ws;

      ws.onopen = () => {
        if (this.sessionToken !== token || this.ws !== ws || connected) {
          ws.close();
          return;
        }
        this.sendWsRaw(ws, { type: 'room:join', roomCode: cleanCode, name: this.clientName });
      };

      ws.onmessage = (event) => {
        if (this.sessionToken !== token || this.ws !== ws) return;
        const msg = this.parseIncoming(event.data);
        if (!msg) return;

        if (msg.type === 'room:error') {
          if (!connected) {
            wsFailed = true;
            try {
              ws.close();
            } catch {
              // Ignore
            }
            if (this.ws === ws) this.ws = null;
            // Only surface "full" immediately; for "not found", let PeerJS P2P finish!
            const errText = String(msg.message || '');
            if (errText.toLowerCase().includes('already full')) {
              this.clearJoinTimeout();
              this.cleanupP2pOnly();
              this.callbacks.onRoomError(errText);
            } else {
              maybeReportBothFailed();
            }
          }
          return;
        }

        if (msg.type === 'room:joined' && !connected) {
          connected = true;
          this.activeTransport = 'ws';
          this.clearJoinTimeout();
          this.cleanupP2pOnly();
          this.startPingLoop();
        }

        if (this.activeTransport === 'ws') {
          this.handleProtocolMessage(msg, 'ws');
        }
      };

      ws.onerror = () => {
        if (this.sessionToken !== token || this.ws !== ws) return;
        if (!connected) {
          wsFailed = true;
          maybeReportBothFailed();
        }
      };

      ws.onclose = () => {
        if (this.sessionToken !== token || this.ws !== ws) return;
        this.ws = null;
        if (!connected) {
          wsFailed = true;
          maybeReportBothFailed();
        } else if (this.activeTransport === 'ws' && !this.closedByUser) {
          this.stopPingLoop();
          this.callbacks.onConnectionClosed();
        }
      };
    } catch {
      wsFailed = true;
    }

    // Attempt B: Global WebRTC P2P DataChannel via PeerJS (connects across dev/shared URLs & the internet!)
    try {
      const peer = new Peer({
        debug: 0,
        config: { iceServers: DEFAULT_ICE_SERVERS },
      });
      this.peer = peer;

      peer.on('open', () => {
        if (this.sessionToken !== token || this.peer !== peer || connected) {
          peer.destroy();
          return;
        }

        const conn = peer.connect(buildDuelPeerId(cleanCode), {
          reliable: true,
          serialization: 'json',
        });
        this.p2pConn = conn;

        conn.on('open', () => {
          if (this.sessionToken !== token || this.p2pConn !== conn || connected) {
            conn.close();
            return;
          }
          this.sendP2pRaw(conn, { type: 'p2p:hello', name: this.clientName });
        });

        conn.on('data', (raw) => {
          if (this.sessionToken !== token || this.p2pConn !== conn) return;
          const msg = this.parseIncoming(raw);
          if (!msg) return;

          if (msg.type === 'room:error') {
            if (!connected) {
              p2pFailed = true;
              this.clearJoinTimeout();
              this.cleanupTransportsOnly();
              this.callbacks.onRoomError(String(msg.message || 'Room unavailable.'));
            }
            return;
          }

          if (msg.type === 'room:joined' && !connected) {
            connected = true;
            this.activeTransport = 'p2p';
            this.clearJoinTimeout();
            this.cleanupWsOnly();
            this.startPingLoop();
          }

          if (this.activeTransport === 'p2p') {
            this.handleProtocolMessage(msg, 'p2p', conn);
          }
        });

        conn.on('close', () => {
          if (this.sessionToken !== token || this.p2pConn !== conn) return;
          this.p2pConn = null;
          if (!connected) {
            p2pFailed = true;
            maybeReportBothFailed();
          } else if (this.activeTransport === 'p2p' && !this.closedByUser) {
            this.stopPingLoop();
            this.callbacks.onPeerLeft('host', 'Host closed the lobby');
          }
        });

        conn.on('error', () => {
          if (this.sessionToken !== token || this.p2pConn !== conn) return;
          if (!connected) {
            p2pFailed = true;
            maybeReportBothFailed();
          }
        });
      });

      peer.on('error', (err) => {
        if (this.sessionToken !== token || this.peer !== peer) return;
        const errType = (err as { type?: string })?.type;
        if (!connected) {
          p2pFailed = true;
          if (errType === 'peer-unavailable') {
            maybeReportBothFailed(
              `Room "${cleanCode}" not found or closed. Make sure the Host still has the lobby open.`
            );
          } else {
            maybeReportBothFailed();
          }
        }
      });
    } catch {
      p2pFailed = true;
      maybeReportBothFailed();
    }
  }

  public setRoundsToWin(roundsToWin: RoundsToWinOption): void {
    this.roundsToWin = roundsToWin;
    if (this.activeTransport === 'p2p' && this.role === 'host') {
      const statePayload: RoomStatePayload = {
        roomCode: this.roomCode,
        hostConnected: true,
        clientConnected: Boolean(this.p2pConn && this.p2pConn.open),
        hostName: this.hostName,
        clientName: this.clientName,
        roundsToWin,
      };
      this.send({ type: 'room:state', ...statePayload });
      this.callbacks.onRoomState(statePayload);
      return;
    }
    this.send({ type: 'lobby:config', roundsToWin });
    // If host hasn't received P2 yet, update local state cleanly even if WS isn't active
    if (this.role === 'host' && (!this.ws || this.ws.readyState !== WebSocket.OPEN)) {
      this.callbacks.onRoomState({
        roomCode: this.roomCode,
        hostConnected: true,
        clientConnected: false,
        hostName: this.hostName,
        clientName: this.clientName,
        roundsToWin,
      });
    }
  }

  public sendPose(pose: Omit<RemotePoseSnapshot, 'ts'>): void {
    this.send({ type: 'player:pose', ...pose });
  }

  public sendShot(shot: RemoteShotEvent): void {
    this.send({ type: 'combat:shot', ...shot });
  }

  public sendHit(hit: RemoteHitEvent): void {
    this.send({ type: 'combat:hit', ...hit });
  }

  public sendMatchEvent(ev: MatchEventPayload): void {
    if (this.activeTransport === 'p2p') {
      this.send({ type: 'match:event', ...ev });
      // In P2P Listen-Server mode there is no central server to echo match:event back to Host
      if (this.role === 'host') {
        this.callbacks.onMatchEvent(ev);
      }
      return;
    }
    this.send({ type: 'match:event', ...ev });
  }

  public disconnect(): void {
    this.closedByUser = true;
    this.sessionToken++;
    this.clearJoinTimeout();
    this.stopPingLoop();
    this.cleanupTransportsOnly();
    this.activeTransport = 'none';
    this.role = null;
    this.wsClientConnected = false;
    this.hostJoinedNotified = false;
  }

  private openHostWebSocket(
    token: number,
    code: string,
    roundsToWin: RoundsToWinOption,
    hostName: string,
    onReady: () => void,
    onFail: () => void
  ): void {
    let ws: WebSocket;
    try {
      ws = new WebSocket(buildDuelWsUrl());
    } catch {
      onFail();
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      if (this.sessionToken !== token || this.ws !== ws) {
        ws.close();
        return;
      }
      this.sendWsRaw(ws, {
        type: 'host:create',
        roundsToWin,
        name: hostName,
        requestedCode: code,
      });
    };

    ws.onmessage = (event) => {
      if (this.sessionToken !== token || this.ws !== ws) return;
      const msg = this.parseIncoming(event.data);
      if (!msg) return;

      if (msg.type === 'room:joined') {
        onReady();
        return;
      }

      if (msg.type === 'room:state') {
        // Never overwrite an active P2P opponent with WS idle room state
        if (this.activeTransport === 'p2p') return;
        const clientConnected = Boolean(msg.clientConnected);
        this.wsClientConnected = clientConnected;
        if (clientConnected) {
          this.activeTransport = 'ws';
          this.startPingLoop();
        } else if (this.activeTransport === 'ws') {
          this.activeTransport = 'none';
        }
        this.handleProtocolMessage(msg, 'ws');
        return;
      }

      if (msg.type === 'peer:left') {
        if (this.activeTransport === 'p2p') return;
        this.wsClientConnected = false;
        this.activeTransport = 'none';
        this.handleProtocolMessage(msg, 'ws');
        return;
      }

      if (this.activeTransport === 'ws' || msg.type === 'pong') {
        this.handleProtocolMessage(msg, 'ws');
      }
    };

    ws.onerror = () => {
      if (this.sessionToken !== token || this.ws !== ws) return;
      onFail();
    };

    ws.onclose = () => {
      if (this.sessionToken !== token || this.ws !== ws) return;
      this.ws = null;
      if (this.activeTransport === 'ws' && !this.closedByUser) {
        this.stopPingLoop();
        this.wsClientConnected = false;
        this.activeTransport = 'none';
        this.callbacks.onConnectionClosed();
      } else {
        onFail();
      }
    };
  }

  private connectClientWsOnly(
    token: number,
    cleanCode: string,
    clientName: string,
    customHost: string
  ): void {
    let ws: WebSocket;
    try {
      ws = new WebSocket(buildDuelWsUrl(customHost));
    } catch {
      this.callbacks.onRoomError('Unable to open WebSocket connection to custom duel server.');
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      if (this.sessionToken !== token || this.ws !== ws) {
        ws.close();
        return;
      }
      this.activeTransport = 'ws';
      this.sendWsRaw(ws, { type: 'room:join', roomCode: cleanCode, name: clientName });
      this.startPingLoop();
    };

    ws.onmessage = (event) => {
      if (this.sessionToken !== token || this.ws !== ws) return;
      const msg = this.parseIncoming(event.data);
      if (!msg) return;
      this.handleProtocolMessage(msg, 'ws');
    };

    ws.onerror = () => {
      if (this.sessionToken !== token || this.ws !== ws) return;
      this.callbacks.onRoomError('Could not connect to custom Online 1v1 server.');
    };

    ws.onclose = () => {
      if (this.sessionToken !== token || this.ws !== ws) return;
      this.ws = null;
      this.stopPingLoop();
      if (!this.closedByUser) {
        this.callbacks.onConnectionClosed();
      }
    };
  }

  private handleP2pClientDisconnect(token: number, conn: DataConnection, reason: string): void {
    if (this.sessionToken !== token || this.p2pConn !== conn) return;
    const wasActive = this.activeTransport === 'p2p';
    this.p2pConn = null;
    if (wasActive) {
      this.activeTransport = 'none';
      this.stopPingLoop();
      this.clientName = 'WAITING...';
      if (!this.closedByUser) {
        this.callbacks.onPeerLeft('client', reason);
        this.callbacks.onRoomState({
          roomCode: this.roomCode,
          hostConnected: true,
          clientConnected: false,
          hostName: this.hostName,
          clientName: this.clientName,
          roundsToWin: this.roundsToWin,
        });
      }
    }
  }

  private handleProtocolMessage(
    msg: Record<string, unknown>,
    transport: 'ws' | 'p2p',
    p2pConn?: DataConnection
  ): void {
    const type = msg.type;

    if (type === 'ping' && typeof msg.ts === 'number') {
      if (transport === 'p2p' && p2pConn) {
        this.sendP2pRaw(p2pConn, { type: 'pong', ts: msg.ts });
      }
      return;
    }

    if (type === 'pong' && typeof msg.ts === 'number') {
      const rtt = Math.max(1, Math.round(performance.now() - msg.ts));
      this.callbacks.onPingUpdate(rtt);
      return;
    }

    if (type === 'room:joined') {
      this.callbacks.onRoomJoined(
        String(msg.roomCode || this.roomCode),
        msg.role === 'host' ? 'host' : 'client',
        (msg.roundsToWin === 7 || msg.roundsToWin === 10 ? msg.roundsToWin : 5) as RoundsToWinOption
      );
      return;
    }

    if (type === 'room:state') {
      this.callbacks.onRoomState({
        roomCode: String(msg.roomCode || this.roomCode),
        hostConnected: Boolean(msg.hostConnected),
        clientConnected: Boolean(msg.clientConnected),
        hostName: String(msg.hostName || 'HOST P1'),
        clientName: String(msg.clientName || 'WAITING...'),
        roundsToWin: (msg.roundsToWin === 7 || msg.roundsToWin === 10 ? msg.roundsToWin : 5) as RoundsToWinOption,
      });
      return;
    }

    if (type === 'room:error') {
      this.callbacks.onRoomError(String(msg.message || 'Connection failed.'));
      return;
    }

    if (type === 'peer:left') {
      this.callbacks.onPeerLeft(
        msg.role === 'host' ? 'host' : 'client',
        String(msg.reason || 'Opponent disconnected')
      );
      return;
    }

    if (type === 'player:pose') {
      this.callbacks.onPose({
        ts: performance.now(),
        x: Number(msg.x) || 0,
        y: Number(msg.y) || 0,
        z: Number(msg.z) || 0,
        vx: Number(msg.vx) || 0,
        vy: Number(msg.vy) || 0,
        vz: Number(msg.vz) || 0,
        yaw: Number(msg.yaw) || 0,
        pitch: Number(msg.pitch) || 0,
        capsuleHeight: Number(msg.capsuleHeight) || 1.8,
        leanDir: msg.leanDir === -1 ? -1 : msg.leanDir === 1 ? 1 : 0,
        isSliding: Boolean(msg.isSliding),
        isWallRunning: Boolean(msg.isWallRunning),
        wallSide: msg.wallSide === -1 ? -1 : msg.wallSide === 1 ? 1 : 0,
        weapon: msg.weapon === 'railgun' || msg.weapon === 'smg' ? msg.weapon : 'revolver',
      });
      return;
    }

    if (type === 'combat:shot') {
      const origin = msg.origin as Vec3 | undefined;
      const hitPos = msg.hitPos as Vec3 | undefined;
      if (origin && hitPos) {
        this.callbacks.onShot({
          origin,
          hitPos,
          weapon: msg.weapon === 'railgun' || msg.weapon === 'smg' ? msg.weapon : 'revolver',
        });
      }
      return;
    }

    if (type === 'combat:hit') {
      const zone: HitZone = msg.zone === 'head' ? 'head' : msg.zone === 'limb' ? 'limb' : 'torso';
      this.callbacks.onHit({
        zone,
        damage: Number(msg.damage) || 0,
        weapon: msg.weapon === 'railgun' || msg.weapon === 'smg' ? msg.weapon : 'revolver',
        attackerRole: msg.attackerRole === 'host' ? 'host' : 'client',
      });
      return;
    }

    if (type === 'match:event') {
      this.callbacks.onMatchEvent(msg as unknown as MatchEventPayload);
    }
  }

  private parseIncoming(raw: unknown): Record<string, unknown> | null {
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      return raw as Record<string, unknown>;
    }
    if (typeof raw === 'string') {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return null;
  }

  private send(payload: Record<string, unknown>): void {
    if (this.activeTransport === 'p2p') {
      if (this.p2pConn && this.p2pConn.open) {
        this.sendP2pRaw(this.p2pConn, payload);
      }
      return;
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendWsRaw(this.ws, payload);
    }
  }

  private sendWsRaw(ws: WebSocket, payload: Record<string, unknown>): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore closed socket
    }
  }

  private sendP2pRaw(conn: DataConnection, payload: Record<string, unknown>): void {
    if (!conn.open) return;
    try {
      conn.send(payload);
    } catch {
      // Ignore transient data channel write errors
    }
  }

  private cleanupWsOnly(): void {
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      if (sock.readyState === WebSocket.OPEN) {
        try {
          sock.send(JSON.stringify({ type: 'room:leave' }));
        } catch {
          // Ignore
        }
      }
      try {
        sock.close();
      } catch {
        // Ignore
      }
    }
  }

  private cleanupP2pOnly(): void {
    if (this.p2pConn) {
      const conn = this.p2pConn;
      this.p2pConn = null;
      if (conn.open) {
        try {
          conn.send({ type: 'room:leave' });
        } catch {
          // Ignore
        }
      }
      try {
        conn.close();
      } catch {
        // Ignore
      }
    }
    if (this.peer) {
      const p = this.peer;
      this.peer = null;
      try {
        p.destroy();
      } catch {
        // Ignore
      }
    }
  }

  private cleanupTransportsOnly(): void {
    this.cleanupWsOnly();
    this.cleanupP2pOnly();
  }

  private clearJoinTimeout(): void {
    if (this.joinTimeoutTimer !== null) {
      clearTimeout(this.joinTimeoutTimer);
      this.joinTimeoutTimer = null;
    }
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    const firePing = () => {
      this.send({ type: 'ping', ts: performance.now() });
    };
    firePing();
    this.pingTimer = window.setInterval(firePing, 1200);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }
}
