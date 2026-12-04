import assert from 'node:assert/strict';
import test from 'node:test';
import { ConflictError } from '../src/lib/db/errors';
import { SqliteRoomTrackerRepository } from '../src/lib/db/sqlite-repository';
import { computeDashboardData } from '../src/lib/domain/dashboard';
import {
  formatGermanDate,
  getBerlinTodayDate,
  isValidDateStr,
} from '../src/lib/timezone';
import { bookingInputSchema } from '../src/lib/validation';

function createTestRepo() {
  return new SqliteRoomTrackerRepository(':memory:');
}

test('Europe/Berlin timezone and German date formatting', () => {
  // 23:30 UTC on Dec 4 is 00:30 CET on Dec 5 in Europe/Berlin
  assert.equal(
    getBerlinTodayDate(new Date('2026-12-04T23:30:00Z')),
    '2026-12-05'
  );
  // 22:30 UTC on July 15 is 00:30 CEST on July 16 in Europe/Berlin
  assert.equal(
    getBerlinTodayDate(new Date('2026-07-15T22:30:00Z')),
    '2026-07-16'
  );
  assert.equal(formatGermanDate('2026-12-04'), '04.12.2026');
  assert.equal(isValidDateStr('2026-02-30'), false);
  assert.equal(isValidDateStr('2026-12-04'), true);
});

test('Booking validation rejects invalid date ranges and overlapping stays', async () => {
  const repo = createTestRepo();
  try {
    const room101 = await repo.createRoom({
      room_number: '101',
      room_type: 'Single',
      notes: null,
    });

    // Check-out must be later than check-in
    assert.throws(() =>
      bookingInputSchema.parse({
        guest_name: 'Clara Weber',
        room_id: room101.id,
        guest_count: 1,
        check_in_date: '2026-12-04',
        check_out_date: '2026-12-04',
      })
    );

    const b1 = await repo.createBooking({
      guest_name: 'Anna Becker',
      room_id: room101.id,
      guest_count: 2,
      check_in_date: '2026-12-04',
      check_out_date: '2026-12-06',
      expected_arrival_time: '15:00',
      notes: null,
    });
    assert.equal(b1.guest_status, 'EXPECTED');

    // Overlapping dates must fail with ConflictError
    await assert.rejects(
      () =>
        repo.createBooking({
          guest_name: 'Lukas Meyer',
          room_id: room101.id,
          guest_count: 1,
          check_in_date: '2026-12-05',
          check_out_date: '2026-12-07',
          expected_arrival_time: null,
          notes: null,
        }),
      (err: unknown) => err instanceof ConflictError
    );

    // Same-day turnover (checkout 06.12 -> checkin 06.12) MUST be allowed
    const b2 = await repo.createBooking({
      guest_name: 'Lukas Meyer',
      room_id: room101.id,
      guest_count: 1,
      check_in_date: '2026-12-06',
      check_out_date: '2026-12-08',
      expected_arrival_time: '16:30',
      notes: null,
    });
    assert.equal(b2.check_in_date, '2026-12-06');

    // Cancelling frees the slot
    await repo.cancelBooking(b1.id, 'Guest changed plans');
    const b3 = await repo.createBooking({
      guest_name: 'Jonas Klein',
      room_id: room101.id,
      guest_count: 1,
      check_in_date: '2026-12-04',
      check_out_date: '2026-12-06',
      expected_arrival_time: null,
      notes: null,
    });
    assert.equal(b3.guest_name, 'Jonas Klein');
  } finally {
    repo.close();
  }
});

