import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PORT = 3199;
const BASE = `http://127.0.0.1:${PORT}`;
const TEMP_DB = path.join(process.cwd(), '.room-tracker-e2e-tmp.db');

function cleanupDb() {
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${TEMP_DB}${suffix}`;
    if (fs.existsSync(file)) fs.rmSync(file, { force: true });
  }
}

cleanupDb();

const nextBin = path.join(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next');
const server = spawn(process.execPath, [nextBin, 'start', '-p', String(PORT), '-H', '127.0.0.1'], {
  env: {
    ...process.env,
    NEXT_PUBLIC_SUPABASE_URL: '',
    SUPABASE_URL: '',
    SUPABASE_SERVICE_ROLE_KEY: '',
    ROOM_TRACKER_LOCAL_DB_PATH: TEMP_DB,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

async function waitForServer() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`${BASE}/api/rooms`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Server did not start in time');
}

async function jsonReq(pathname, init) {
  const res = await fetch(`${BASE}${pathname}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

try {
  await waitForServer();

  // 1. Verify SSR pages render 200 without auth redirect
  for (const pagePath of ['/', '/bookings', '/rooms']) {
    const res = await fetch(`${BASE}${pagePath}`);
    assert.equal(res.status, 200, `Expected 200 on ${pagePath}`);
    const html = await res.text();
    assert.ok(html.includes('Room Tracker'), `Expected Room Tracker title/shell on ${pagePath}`);
  }

  // 2. Create rooms 101, 102, 105
  const r101 = await jsonReq('/api/rooms', {
    method: 'POST',
    body: JSON.stringify({ room_number: '101', room_type: 'Single' }),
  });
  assert.equal(r101.status, 201);
  const r102 = await jsonReq('/api/rooms', {
    method: 'POST',
    body: JSON.stringify({ room_number: '102', room_type: 'Double' }),
  });
  assert.equal(r102.status, 201);
  const r105 = await jsonReq('/api/rooms', {
    method: 'POST',
    body: JSON.stringify({ room_number: '105', room_type: 'Suite' }),
  });
  assert.equal(r105.status, 201);

  // 3. Create bookings & validate duplicate code + date overlap rejection
  const b101 = await jsonReq('/api/bookings', {
    method: 'POST',
    body: JSON.stringify({
      booking_code: 'LDG-9001',
      booking_source: 'BOOKING_COM',
      guest_name: 'Anna Weber',
      room_id: r101.data.room.id,
      guest_count: 1,
      check_in_date: '2026-12-04',
      check_out_date: '2026-12-06',
      expected_arrival_time: '14:00',
    }),
  });
  assert.equal(b101.status, 201);
  assert.equal(b101.data.booking.guest_status, 'EXPECTED');
  assert.equal(b101.data.booking.booking_code, 'LDG-9001');
  assert.equal(b101.data.booking.booking_source, 'BOOKING_COM');

  const dupCode = await jsonReq('/api/bookings', {
    method: 'POST',
    body: JSON.stringify({
      booking_code: 'LDG-9001',
      booking_source: 'WEB',
      guest_name: 'Duplicate Code Guest',
      room_id: r102.data.room.id,
      guest_count: 1,
      check_in_date: '2026-12-10',
      check_out_date: '2026-12-12',
    }),
  });
  assert.equal(dupCode.status, 409);
  assert.equal(dupCode.data.code, 'BOOKING_CONFLICT');
  assert.ok(dupCode.data.error.includes('LDG-9001'));
  assert.ok(dupCode.data.error.includes('Anna Weber'));
  assert.ok(dupCode.data.error.includes('04.12.2026'));

  const conflict = await jsonReq('/api/bookings', {
    method: 'POST',
    body: JSON.stringify({
      booking_code: 'WEB-9002',
      booking_source: 'WEB',
      guest_name: 'Max Bauer',
      room_id: r101.data.room.id,
      guest_count: 1,
      check_in_date: '2026-12-05',
      check_out_date: '2026-12-07',
    }),
  });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.data.code, 'BOOKING_CONFLICT');
  assert.ok(conflict.data.error.includes('LDG-9001'));
  assert.ok(conflict.data.error.includes('Anna Weber'));
  assert.ok(conflict.data.error.includes('04.12.2026'));

  // Same-day turnover in Room 102
  const b102Out = await jsonReq('/api/bookings', {
    method: 'POST',
    body: JSON.stringify({
      guest_name: 'Lukas Meyer',
      room_id: r102.data.room.id,
      guest_count: 2,
      check_in_date: '2026-12-02',
      check_out_date: '2026-12-04',
    }),
  });
  assert.equal(b102Out.status, 201);

  const b102In = await jsonReq('/api/bookings', {
    method: 'POST',
    body: JSON.stringify({
      guest_name: 'Clara Hoffmann',
      room_id: r102.data.room.id,
      guest_count: 2,
      check_in_date: '2026-12-04',
      check_out_date: '2026-12-07',
      expected_arrival_time: '15:30',
    }),
  });
  assert.equal(b102In.status, 201);

  // 4. Dashboard Dec 4 verification
  const dashDec4 = await jsonReq('/api/dashboard?date=2026-12-04');
  assert.equal(dashDec4.status, 200);
  assert.equal(dashDec4.data.urgentTurnovers.length, 1);
  assert.equal(dashDec4.data.urgentTurnovers[0].room.room_number, '102');
  assert.equal(dashDec4.data.prepareCheckIns.length, 1);
  assert.equal(dashDec4.data.prepareCheckIns[0].room.room_number, '101');

  // 5. Check out Lukas Meyer -> creates cleaning task; complete it
  const outRes = await jsonReq(`/api/bookings/${b102Out.data.booking.id}/status?date=2026-12-04`, {
    method: 'POST',
    body: JSON.stringify({ guest_status: 'CHECKED_OUT' }),
  });
  assert.equal(outRes.status, 200);
  assert.equal(outRes.data.cleaningTask.cleaning_status, 'NOT_CLEANED');

  const cleanRes = await jsonReq(`/api/cleaning-tasks/${outRes.data.cleaningTask.id}/complete`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  assert.equal(cleanRes.status, 200);
  assert.equal(cleanRes.data.task.cleaning_status, 'CLEANED');

  // 6. Check in Anna Weber -> Change Room 101 -> 105
  const inRes = await jsonReq(`/api/bookings/${b101.data.booking.id}/status`, {
    method: 'POST',
    body: JSON.stringify({ guest_status: 'CHECKED_IN' }),
  });
  assert.equal(inRes.status, 200);
  assert.equal(inRes.data.booking.guest_status, 'CHECKED_IN');

  const changeRes = await jsonReq(`/api/bookings/${b101.data.booking.id}/change-room`, {
    method: 'POST',
    body: JSON.stringify({
      new_room_id: r105.data.room.id,
      reason: 'Wrong room preparation',
    }),
  });
  assert.equal(changeRes.status, 200);
  assert.equal(changeRes.data.booking.room_id, r105.data.room.id);

  // Verify booking details include room change history & activity logs
  const detailRes = await jsonReq(`/api/bookings/${b101.data.booking.id}`);
  assert.equal(detailRes.status, 200);
  assert.equal(detailRes.data.roomChangeHistory.length, 1);
  assert.equal(detailRes.data.roomChangeHistory[0].old_room_number, '101');
  assert.equal(detailRes.data.roomChangeHistory[0].new_room_number, '105');

  // Verify Room 101 cannot be deleted because it has room change history
  const delRoom101 = await jsonReq(`/api/rooms/${r101.data.room.id}`, {
    method: 'DELETE',
  });
  assert.equal(delRoom101.status, 409);

  // Verify SSR dashboard renders updated guest & room (allowing React hydration comment markers)
  const ssrDash = await fetch(`${BASE}/?date=2026-12-04`).then((r) => r.text());
  assert.ok(ssrDash.includes('Anna Weber'), 'Expected Anna Weber in SSR dashboard');
  assert.match(ssrDash, /Room(?:<!-- -->|\s)+105/, 'Expected Room 105 in SSR dashboard');

  console.log('E2E HTTP verification passed all assertions.');
} finally {
  server.kill();
  await new Promise((r) => setTimeout(r, 300));
  cleanupDb();
}
