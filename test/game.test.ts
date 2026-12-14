import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_PLAYERS, SEAT_RADIUS, TEACHER_POS } from '../shared/constants.js';
import { computeAimDirection, getAllSeats } from '../shared/seats.js';
import { createProjectile, stepProjectile } from '../server/ballistics.js';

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
  let cupRes = 'flying';
  for (let i = 0; i < 300; i++) {
    cupRes = stepProjectile(cupProj, 0.01);
    if (cupRes !== 'flying') break;
  }
  assert.equal(cupRes, 'hit_cup');

  const yawToTeacher = Math.atan2(seat.x - TEACHER_POS.x, seat.z - TEACHER_POS.z);
  const teacherProj = createProjectile('test-player', 5, yawToTeacher, 0.46);
  let teacherRes = 'flying';
  for (let i = 0; i < 350; i++) {
    teacherRes = stepProjectile(teacherProj, 0.01);
    if (teacherRes !== 'flying') break;
  }
  assert.equal(teacherRes, 'hit_teacher');
});
