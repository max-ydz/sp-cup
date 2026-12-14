import test from 'node:test';
import assert from 'node:assert/strict';
import type { WebSocket } from 'ws';
import {
  CUP_MAX_CAPACITY,
  MAX_PLAYERS,
  SEAT_RADIUS,
  STUDENT_HIT_MAX_Y,
  STUDENT_HIT_MIN_Y,
  STUDENT_HIT_RADIUS,
  TEACHER_POS,
} from '../shared/constants.js';
import { computeAimDirection, getAllSeats } from '../shared/seats.js';
import { createProjectile, stepProjectile } from '../server/ballistics.js';
import { GameRoom } from '../server/GameRoom.js';

test('all 12 seats are strictly equidistant from the teacher cup', () => {
  const seats = getAllSeats();
  assert.equal(seats.length, MAX_PLAYERS);

  for (const seat of seats) {
    assert.ok(
      Math.abs(seat.distanceToCup - SEAT_RADIUS) < 1e-9,
      `Seat ${seat.index} distance ${seat.distanceToCup} != ${SEAT_RADIUS}`
    );

    // Check that baseYaw aims directly at (0, 0)
    const dir = computeAimDirection(seat.baseYaw, 0);
    const dot = dir.x * (-seat.x / SEAT_RADIUS) + dir.z * (-seat.z / SEAT_RADIUS);
    assert.ok(dot > 0.999999, `Seat ${seat.index} does not face the cup (dot=${dot})`);
  }
});

test('ballistics simulation hits the cup when aimed properly from any seat', () => {
  // Aim from seat 0 and seat 11 with a slight upward arc to compensate gravity over 8.5m
  for (const seatIndex of [0, 5, 11]) {
    const seats = getAllSeats();
    const seat = seats[seatIndex];
    const proj = createProjectile('test-player', seatIndex, seat.baseYaw, 0.34);

    let hit = false;
    for (let i = 0; i < 300; i++) {
      const res = stepProjectile(proj, 0.01);
      if (res === 'hit_cup') {
        hit = true;
        break;
      }
      if (res === 'expired') break;
    }

    assert.equal(hit, true, `Expected projectile from seat ${seatIndex} to hit the cup`);
  }
});

test('ballistics simulation expires when aimed downward', () => {
  const seats = getAllSeats();
  const proj = createProjectile('test-player', 0, seats[0].baseYaw, -0.6);

  let expired = false;
  for (let i = 0; i < 200; i++) {
    const res = stepProjectile(proj, 0.02);
    if (res === 'expired') {
      expired = true;
      break;
    }
  }

  assert.equal(expired, true);
});

test('shooting higher over the cup hits the teacher', () => {
  const seats = getAllSeats();
  const seat = seats[5];

  const cupProj = createProjectile('test-player', 5, seat.baseYaw, 0.34);
  let cupRes: unknown = 'flying';
  for (let i = 0; i < 300; i++) {
    cupRes = stepProjectile(cupProj, 0.01);
    if (cupRes !== 'flying') break;
  }
  assert.equal(cupRes, 'hit_cup');

  const yawToTeacher = Math.atan2(seat.x - TEACHER_POS.x, seat.z - TEACHER_POS.z);
  const teacherProj = createProjectile('test-player', 5, yawToTeacher, 0.46);
  let teacherRes: unknown = 'flying';
  for (let i = 0; i < 350; i++) {
    teacherRes = stepProjectile(teacherProj, 0.01);
    if (teacherRes !== 'flying') break;
  }
  assert.equal(teacherRes, 'hit_teacher');
});

function makeFakeWs(): { ws: WebSocket; messages: unknown[] } {
  const messages: unknown[] = [];
  const ws = {
    OPEN: 1,
    readyState: 1,
    send(raw: string) {
      messages.push(JSON.parse(raw));
    },
  } as unknown as WebSocket;
  return { ws, messages };
}

