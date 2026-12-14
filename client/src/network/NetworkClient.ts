import type { ClientMessage, ServerMessage } from '@shared/protocol';

export class NetworkClient {
  private ws: WebSocket | null = null;
  private onMessageCb: (msg: ServerMessage) => void;
  private onStatusCb: (connected: boolean) => void;

  constructor(
    onMessage: (msg: ServerMessage) => void,
    onStatus: (connected: boolean) => void
  ) {
    this.onMessageCb = onMessage;
    this.onStatusCb = onStatus;
  }

  connect(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }

    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }

    return new Promise((resolve, reject) => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.onStatusCb(true);
        resolve();
      };

      ws.onerror = () => {
        this.onStatusCb(false);
        reject(new Error('Connexion WebSocket échouée'));
      };

      ws.onclose = () => {
        if (this.ws === ws) {
          this.ws = null;
        }
        this.onStatusCb(false);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as ServerMessage;
          this.onMessageCb(msg);
        } catch {
          // ignore malformed messages
        }
      };
    });
  }

  disconnect(): void {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.onStatusCb(false);
  }

  send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }
}
