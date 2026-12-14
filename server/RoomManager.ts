import { GameRoom } from './GameRoom.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export class RoomManager {
  private rooms = new Map<string, GameRoom>();

  createRoom(): GameRoom {
    let code = '';
    do {
      code = Array.from({ length: 4 }, () =>
        CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]
      ).join('');
    } while (this.rooms.has(code));

    const room = new GameRoom(code, (emptyCode) => {
      this.rooms.delete(emptyCode);
    });
    this.rooms.set(code, room);
    return room;
  }

  getRoom(code: string): GameRoom | undefined {
    return this.rooms.get(code.trim().toUpperCase());
  }
}