test('full cup advances round, offers 3 skills, and does not end match before 90s', () => {
  const room = new GameRoom('TEST', () => {});
  const c1 = makeFakeWs();
  room.addPlayer('p1', 'Alice', c1.ws);
  room.startForTest();
  room.setCupDropletsForTest(CUP_MAX_CAPACITY - 1);

  const seat = getAllSeats()[0];
  room.handleInput('p1', seat.baseYaw, 0.34, true);
  const baseTime = Date.now();
  for (let i = 0; i < 40; i++) {
    room.stepSimulationForTest(50, baseTime + i * 50);
    if (room.getSnapshot().roundNumber >= 2) break;
  }

  const snap = room.getSnapshot();
  assert.equal(snap.phase, 'PLAYING');
  assert.equal(snap.roundNumber, 2);
  assert.equal(snap.cupDroplets, 0);
  assert.equal(snap.players[0].offeredSkills.length, 3);

  const chosen = snap.players[0].offeredSkills[0];
  assert.equal(room.chooseSkill('p1', chosen), true);
  const afterSkill = room.getSnapshot();
  assert.equal(afterSkill.players[0].level, 1);
  assert.equal(afterSkill.players[0].offeredSkills.length, 0);
});

test('libido drains to exhaustion and regenerates before firing resumes', () => {
  const room = new GameRoom('LIB1', () => {});
  const c1 = makeFakeWs();
  room.addPlayer('p1', 'Bob', c1.ws);
  room.startForTest();

  const seat = getAllSeats()[0];
  room.handleInput('p1', seat.baseYaw, 0.1, true);

  const t0 = Date.now();
  // Drain 100 libido at 28/sec -> ~3.6s; stop as soon as exhausted triggers
  for (let i = 0; i < 90; i++) {
    room.stepSimulationForTest(50, t0 + i * 50);
    if (room.getSnapshot().players[0].isExhausted) break;
  }
  const exhaustedSnap = room.getSnapshot();
  assert.equal(exhaustedSnap.players[0].isExhausted, true);
  assert.equal(exhaustedSnap.players[0].libido, 0);

  // Stop firing and let it regenerate past threshold (18)
  room.handleInput('p1', seat.baseYaw, 0.1, false);
  for (let i = 0; i < 25; i++) {
    room.stepSimulationForTest(50, t0 + 5000 + i * 50);
  }
  const recoveredSnap = room.getSnapshot();
  assert.equal(recoveredSnap.players[0].isExhausted, false);
  assert.ok(recoveredSnap.players[0].libido >= 18);
});

test('PvP projectile hits another seated player across the room', () => {
  const seats = getAllSeats();
  const s0 = seats[0];
  const s4 = seats[4];
  const yawToS4 = Math.atan2(s0.x - s4.x, s0.z - s4.z);
  const proj = createProjectile('p1', 0, yawToS4, 0.28);

  const targets = [
    {
      kind: 'hit_player' as const,
      id: 'p2',
      x: s4.x,
      z: s4.z,
      minY: STUDENT_HIT_MIN_Y,
      maxY: STUDENT_HIT_MAX_Y,
      radius: STUDENT_HIT_RADIUS,
    },
  ];

  let result: unknown = 'flying';
  for (let i = 0; i < 300; i++) {
    result = stepProjectile(proj, 0.01, targets);
    if (result !== 'flying') break;
  }
  assert.deepEqual(result, { kind: 'hit_player', targetId: 'p2' });
});

test('Creeper triggers from round 3 and resets all player levels on explosion', () => {
  const room = new GameRoom('CRPR', () => {});
  const c1 = makeFakeWs();
  room.addPlayer('p1', 'Alex', c1.ws);
  room.startForTest();

  // Give player level 1 in round 2 -> no creeper yet
  room.setCupDropletsForTest(CUP_MAX_CAPACITY - 1);
  const seat = getAllSeats()[0];
  room.handleInput('p1', seat.baseYaw, 0.34, true);
  const t0 = Date.now();
  for (let i = 0; i < 40; i++) {
    room.stepSimulationForTest(50, t0 + i * 50);
    if (room.getSnapshot().roundNumber >= 2) break;
  }
  room.chooseSkill('p1', room.getSnapshot().players[0].offeredSkills[0]);
  assert.equal(room.getSnapshot().players[0].level, 1);
  assert.equal(room.getSnapshot().activeEvent, null);

  // Advance to round 3 -> creeper spawns, approaches (3.5s) and explodes (1.6s)
  room.setRoundForTest(3);
  room.handleInput('p1', seat.baseYaw, 0.34, false);
  for (let i = 0; i < 120; i++) {
    room.stepSimulationForTest(50, t0 + 3000 + i * 50);
  }
  const afterBoom = room.getSnapshot();
  assert.equal(afterBoom.players[0].level, 0);
  assert.equal(afterBoom.activeEvent, null);
});