test('Cleaning task creation, duplicate prevention, and history preservation', async () => {
  const repo = createTestRepo();
  try {
    const room101 = await repo.createRoom({
      room_number: '101',
      room_type: null,
      notes: null,
    });

    const b1 = await repo.createBooking({
      guest_name: 'First Guest',
      room_id: room101.id,
      guest_count: 1,
      check_in_date: '2026-12-01',
      check_out_date: '2026-12-04',
      expected_arrival_time: null,
      notes: null,
    });

    await repo.updateGuestStatus(b1.id, 'CHECKED_IN', '2026-12-04');
    const out1 = await repo.updateGuestStatus(b1.id, 'CHECKED_OUT', '2026-12-04');
    assert.ok(out1.booking.actual_check_in_at);
    assert.ok(out1.booking.actual_check_out_at);
    assert.equal(out1.cleaningTask?.cleaning_status, 'NOT_CLEANED');

    // Calling CHECKED_OUT again must NOT create a duplicate cleaning task
    const out1Repeat = await repo.updateGuestStatus(
      b1.id,
      'CHECKED_OUT',
      '2026-12-04'
    );
    assert.equal(out1Repeat.cleaningTask?.id, out1.cleaningTask?.id);
    const tasksAfterRepeat = await repo.listCleaningTasks();
    assert.equal(tasksAfterRepeat.length, 1);

    // Complete first cleaning task
    const completed = await repo.completeCleaningTask(
      out1.cleaningTask!.id,
      null
    );
    assert.equal(completed.cleaning_status, 'CLEANED');
    assert.ok(completed.completed_at);

    // Second booking checks out later -> creates a brand new cleaning task without overwriting first
    const b2 = await repo.createBooking({
      guest_name: 'Second Guest',
      room_id: room101.id,
      guest_count: 2,
      check_in_date: '2026-12-04',
      check_out_date: '2026-12-05',
      expected_arrival_time: null,
      notes: null,
    });
    await repo.updateGuestStatus(b2.id, 'CHECKED_IN', '2026-12-05');
    const out2 = await repo.updateGuestStatus(b2.id, 'CHECKED_OUT', '2026-12-05');

    const allTasks = await repo.listCleaningTasks();
    assert.equal(allTasks.length, 2);
    assert.equal(
      allTasks.filter((t) => t.cleaning_status === 'CLEANED').length,
      1
    );
    assert.equal(
      allTasks.filter((t) => t.cleaning_status === 'NOT_CLEANED').length,
      1
    );
    assert.notEqual(out2.cleaningTask?.id, out1.cleaningTask?.id);
  } finally {
    repo.close();
  }
});

