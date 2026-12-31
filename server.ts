import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

type PeerRole = 'host' | 'client';
type RoundsToWin = 5 | 7 | 10;

interface DuelRoom {
  code: string;
  host: WebSocket | null;
  client: WebSocket | null;
  hostName: string;
  clientName: string;
  roundsToWin: RoundsToWin;
  createdAt: number;
}

const rooms = new Map<string, DuelRoom>();
const socketMeta = new WeakMap<WebSocket, { roomCode: string; role: PeerRole }>();

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 32; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return `K${Date.now().toString(36).slice(-5).toUpperCase()}`;
}

function sendJson(ws: WebSocket | null | undefined, payload: unknown): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // Ignore transient closed-socket write errors
  }
}

function broadcastRoomState(room: DuelRoom): void {
  const stateMsg = {
    type: 'room:state',
    roomCode: room.code,
    hostConnected: Boolean(room.host && room.host.readyState === WebSocket.OPEN),
    clientConnected: Boolean(room.client && room.client.readyState === WebSocket.OPEN),
    hostName: room.hostName,
    clientName: room.clientName,
    roundsToWin: room.roundsToWin,
  };
  sendJson(room.host, stateMsg);
  sendJson(room.client, stateMsg);
}

function leaveCurrentRoom(ws: WebSocket): void {
  const meta = socketMeta.get(ws);
  if (!meta) return;
  socketMeta.delete(ws);

  const room = rooms.get(meta.roomCode);
  if (!room) return;

  if (meta.role === 'host' && room.host === ws) {
    room.host = null;
    if (room.client && room.client.readyState === WebSocket.OPEN) {
      sendJson(room.client, { type: 'peer:left', role: 'host', reason: 'Host closed the lobby' });
      socketMeta.delete(room.client);
    }
    rooms.delete(room.code);
  } else if (meta.role === 'client' && room.client === ws) {
    room.client = null;
    sendJson(room.host, { type: 'peer:left', role: 'client', reason: 'Challenger disconnected' });
    broadcastRoomState(room);
  }
}

function sanitizeName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9 _-]/g, '').slice(0, 18);
  return cleaned.length > 0 ? cleaned : fallback;
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json());

  app.get('/api/duel/health', (_req, res) => {
    res.json({ ok: true, activeRooms: rooms.size });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws/duel' });

  wss.on('connection', (ws) => {
    ws.on('message', (rawBuf) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawBuf.toString('utf8')) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = msg.type;
      if (typeof type !== 'string') return;

      // 1. Live Ping / RTT Echo
      if (type === 'ping') {
        sendJson(ws, { type: 'pong', ts: msg.ts });
        return;
      }

      // 2. Host creates a new 1v1 lobby
      if (type === 'host:create') {
        leaveCurrentRoom(ws);
        const requested =
          typeof msg.requestedCode === 'string'
            ? msg.requestedCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
            : '';
        const code = requested.length >= 4 && !rooms.has(requested) ? requested : generateRoomCode();
        const roundsRaw = Number(msg.roundsToWin);
        const roundsToWin: RoundsToWin = roundsRaw === 5 || roundsRaw === 7 || roundsRaw === 10 ? roundsRaw : 5;
        const room: DuelRoom = {
          code,
          host: ws,
          client: null,
          hostName: sanitizeName(msg.name, 'HOST P1'),
          clientName: 'WAITING...',
          roundsToWin,
          createdAt: Date.now(),
        };
        rooms.set(code, room);
        socketMeta.set(ws, { roomCode: code, role: 'host' });
        sendJson(ws, {
          type: 'room:joined',
          roomCode: code,
          role: 'host',
          roundsToWin,
        });
        broadcastRoomState(room);
        return;
      }

      // 3. Client connects to an existing room via Room Code
      if (type === 'room:join') {
        leaveCurrentRoom(ws);
        const rawCode = typeof msg.roomCode === 'string' ? msg.roomCode.toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
        const room = rooms.get(rawCode);
        if (!room || !room.host || room.host.readyState !== WebSocket.OPEN) {
          sendJson(ws, { type: 'room:error', message: `Room "${rawCode || '???'}" not found or closed.` });
          return;
        }
        if (room.client && room.client.readyState === WebSocket.OPEN) {
          sendJson(ws, { type: 'room:error', message: `Room "${rawCode}" is already full (2/2 players).` });
          return;
        }
        room.client = ws;
        room.clientName = sanitizeName(msg.name, 'CLIENT P2');
        socketMeta.set(ws, { roomCode: room.code, role: 'client' });
        sendJson(ws, {
          type: 'room:joined',
          roomCode: room.code,
          role: 'client',
          roundsToWin: room.roundsToWin,
        });
        broadcastRoomState(room);
        return;
      }

      // 4. Clean disconnect from room
      if (type === 'room:leave') {
        leaveCurrentRoom(ws);
        return;
      }

      // All remaining events require active room membership
      const meta = socketMeta.get(ws);
      if (!meta) return;
      const room = rooms.get(meta.roomCode);
      if (!room) return;
      const peer = meta.role === 'host' ? room.client : room.host;

      // 5. Host updates match settings (Rounds to Win)
      if (type === 'lobby:config') {
        if (meta.role !== 'host') return;
        const r = Number(msg.roundsToWin);
        if (r === 5 || r === 7 || r === 10) {
          room.roundsToWin = r;
          broadcastRoomState(room);
        }
        return;
      }

      // 6. High-frequency pose updates, combat shots, hits, and host match-loop commands
      if (
        type === 'player:pose' ||
        type === 'combat:shot' ||
        type === 'combat:hit' ||
        type === 'peer:ping' ||
        type === 'peer:pong'
      ) {
        sendJson(peer, { ...msg, from: meta.role });
        return;
      }

      if (type === 'match:event') {
        // Host orchestrates authoritative match transitions (countdown, round_start, round_end, match_end, rematch)
        if (meta.role !== 'host') return;
        sendJson(room.host, msg);
        sendJson(room.client, msg);
        return;
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom(ws);
    });

    ws.on('error', () => {
      leaveCurrentRoom(ws);
    });
  });

  // Periodic stale-room sweep (empty or > 4 hours old)
  const sweepTimer = setInterval(() => {
    const cutoff = Date.now() - 4 * 60 * 60 * 1000;
    for (const [code, room] of rooms.entries()) {
      const hostAlive = Boolean(room.host && room.host.readyState === WebSocket.OPEN);
      if (!hostAlive || room.createdAt < cutoff) {
        rooms.delete(code);
      }
    }
  }, 60_000);
  sweepTimer.unref?.();

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`KINETA server listening on http://0.0.0.0:${PORT} (WS /ws/duel)`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start KINETA server:', err);
  process.exit(1);
});
