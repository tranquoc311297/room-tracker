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
import { bookingInputSchema, type BookingInput } from '../src/lib/validation';

function createTestRepo() {
  return new SqliteRoomTrackerRepository(':memory:');
}

function makeInput(
  overrides: Partial<BookingInput> &
    Pick<BookingInput, 'guest_name' | 'room_id' | 'check_in_date' | 'check_out_date'>
): BookingInput {
  return {
    booking_code: null,
    booking_source: 'EXTERNAL',
    guest_count: 1,
    expected_arrival_time: null,
    notes: null,
    ...overrides,
  };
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

test('Booking code, source channels, duplicate code check, and detailed overlap errors', async () => {
  const repo = createTestRepo();
  try {
    const room101 = await repo.createRoom({
      room_number: '101',
      room_type: 'Single',
      notes: null,
    });
    const room102 = await repo.createRoom({
      room_number: '102',
      room_type: 'Double',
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

    const b1 = await repo.createBooking(
      makeInput({
        booking_code: 'LDG-1001',
        booking_source: 'BOOKING_COM',
        guest_name: 'Anna Becker',
        room_id: room101.id,
        guest_count: 2,
        check_in_date: '2026-12-04',
        check_out_date: '2026-12-06',
        expected_arrival_time: '15:00',
      })
    );
    assert.equal(b1.guest_status, 'EXPECTED');
    assert.equal(b1.booking_code, 'LDG-1001');
    assert.equal(b1.booking_source, 'BOOKING_COM');

    // Duplicate booking code in another room must fail with ConflictError mentioning code, guest, room, and dates
    await assert.rejects(
      () =>
        repo.createBooking(
          makeInput({
            booking_code: 'ldg-1001',
            booking_source: 'WEB',
            guest_name: 'Duplicate Guest',
            room_id: room102.id,
            check_in_date: '2026-12-10',
            check_out_date: '2026-12-12',
          })
        ),
      (err: unknown) =>
        err instanceof ConflictError &&
        err.message.includes('LDG-1001') &&
        err.message.includes('Anna Becker') &&
        err.message.includes('Room 101') &&
        err.message.includes('04.12.2026') &&
        err.message.includes('06.12.2026')
    );

    // Overlapping dates must fail with ConflictError mentioning code, guest, and dates
    await assert.rejects(
      () =>
        repo.createBooking(
          makeInput({
            booking_code: 'LDG-1002',
            booking_source: 'WEB',
            guest_name: 'Lukas Meyer',
            room_id: room101.id,
            check_in_date: '2026-12-05',
            check_out_date: '2026-12-07',
          })
        ),
      (err: unknown) =>
        err instanceof ConflictError &&
        err.message.includes('LDG-1001') &&
        err.message.includes('Anna Becker') &&
        err.message.includes('04.12.2026') &&
        err.message.includes('06.12.2026')
    );

    // Same-day turnover (checkout 06.12 -> checkin 06.12) MUST be allowed
    const b2 = await repo.createBooking(
      makeInput({
        booking_code: 'WEB-2002',
        booking_source: 'WEB',
        guest_name: 'Lukas Meyer',
        room_id: room101.id,
        check_in_date: '2026-12-06',
        check_out_date: '2026-12-08',
        expected_arrival_time: '16:30',
      })
    );
    assert.equal(b2.check_in_date, '2026-12-06');
    assert.equal(b2.booking_source, 'WEB');

    // Cancelling frees both the date slot and booking code
    await repo.cancelBooking(b1.id, 'Guest changed plans');
    const b3 = await repo.createBooking(
      makeInput({
        booking_code: 'LDG-1001',
        booking_source: 'EXTERNAL',
        guest_name: 'Jonas Klein',
        room_id: room101.id,
        check_in_date: '2026-12-04',
        check_out_date: '2026-12-06',
      })
    );
    assert.equal(b3.guest_name, 'Jonas Klein');
    assert.equal(b3.booking_source, 'EXTERNAL');

    // Multiple EXTERNAL bookings with empty/null booking_code must be allowed without duplicate-code error
    const ext1 = await repo.createBooking(
      makeInput({
        booking_code: null,
        booking_source: 'EXTERNAL',
        guest_name: 'Walk-in One',
        room_id: room102.id,
        check_in_date: '2026-12-10',
        check_out_date: '2026-12-12',
      })
    );
    const ext2 = await repo.createBooking(
      makeInput({
        booking_code: null,
        booking_source: 'EXTERNAL',
        guest_name: 'Walk-in Two',
        room_id: room102.id,
        check_in_date: '2026-12-12',
        check_out_date: '2026-12-14',
      })
    );
    assert.equal(ext1.booking_code, null);
    assert.equal(ext2.booking_code, null);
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

    const b1 = await repo.createBooking(
      makeInput({
        guest_name: 'First Guest',
        room_id: room101.id,
        check_in_date: '2026-12-01',
        check_out_date: '2026-12-04',
      })
    );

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
    const b2 = await repo.createBooking(
      makeInput({
        guest_name: 'Second Guest',
        room_id: room101.id,
        guest_count: 2,
        check_in_date: '2026-12-04',
        check_out_date: '2026-12-05',
      })
    );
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
    const b101 = await repo.createBooking(
      makeInput({
        guest_name: 'Guest 101 Out',
        room_id: r101.id,
        check_in_date: '2026-12-02',
        check_out_date: '2026-12-04',
      })
    );
    await repo.updateGuestStatus(b101.id, 'CHECKED_IN', '2026-12-04');
    await repo.updateGuestStatus(b101.id, 'CHECKED_OUT', '2026-12-04');

    // Room 102: Dec 4 checkout AND new check-in (cleaned on Dec 4)
    const b102Out = await repo.createBooking(
      makeInput({
        guest_name: 'Guest 102 Out',
        room_id: r102.id,
        guest_count: 2,
        check_in_date: '2026-12-01',
        check_out_date: '2026-12-04',
      })
    );
    const b102In = await repo.createBooking(
      makeInput({
        booking_code: 'LDG-102',
        booking_source: 'BOOKING_COM',
        guest_name: 'Guest 102 In',
        room_id: r102.id,
        guest_count: 2,
        check_in_date: '2026-12-04',
        check_out_date: '2026-12-07',
        expected_arrival_time: '15:00',
      })
    );

    // Room 103: Dec 4 check-in only
    await repo.createBooking(
      makeInput({
        booking_code: 'WEB-103',
        booking_source: 'WEB',
        guest_name: 'Guest 103 In',
        room_id: r103.id,
        check_in_date: '2026-12-04',
        check_out_date: '2026-12-06',
        expected_arrival_time: '14:00',
      })
    );

    // Room 104: Guest staying Dec 2 -> Dec 5
    const b104 = await repo.createBooking(
      makeInput({
        guest_name: 'Guest 104 Staying',
        room_id: r104.id,
        guest_count: 2,
        check_in_date: '2026-12-02',
        check_out_date: '2026-12-05',
      })
    );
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

    // Complete Room 102 turnover on Dec 4
    const out102 = await repo.updateGuestStatus(
      b102Out.id,
      'CHECKED_OUT',
      '2026-12-04'
    );
    await repo.completeCleaningTask(out102.cleaningTask!.id, null);
    await repo.updateGuestStatus(b102In.id, 'CHECKED_IN', '2026-12-04');

    // Advance to December 5
    source = await repo.getDashboardSourceData();
    const dec5 = computeDashboardData(
      source.rooms,
      source.bookings,
      source.cleaningTasks,
      '2026-12-05'
    );

    assert.deepEqual(
      dec5.pendingCleanings.map((i) => i.room.room_number),
      ['101']
    );
    assert.equal(dec5.pendingCleanings[0].daysPending, 1);
    assert.equal(dec5.pendingCleanings[0].task.checkout_date, '2026-12-04');

    assert.deepEqual(
      dec5.occupiedRooms.map((i) => i.room.room_number),
      ['102', '103']
    );
    assert.deepEqual(
      dec5.normalCheckOuts.map((i) => i.room.room_number),
      ['104']
    );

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

    const b101 = await repo.createBooking(
      makeInput({
        guest_name: 'Yesterday 101',
        room_id: r101.id,
        check_in_date: '2026-12-02',
        check_out_date: '2026-12-04',
      })
    );
    await repo.updateGuestStatus(b101.id, 'CHECKED_OUT', '2026-12-04');

    const b102 = await repo.createBooking(
      makeInput({
        guest_name: 'Yesterday 102',
        room_id: r102.id,
        check_in_date: '2026-12-02',
        check_out_date: '2026-12-04',
      })
    );
    await repo.updateGuestStatus(b102.id, 'CHECKED_OUT', '2026-12-04');

    await repo.createBooking(
      makeInput({
        guest_name: 'Arriving 102',
        room_id: r102.id,
        guest_count: 2,
        check_in_date: '2026-12-05',
        check_out_date: '2026-12-07',
        expected_arrival_time: '13:00',
      })
    );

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

    const booking = await repo.createBooking(
      makeInput({
        booking_code: 'LDG-555',
        booking_source: 'BOOKING_COM',
        guest_name: 'Stefan Braun',
        room_id: r101.id,
        guest_count: 2,
        check_in_date: '2026-12-04',
        check_out_date: '2026-12-06',
        expected_arrival_time: '15:00',
      })
    );

    await repo.createBooking(
      makeInput({
        booking_code: 'WEB-666',
        booking_source: 'WEB',
        guest_name: 'Other Guest',
        room_id: r106.id,
        check_in_date: '2026-12-05',
        check_out_date: '2026-12-07',
      })
    );

    await assert.rejects(
      () => repo.changeBookingRoom(booking.id, r106.id, 'Guest request'),
      (err: unknown) =>
        err instanceof ConflictError &&
        err.message.includes('WEB-666') &&
        err.message.includes('Other Guest')
    );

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

    await assert.rejects(
      () => repo.deleteRoom(r101.id),
      (err: unknown) => err instanceof ConflictError
    );
  } finally {
    repo.close();
  }
});