test('Stage 6: Automatic date change from Dec 4 to Dec 5', async () => {
  const repo = createTestRepo();
  try {
    const r101 = await repo.createRoom({ room_number: '101', room_type: 'Single', notes: null });
    const r102 = await repo.createRoom({ room_number: '102', room_type: 'Double', notes: null });
    const r103 = await repo.createRoom({ room_number: '103', room_type: 'Double', notes: null });
    const r104 = await repo.createRoom({ room_number: '104', room_type: 'Suite', notes: null });
    await repo.createRoom({ room_number: '105', room_type: 'Single', notes: null });

    // Room 101: Dec 4 checkout (left NOT CLEANED)
    const b101 = await repo.createBooking({
      guest_name: 'Guest 101 Out',
      room_id: r101.id,
      guest_count: 1,
      check_in_date: '2026-12-02',
      check_out_date: '2026-12-04',
      expected_arrival_time: null,
      notes: null,
    });
    await repo.updateGuestStatus(b101.id, 'CHECKED_IN', '2026-12-04');
    await repo.updateGuestStatus(b101.id, 'CHECKED_OUT', '2026-12-04');

    // Room 102: Dec 4 checkout AND new check-in (cleaned on Dec 4)
    const b102Out = await repo.createBooking({
      guest_name: 'Guest 102 Out',
      room_id: r102.id,
      guest_count: 2,
      check_in_date: '2026-12-01',
      check_out_date: '2026-12-04',
      expected_arrival_time: null,
      notes: null,
    });
    const b102In = await repo.createBooking({
      guest_name: 'Guest 102 In',
      room_id: r102.id,
      guest_count: 2,
      check_in_date: '2026-12-04',
      check_out_date: '2026-12-07',
      expected_arrival_time: '15:00',
      notes: null,
    });

    // Room 103: Dec 4 check-in only
    await repo.createBooking({
      guest_name: 'Guest 103 In',
      room_id: r103.id,
      guest_count: 1,
      check_in_date: '2026-12-04',
      check_out_date: '2026-12-06',
      expected_arrival_time: '14:00',
      notes: null,
    });

    // Room 104: Guest staying Dec 2 -> Dec 5
    const b104 = await repo.createBooking({
      guest_name: 'Guest 104 Staying',
      room_id: r104.id,
      guest_count: 2,
      check_in_date: '2026-12-02',
      check_out_date: '2026-12-05',
      expected_arrival_time: null,
      notes: null,
    });
    await repo.updateGuestStatus(b104.id, 'CHECKED_IN', '2026-12-04');

    // Check Dashboard on December 4
    let source = await repo.getDashboardSourceData();
    const dec4 = computeDashboardData(
      source.rooms,
      source.bookings,
      source.cleaningTasks,
      '2026-12-04'
    );

    assert.deepEqual(
      dec4.urgentTurnovers.map((i) => i.room.room_number),
      ['102']
    );
    assert.deepEqual(
      dec4.pendingCleanings.map((i) => i.room.room_number),
      ['101']
    );
    assert.deepEqual(
      dec4.prepareCheckIns.map((i) => i.room.room_number),
      ['103']
    );
    assert.deepEqual(
      dec4.occupiedRooms.map((i) => i.room.room_number),
      ['104']
    );
    assert.equal(dec4.noActivityRoomCount, 1);

    // Complete Room 102 turnover on Dec 4: outgoing checks out, room cleaned, incoming checks in
    const out102 = await repo.updateGuestStatus(
      b102Out.id,
      'CHECKED_OUT',
      '2026-12-04'
    );
    await repo.completeCleaningTask(out102.cleaningTask!.id, null);
    await repo.updateGuestStatus(b102In.id, 'CHECKED_IN', '2026-12-04');

    // Advance to December 5 (no manual reset!)
    source = await repo.getDashboardSourceData();
    const dec5 = computeDashboardData(
      source.rooms,
      source.bookings,
      source.cleaningTasks,
      '2026-12-05'
    );

    // Room 101 remains visible as pending cleaning from Dec 4
    assert.deepEqual(
      dec5.pendingCleanings.map((i) => i.room.room_number),
      ['101']
    );
    assert.equal(dec5.pendingCleanings[0].daysPending, 1);
    assert.equal(dec5.pendingCleanings[0].task.checkout_date, '2026-12-04');

    // Room 102 and 103 are occupied; 102 is NOT in pending cleaning
    assert.deepEqual(
      dec5.occupiedRooms.map((i) => i.room.room_number),
      ['102', '103']
    );

    // Room 104 checks out today
    assert.deepEqual(
      dec5.normalCheckOuts.map((i) => i.room.room_number),
      ['104']
    );

    // Guest 104 checks out on Dec 5 -> receives new cleaning task
    const out104 = await repo.updateGuestStatus(b104.id, 'CHECKED_OUT', '2026-12-05');
    assert.equal(out104.cleaningTask?.checkout_date, '2026-12-05');

    source = await repo.getDashboardSourceData();
    const dec5AfterCheckout = computeDashboardData(
      source.rooms,
      source.bookings,
      source.cleaningTasks,
      '2026-12-05'
    );
    assert.deepEqual(
      dec5AfterCheckout.pendingCleanings.map((i) => i.room.room_number),
      ['101', '104']
    );
  } finally {
    repo.close();
  }
});

