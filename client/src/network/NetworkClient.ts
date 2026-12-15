import type { ClientMessage, ServerMessage } from '@shared/protocol';
import type { PlayerCosmetics } from '@shared/skills';

const TOKEN_KEY = 'spcup_reconnect_token';

function getOrCreateToken(): string {
  try {
    let token = sessionStorage.getItem(TOKEN_KEY);
    if (!token) {
      token =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      sessionStorage.setItem(TOKEN_KEY, token);
    }
    return token;
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

export class NetworkClient {
  private ws: WebSocket | null = null;
  private onMessageCb: (msg: ServerMessage) => void;
  private onStatusCb: (connected: boolean, reconnecting?: boolean) => void;
  private onPingCb: (rttMs: number) => void;

  private reconnectToken = getOrCreateToken();
  private lastRoomCode: string | null = null;
  private lastPlayerName = 'Élève';
  private lastCosmetics: PlayerCosmetics | undefined;
  private intentionalClose = false;
  private reconnectAttempts = 0;
  private reconnectTimer: number | null = null;
  private pingInterval: number | null = null;

  constructor(
    onMessage: (msg: ServerMessage) => void,
    onStatus: (connected: boolean, reconnecting?: boolean) => void,
    onPing: (rttMs: number) => void = () => {}
  ) {
    this.onMessageCb = onMessage;
    this.onStatusCb = onStatus;
    this.onPingCb = onPing;
  }

  getReconnectToken(): string {
    return this.reconnectToken;
  }

  setSessionContext(code: string | null, name: string, cosmetics?: PlayerCosmetics): void {
    this.lastRoomCode = code;
    this.lastPlayerName = name;
    this.lastCosmetics = cosmetics;
  }

  connect(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }

    if (this.ws) {
      this.intentionalClose = true;
      this.ws.close();
      this.ws = null;
    }

    this.intentionalClose = false;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    return new Promise((resolve, reject) => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.reconnectAttempts = 0;
        this.onStatusCb(true, false);
        this.startPingLoop();
        resolve();
      };

      ws.onerror = () => {
        this.onStatusCb(false, false);
        reject(new Error('Connexion WebSocket échouée'));
      };

      ws.onclose = () => {
        this.stopPingLoop();
        if (this.ws === ws) {
          this.ws = null;
        }
        const shouldRetry = !this.intentionalClose && Boolean(this.lastRoomCode);
        this.onStatusCb(false, shouldRetry);
        if (shouldRetry) {
          this.scheduleReconnect();
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as ServerMessage;
          if (msg.type === 'pong') {
            this.onPingCb(Math.max(1, Math.round(performance.now() - msg.clientTs)));
            return;
          }
          if (msg.type === 'room_joined') {
            this.reconnectToken = msg.reconnectToken;
            try {
              sessionStorage.setItem(TOKEN_KEY, msg.reconnectToken);
            } catch {
              // ignore
            }
            this.lastRoomCode = msg.snapshot.code;
          }
          this.onMessageCb(msg);
        } catch {
          // ignore malformed messages
        }
      };
    });
  }

  private scheduleReconnect(): void {
    if (this.reconnectAttempts >= 4 || !this.lastRoomCode) return;
    const delayMs = [1000, 2000, 3500, 5000][this.reconnectAttempts] ?? 5000;
    this.reconnectAttempts += 1;

    this.reconnectTimer = window.setTimeout(async () => {
      try {
        await this.connect();
        if (this.lastRoomCode) {
          this.send({
            type: 'join_room',
            code: this.lastRoomCode,
            name: this.lastPlayerName,
            reconnectToken: this.reconnectToken,
            cosmetics: this.lastCosmetics,
          });
        }
      } catch {
        this.scheduleReconnect();
      }
    }, delayMs);
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.send({ type: 'ping', clientTs: performance.now() });
    this.pingInterval = window.setInterval(() => {
      this.send({ type: 'ping', clientTs: performance.now() });
    }, 2500);
  }

  private stopPingLoop(): void {
    if (this.pingInterval !== null) {
      window.clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }

  disconnect(): void {
    this.intentionalClose = true;
    this.lastRoomCode = null;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.stopPingLoop();
    if (this.ws) {
      this.send({ type: 'leave_room' });
      this.ws.close();
      this.ws = null;
    }
    this.onStatusCb(false, false);
  }

  send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }
}
