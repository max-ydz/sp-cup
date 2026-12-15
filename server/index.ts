import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ClientMessage, ServerMessage } from '../shared/protocol.js';
import type { GameRoom } from './GameRoom.js';
import { RoomManager } from './RoomManager.js';

const PORT = Number(process.env.PORT || 3001);
const DIST_CLIENT_DIR = path.resolve(process.cwd(), 'dist/client');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (fs.existsSync(DIST_CLIENT_DIR)) {
    const reqPath = (req.url || '/').split('?')[0];
    const safeRel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
    const fullPath = path.resolve(DIST_CLIENT_DIR, safeRel);

    if (fullPath.startsWith(DIST_CLIENT_DIR) && fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
      const ext = path.extname(fullPath);
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(fullPath).pipe(res);
      return;
    }

    const indexPath = path.join(DIST_CLIENT_DIR, 'index.html');
    if (fs.existsSync(indexPath)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      fs.createReadStream(indexPath).pipe(res);
      return;
    }
  }

  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Sp..Cup WebSocket server running');
});

const wss = new WebSocketServer({ server, path: '/ws' });
const roomManager = new RoomManager();

function sendError(ws: WebSocket, message: string): void {
  const payload: ServerMessage = { type: 'error', message };
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

wss.on('connection', (ws) => {
  let activePlayerId: string = randomUUID();
  let currentRoom: GameRoom | null = null;

  ws.on('message', (raw) => {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw.toString()) as ClientMessage;
    } catch {
      sendError(ws, 'Message invalide');
      return;
    }

    if (msg.type === 'ping') {
      if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify({ type: 'pong', clientTs: msg.clientTs } satisfies ServerMessage));
      }
      return;
    }

    if (msg.type === 'create_room') {
      if (currentRoom) {
        currentRoom.removePlayer(activePlayerId, true);
      }
      const room = roomManager.createRoom();
      const added = room.addPlayer(activePlayerId, msg.name, ws, {
        reconnectToken: msg.reconnectToken,
        cosmetics: msg.cosmetics,
      });
      if (!added) {
        sendError(ws, 'Impossible de rejoindre la salle');
        return;
      }
      activePlayerId = added.id;
      currentRoom = room;
      return;
    }

    if (msg.type === 'join_room') {
      const room = roomManager.getRoom(msg.code);
      if (!room) {
        sendError(ws, `Salle "${msg.code.toUpperCase()}" introuvable.`);
        return;
      }
      if (currentRoom) {
        currentRoom.removePlayer(activePlayerId, true);
      }
      const added = room.addPlayer(activePlayerId, msg.name, ws, {
        reconnectToken: msg.reconnectToken,
        cosmetics: msg.cosmetics,
      });
      if (!added) {
        sendError(ws, 'La salle est pleine (12/12).');
        return;
      }
      activePlayerId = added.id;
      currentRoom = room;
      return;
    }

    if (!currentRoom) {
      sendError(ws, 'Tu dois rejoindre une salle d’abord.');
      return;
    }

    if (msg.type === 'start_game') {
      currentRoom.startGame(activePlayerId);
    } else if (msg.type === 'restart_game') {
      currentRoom.restartGame(activePlayerId);
    } else if (msg.type === 'leave_room') {
      currentRoom.removePlayer(activePlayerId, true);
      currentRoom = null;
    } else if (msg.type === 'choose_skill') {
      currentRoom.chooseSkill(activePlayerId, msg.skillId);
    } else if (msg.type === 'vote_rules') {
      currentRoom.voteRules(activePlayerId, msg.rules);
    } else if (msg.type === 'select_power') {
      currentRoom.selectPower(activePlayerId, msg.powerId);
    } else if (msg.type === 'activate_power') {
      currentRoom.activatePower(activePlayerId);
    } else if (msg.type === 'toggle_spectator') {
      currentRoom.toggleSpectator(activePlayerId);
    } else if (msg.type === 'vote_rematch') {
      currentRoom.voteRematch(activePlayerId);
    } else if (msg.type === 'player_input') {
      currentRoom.handleInput(activePlayerId, msg.yaw, msg.pitch, msg.isFiring);
    }
  });

  ws.on('close', () => {
    if (currentRoom) {
      currentRoom.removePlayer(activePlayerId, false);
      currentRoom = null;
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[Sp..Cup] Server listening on http://0.0.0.0:${PORT}`);
});