test('Pending cleaning with incoming guest today has higher priority than without', async () => {
  const repo = createTestRepo();
  try {
    const r101 = await repo.createRoom({ room_number: '101', room_type: null, notes: null });
    const r102 = await repo.createRoom({ room_number: '102', room_type: null, notes: null });

    // Both rooms checked out yesterday (Dec 4) and are NOT CLEANED
    const b101 = await repo.createBooking({
      guest_name: 'Yesterday 101',
      room_id: r101.id,
      guest_count: 1,
      check_in_date: '2026-12-02',
      check_out_date: '2026-12-04',
      expected_arrival_time: null,
      notes: null,
    });
    await repo.updateGuestStatus(b101.id, 'CHECKED_OUT', '2026-12-04');

    const b102 = await repo.createBooking({
      guest_name: 'Yesterday 102',
      room_id: r102.id,
      guest_count: 1,
      check_in_date: '2026-12-02',
      check_out_date: '2026-12-04',
      expected_arrival_time: null,
      notes: null,
    });
    await repo.updateGuestStatus(b102.id, 'CHECKED_OUT', '2026-12-04');

    // Room 102 has a new guest arriving today (Dec 5)
    await repo.createBooking({
      guest_name: 'Arriving 102',
      room_id: r102.id,
      guest_count: 2,
      check_in_date: '2026-12-05',
      check_out_date: '2026-12-07',
      expected_arrival_time: '13:00',
      notes: null,
    });

    const source = await repo.getDashboardSourceData();
    const dec5 = computeDashboardData(
      source.rooms,
      source.bookings,
      source.cleaningTasks,
      '2026-12-05'
    );

    assert.deepEqual(
      dec5.pendingCleanings.map((i) => i.room.room_number),
      ['102', '101']
    );
    assert.equal(dec5.pendingCleanings[0].incomingBooking?.guest_name, 'Arriving 102');
    assert.equal(dec5.pendingCleanings[1].incomingBooking, null);
  } finally {
    repo.close();
  }
});

test('Atomic room change preserves history, blocks conflicts, and guards room deletion', async () => {
  const repo = createTestRepo();
  try {
    const r101 = await repo.createRoom({ room_number: '101', room_type: null, notes: null });
    const r105 = await repo.createRoom({ room_number: '105', room_type: null, notes: null });
    const r106 = await repo.createRoom({ room_number: '106', room_type: null, notes: null });

    const booking = await repo.createBooking({
      guest_name: 'Stefan Braun',
      room_id: r101.id,
      guest_count: 2,
      check_in_date: '2026-12-04',
      check_out_date: '2026-12-06',
      expected_arrival_time: '15:00',
      notes: null,
    });

    // Occupy 106 on overlapping dates
    await repo.createBooking({
      guest_name: 'Other Guest',
      room_id: r106.id,
      guest_count: 1,
      check_in_date: '2026-12-05',
      check_out_date: '2026-12-07',
      expected_arrival_time: null,
      notes: null,
    });

    // Moving to 106 must fail atomically
    await assert.rejects(
      () => repo.changeBookingRoom(booking.id, r106.id, 'Guest request'),
      (err: unknown) => err instanceof ConflictError
    );

    // Moving to 105 succeeds and records history + activity log
    const changed = await repo.changeBookingRoom(
      booking.id,
      r105.id,
      'Wrong room preparation'
    );
    assert.equal(changed.booking.room_id, r105.id);
    assert.equal(changed.history.old_room_id, r101.id);
    assert.equal(changed.history.new_room_id, r105.id);
    assert.equal(changed.history.reason, 'Wrong room preparation');

    const logs = await repo.listActivityLogs({ bookingId: booking.id });
    assert.ok(logs.some((l) => l.action_type === 'ROOM_ASSIGNMENT_CHANGED'));

    // Room 101 cannot be deleted because it has room_change_history
    await assert.rejects(
      () => repo.deleteRoom(r101.id),
      (err: unknown) => err instanceof ConflictError
    );
  } finally {
    repo.close();
  }
});
