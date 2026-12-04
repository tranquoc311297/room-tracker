import { daysBetween } from '@/lib/timezone';
import { isActiveBooking } from '@/lib/domain/conflicts';
import type {
  Booking,
  CleaningTask,
  DashboardData,
  NormalCheckOutItem,
  OccupiedRoomItem,
  PendingCleaningItem,
  PrepareCheckInItem,
  Room,
  UrgentTurnoverItem,
} from '@/lib/types';

function compareRoomNumber(a: Room, b: Room): number {
  return a.room_number.localeCompare(b.room_number, undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

function compareTimeNullable(a: string | null, b: string | null): number {
  if (a && b) return a.localeCompare(b);
  if (a && !b) return -1;
  if (!a && b) return 1;
  return 0;
}

/**
 * Dynamically calculates today's room activities and cleaning priorities
 * from bookings and persisted cleaning tasks using Europe/Berlin today's date.
 */
export function computeDashboardData(
  rooms: Room[],
  bookings: Booking[],
  cleaningTasks: CleaningTask[],
  todayDate: string
): DashboardData {
  const sortedRooms = [...rooms].sort(compareRoomNumber);
  const activeBookings = bookings.filter(isActiveBooking);

  const urgentTurnovers: UrgentTurnoverItem[] = [];
  const pendingCleanings: PendingCleaningItem[] = [];
  const prepareCheckIns: PrepareCheckInItem[] = [];
  const normalCheckOuts: NormalCheckOutItem[] = [];
  const occupiedRooms: OccupiedRoomItem[] = [];

  const roomsWithActivity = new Set<string>();
  const roomsRequiringCleaning = new Set<string>();

  let checkInsTodayCount = 0;
  let checkOutsTodayCount = 0;

  for (const room of sortedRooms) {
    const roomBookings = activeBookings.filter((b) => b.room_id === room.id);
    const roomTasks = cleaningTasks.filter((t) => t.room_id === room.id);

    const pendingTasksForRoom = roomTasks
      .filter((t) => t.cleaning_status === 'NOT_CLEANED')
      .sort((a, b) => a.checkout_date.localeCompare(b.checkout_date));

    if (pendingTasksForRoom.length > 0) {
      roomsRequiringCleaning.add(room.id);
    }

    const completedTasksForRoom = roomTasks
      .filter((t) => t.cleaning_status === 'CLEANED' && t.completed_at)
      .sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''));

    const checkOutTodayBooking =
      roomBookings.find((b) => b.check_out_date === todayDate) ?? null;
    const checkInTodayBooking =
      roomBookings.find((b) => b.check_in_date === todayDate) ?? null;

    if (checkOutTodayBooking) checkOutsTodayCount += 1;
    if (checkInTodayBooking) checkInsTodayCount += 1;

    // A. URGENT – Same-day Check-in & Check-out
    if (checkOutTodayBooking && checkInTodayBooking) {
      roomsWithActivity.add(room.id);
      const todayTask =
        roomTasks.find((t) => t.booking_id === checkOutTodayBooking.id) ?? null;
      const activePendingTask = pendingTasksForRoom[0] ?? null;

      let cleaningState: UrgentTurnoverItem['cleaningState'] = 'AWAITING_CHECKOUT';
      if (activePendingTask) {
        cleaningState = 'NOT_CLEANED';
      } else if (todayTask?.cleaning_status === 'CLEANED') {
        cleaningState = 'CLEANED';
      }

      urgentTurnovers.push({
        room,
        outgoingBooking: checkOutTodayBooking,
        incomingBooking: checkInTodayBooking,
        cleaningTask: activePendingTask ?? todayTask,
        cleaningState,
      });

      // If there are any ADDITIONAL older pending cleaning tasks on this room, keep them visible too
      for (const extraTask of pendingTasksForRoom.slice(1)) {
        pendingCleanings.push({
          task: extraTask,
          room,
          incomingBooking: checkInTodayBooking,
          daysPending: Math.max(0, daysBetween(extraTask.checkout_date, todayDate)),
        });
      }
      continue;
    }

    // B. URGENT – Checked Out but Not Cleaned (persisted across days)
    if (pendingTasksForRoom.length > 0) {
      roomsWithActivity.add(room.id);
      for (const task of pendingTasksForRoom) {
        pendingCleanings.push({
          task,
          room,
          incomingBooking: checkInTodayBooking,
          daysPending: Math.max(0, daysBetween(task.checkout_date, todayDate)),
        });
      }

      // Check if another guest is staying in the room simultaneously (rare edge case)
      const staying = roomBookings.find(
        (b) =>
          b.guest_status !== 'CHECKED_OUT' &&
          b.check_in_date < todayDate &&
          b.check_out_date > todayDate
      );
      if (staying) {
        occupiedRooms.push({ room, booking: staying, arrivedToday: false });
      }
      continue;
    }

    // C. PREPARE – Check-in Only (no checkout today, no pending cleaning)
    if (checkInTodayBooking && !checkOutTodayBooking) {
      roomsWithActivity.add(room.id);
      if (checkInTodayBooking.guest_status === 'CHECKED_IN') {
        occupiedRooms.push({
          room,
          booking: checkInTodayBooking,
          arrivedToday: true,
        });
      } else {
        prepareCheckIns.push({
          room,
          booking: checkInTodayBooking,
          lastCompletedCleaningAt: completedTasksForRoom[0]?.completed_at ?? null,
        });
      }
      continue;
    }

    // D. NORMAL – Check-out Only (no check-in today, and no pending cleaning task)
    if (checkOutTodayBooking && !checkInTodayBooking) {
      roomsWithActivity.add(room.id);
      const todayTask =
        roomTasks.find((t) => t.booking_id === checkOutTodayBooking.id) ?? null;

      normalCheckOuts.push({
        room,
        booking: checkOutTodayBooking,
        cleaningTask: todayTask,
        cleaningState:
          todayTask?.cleaning_status === 'CLEANED' ? 'CLEANED' : 'AWAITING_CHECKOUT',
      });
      continue;
    }

    // E. OCCUPIED – Guest Staying
    const stayingBooking = roomBookings.find(
      (b) =>
        b.guest_status !== 'CHECKED_OUT' &&
        b.check_in_date < todayDate &&
        b.check_out_date > todayDate
    );
    if (stayingBooking) {
      roomsWithActivity.add(room.id);
      occupiedRooms.push({
        room,
        booking: stayingBooking,
        arrivedToday: false,
      });
    }
  }

  // Sort A: Pending cleaning first, then earliest expected arrival time, then room number
  urgentTurnovers.sort((a, b) => {
    const score = (s: UrgentTurnoverItem['cleaningState']) =>
      s === 'NOT_CLEANED' ? 0 : s === 'AWAITING_CHECKOUT' ? 1 : 2;
    const diff = score(a.cleaningState) - score(b.cleaningState);
    if (diff !== 0) return diff;
    const timeDiff = compareTimeNullable(
      a.incomingBooking.expected_arrival_time,
      b.incomingBooking.expected_arrival_time
    );
    if (timeDiff !== 0) return timeDiff;
    return compareRoomNumber(a.room, b.room);
  });

  // Sort B: Rooms with an incoming guest today MUST have higher priority than without
  pendingCleanings.sort((a, b) => {
    const aHasIncoming = a.incomingBooking ? 0 : 1;
    const bHasIncoming = b.incomingBooking ? 0 : 1;
    if (aHasIncoming !== bHasIncoming) return aHasIncoming - bHasIncoming;
    if (a.incomingBooking && b.incomingBooking) {
      const timeDiff = compareTimeNullable(
        a.incomingBooking.expected_arrival_time,
        b.incomingBooking.expected_arrival_time
      );
      if (timeDiff !== 0) return timeDiff;
    }
    const dateDiff = a.task.checkout_date.localeCompare(b.task.checkout_date);
    if (dateDiff !== 0) return dateDiff;
    return compareRoomNumber(a.room, b.room);
  });

  // Sort C: Earliest expected arrival time first, then room number
  prepareCheckIns.sort((a, b) => {
    const timeDiff = compareTimeNullable(
      a.booking.expected_arrival_time,
      b.booking.expected_arrival_time
    );
    if (timeDiff !== 0) return timeDiff;
    return compareRoomNumber(a.room, b.room);
  });

  // Sort D: Awaiting checkout before already cleaned, then room number
  normalCheckOuts.sort((a, b) => {
    if (a.cleaningState !== b.cleaningState) {
      return a.cleaningState === 'AWAITING_CHECKOUT' ? -1 : 1;
    }
    return compareRoomNumber(a.room, b.room);
  });

  // Occupied count includes staying rooms + any same-day turnover or pending-clean room whose incoming guest already checked in
  const occupiedRoomIds = new Set(occupiedRooms.map((item) => item.room.id));
  for (const t of urgentTurnovers) {
    if (t.incomingBooking.guest_status === 'CHECKED_IN') {
      occupiedRoomIds.add(t.room.id);
    }
  }
  for (const p of pendingCleanings) {
    if (p.incomingBooking?.guest_status === 'CHECKED_IN') {
      occupiedRoomIds.add(p.room.id);
    }
  }

  return {
    summary: {
      todayDate,
      checkInsTodayCount,
      checkOutsTodayCount,
      occupiedRoomsCount: occupiedRoomIds.size,
      roomsRequiringCleaningCount: roomsRequiringCleaning.size,
      totalRoomsCount: sortedRooms.length,
    },
    urgentTurnovers,
    pendingCleanings,
    prepareCheckIns,
    normalCheckOuts,
    occupiedRooms,
    noActivityRoomCount: Math.max(0, sortedRooms.length - roomsWithActivity.size),
  };
}
