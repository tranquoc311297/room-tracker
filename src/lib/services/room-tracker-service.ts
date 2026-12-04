import { getRepository, getStorageMode } from '@/lib/db';
import { NotFoundError, ValidationError } from '@/lib/db/errors';
import { computeDashboardData } from '@/lib/domain/dashboard';
import { getBerlinTodayDate, isValidDateStr } from '@/lib/timezone';
import type {
  ActivityLogWithContext,
  Booking,
  BookingWithRoom,
  CleaningStatus,
  CleaningTask,
  CleaningTaskWithRoom,
  DashboardData,
  GuestStatus,
  Room,
  RoomChangeHistoryWithRooms,
} from '@/lib/types';
import {
  bookingInputSchema,
  cancelBookingSchema,
  changeRoomSchema,
  completeCleaningTaskSchema,
  roomInputSchema,
  updateGuestStatusSchema,
} from '@/lib/validation';

export function resolveTodayDate(dateOverride?: string | null): string {
  if (dateOverride) {
    if (!isValidDateStr(dateOverride)) {
      throw new ValidationError('Invalid date parameter (expected YYYY-MM-DD)');
    }
    return dateOverride;
  }
  return getBerlinTodayDate();
}

export async function getDashboardService(
  dateOverride?: string | null
): Promise<DashboardData & { storageMode: 'supabase' | 'local-sqlite' }> {
  const repo = getRepository();
  const todayDate = resolveTodayDate(dateOverride);
  const { rooms, bookings, cleaningTasks } = await repo.getDashboardSourceData();
  const dashboard = computeDashboardData(rooms, bookings, cleaningTasks, todayDate);
  return {
    ...dashboard,
    storageMode: getStorageMode(),
  };
}

export async function listRoomsService(): Promise<Room[]> {
  const rooms = await getRepository().listRooms();
  return [...rooms].sort((a, b) =>
    a.room_number.localeCompare(b.room_number, undefined, {
      numeric: true,
      sensitivity: 'base',
    })
  );
}

export async function createRoomService(raw: unknown): Promise<Room> {
  const input = roomInputSchema.parse(raw);
  return getRepository().createRoom(input);
}

export async function updateRoomService(id: string, raw: unknown): Promise<Room> {
  const input = roomInputSchema.parse(raw);
  return getRepository().updateRoom(id, input);
}

export async function deleteRoomService(id: string): Promise<void> {
  return getRepository().deleteRoom(id);
}

export async function getRoomDetailsService(roomId: string): Promise<{
  room: Room;
  bookings: BookingWithRoom[];
  cleaningTasks: CleaningTaskWithRoom[];
  activityLogs: ActivityLogWithContext[];
}> {
  const repo = getRepository();
  const room = await repo.getRoom(roomId);
  if (!room) throw new NotFoundError('Room not found');

  const [bookings, allTasks, activityLogs] = await Promise.all([
    repo.listBookings({ roomId, includeCancelled: true }),
    repo.listCleaningTasks(),
    repo.listActivityLogs({ roomId, limit: 50 }),
  ]);

  return {
    room,
    bookings,
    cleaningTasks: allTasks.filter((t) => t.room_id === roomId),
    activityLogs,
  };
}

export async function listBookingsService(options?: {
  roomId?: string;
  includeCancelled?: boolean;
}): Promise<BookingWithRoom[]> {
  return getRepository().listBookings(options);
}

export async function getBookingDetailsService(bookingId: string): Promise<{
  booking: BookingWithRoom;
  roomChangeHistory: RoomChangeHistoryWithRooms[];
  cleaningTasks: CleaningTaskWithRoom[];
  activityLogs: ActivityLogWithContext[];
}> {
  const repo = getRepository();
  const booking = await repo.getBooking(bookingId);
  if (!booking) throw new NotFoundError('Booking not found');

  const [roomChangeHistory, allTasks, activityLogs] = await Promise.all([
    repo.listRoomChangeHistory(bookingId),
    repo.listCleaningTasks(),
    repo.listActivityLogs({ bookingId, limit: 50 }),
  ]);

  return {
    booking,
    roomChangeHistory,
    cleaningTasks: allTasks.filter((t) => t.booking_id === bookingId),
    activityLogs,
  };
}

export async function createBookingService(raw: unknown): Promise<Booking> {
  const input = bookingInputSchema.parse(raw);
  return getRepository().createBooking(input);
}

export async function updateBookingService(
  id: string,
  raw: unknown
): Promise<Booking> {
  const input = bookingInputSchema.parse(raw);
  return getRepository().updateBooking(id, input);
}

export async function cancelBookingService(
  id: string,
  raw: unknown
): Promise<Booking> {
  const { reason } = cancelBookingSchema.parse(raw ?? {});
  return getRepository().cancelBooking(id, reason ?? null);
}

export async function deleteBookingService(id: string): Promise<void> {
  return getRepository().deleteBooking(id);
}

export async function updateGuestStatusService(
  bookingId: string,
  raw: unknown,
  dateOverride?: string | null
): Promise<{ booking: Booking; cleaningTask: CleaningTask | null }> {
  const { guest_status } = updateGuestStatusSchema.parse(raw);
  const checkoutDate = resolveTodayDate(dateOverride);
  return getRepository().updateGuestStatus(
    bookingId,
    guest_status as GuestStatus,
    checkoutDate
  );
}

export async function changeBookingRoomService(
  bookingId: string,
  raw: unknown
) {
  const { new_room_id, reason } = changeRoomSchema.parse(raw);
  return getRepository().changeBookingRoom(
    bookingId,
    new_room_id,
    reason ?? null
  );
}

export async function listCleaningTasksService(
  status?: CleaningStatus
): Promise<CleaningTaskWithRoom[]> {
  return getRepository().listCleaningTasks(status);
}

export async function completeCleaningTaskService(
  taskId: string,
  raw: unknown
): Promise<CleaningTask> {
  const { notes } = completeCleaningTaskSchema.parse(raw ?? {});
  return getRepository().completeCleaningTask(taskId, notes ?? null);
}

export async function listActivityLogsService(options?: {
  bookingId?: string;
  roomId?: string;
  limit?: number;
}): Promise<ActivityLogWithContext[]> {
  return getRepository().listActivityLogs(options);
}
