import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  AppError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '@/lib/db/errors';
import type { RoomTrackerRepository } from '@/lib/db/repository';
import {
  buildDuplicateCodeMessage,
  buildOverlapConflictMessage,
  findBookingConflicts,
  findDuplicateBookingCode,
} from '@/lib/domain/conflicts';
import type {
  ActivityLogWithContext,
  Booking,
  BookingSource,
  BookingWithRoom,
  CleaningStatus,
  CleaningTask,
  CleaningTaskWithRoom,
  GuestStatus,
  Room,
  RoomChangeHistory,
  RoomChangeHistoryWithRooms,
} from '@/lib/types';
import type { BookingInput, RoomInput } from '@/lib/validation';

function normalizeBooking<T extends Booking>(row: T): T {
  return {
    ...row,
    booking_code: row.booking_code ?? null,
    booking_source: (row.booking_source ?? 'EXTERNAL') as BookingSource,
  };
}

function mapPostgresError(
  error: { code?: string; message?: string; details?: string } | null
): never {
  const code = error?.code ?? '';
  const message = error?.message ?? 'Database operation failed';

  if (code === 'P0002') {
    throw new NotFoundError(message);
  }
  if (code === '23P01') {
    throw new ConflictError(
      message.startsWith('BOOKING_CONFLICT:')
        ? `Room already has an overlapping booking (${message.replace('BOOKING_CONFLICT:', '')})`
        : message
    );
  }
  if (code === '23505') {
    if (message.startsWith('DUPLICATE_CODE:')) {
      const [bCode, guest, fromDate, toDate] = message
        .replace('DUPLICATE_CODE:', '')
        .split('|');
      throw new ConflictError(
        buildDuplicateCodeMessage({
          booking_code: bCode || null,
          guest_name: guest || 'Unknown guest',
          check_in_date: fromDate || '',
          check_out_date: toDate || '',
        })
      );
    }
    throw new ConflictError('A record with this unique value already exists');
  }
  if (code === '23503') {
    throw new ConflictError(
      'Cannot complete operation because related historical records exist'
    );
  }
  if (code === '22023' || code === '23514') {
    throw new ValidationError(message);
  }
  throw new AppError(message, 500, 'DATABASE_ERROR', error?.details);
}

export class SupabaseRoomTrackerRepository implements RoomTrackerRepository {
  private readonly client: SupabaseClient;

  constructor(url: string, serviceRoleKey: string) {
    this.client = createClient(url, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  async listRooms(): Promise<Room[]> {
    const { data, error } = await this.client
      .from('rooms')
      .select('*')
      .order('room_number', { ascending: true });
    if (error) mapPostgresError(error);
    return (data ?? []) as Room[];
  }

  async getRoom(id: string): Promise<Room | null> {
    const { data, error } = await this.client
      .from('rooms')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) mapPostgresError(error);
    return (data as Room | null) ?? null;
  }

  async createRoom(input: RoomInput): Promise<Room> {
    const { data, error } = await this.client
      .from('rooms')
      .insert({
        room_number: input.room_number,
        room_type: input.room_type ?? null,
        notes: input.notes ?? null,
      })
      .select('*')
      .single();
    if (error) mapPostgresError(error);
    return data as Room;
  }

  async updateRoom(id: string, input: RoomInput): Promise<Room> {
    const { data, error } = await this.client
      .from('rooms')
      .update({
        room_number: input.room_number,
        room_type: input.room_type ?? null,
        notes: input.notes ?? null,
      })
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) mapPostgresError(error);
    if (!data) throw new NotFoundError('Room not found');
    return data as Room;
  }

  async deleteRoom(id: string): Promise<void> {
    const [bookingsRes, tasksRes, historyRes] = await Promise.all([
      this.client.from('bookings').select('id').eq('room_id', id).limit(1),
      this.client.from('cleaning_tasks').select('id').eq('room_id', id).limit(1),
      this.client
        .from('room_change_history')
        .select('id')
        .or(`old_room_id.eq.${id},new_room_id.eq.${id}`)
        .limit(1),
    ]);

    if (bookingsRes.error) mapPostgresError(bookingsRes.error);
    if (tasksRes.error) mapPostgresError(tasksRes.error);
    if (historyRes.error) mapPostgresError(historyRes.error);

    if (
      (bookingsRes.data?.length ?? 0) > 0 ||
      (tasksRes.data?.length ?? 0) > 0 ||
      (historyRes.data?.length ?? 0) > 0
    ) {
      throw new ConflictError(
        'Room cannot be deleted because it has active or historical bookings, cleaning tasks, or room change records.'
      );
    }

    const { error } = await this.client.from('rooms').delete().eq('id', id);
    if (error) mapPostgresError(error);
  }

  async listBookings(options?: {
    roomId?: string;
    includeCancelled?: boolean;
  }): Promise<BookingWithRoom[]> {
    let query = this.client
      .from('bookings')
      .select('*, rooms!inner(room_number, room_type)')
      .order('check_in_date', { ascending: true });

    if (options?.roomId) {
      query = query.eq('room_id', options.roomId);
    }
    if (!options?.includeCancelled) {
      query = query.eq('is_cancelled', false);
    }

    const { data, error } = await query;
    if (error) mapPostgresError(error);

    return ((data ?? []) as Array<Booking & { rooms: { room_number: string; room_type: string | null } }>).map(
      ({ rooms, ...booking }) => ({
        ...normalizeBooking(booking),
        room_number: rooms.room_number,
        room_type: rooms.room_type,
      })
    );
  }

  async getBooking(id: string): Promise<BookingWithRoom | null> {
    const { data, error } = await this.client
      .from('bookings')
      .select('*, rooms!inner(room_number, room_type)')
      .eq('id', id)
      .maybeSingle();
    if (error) mapPostgresError(error);
    if (!data) return null;

    const { rooms, ...booking } = data as Booking & {
      rooms: { room_number: string; room_type: string | null };
    };
    return {
      ...normalizeBooking(booking),
      room_number: rooms.room_number,
      room_type: rooms.room_type,
    };
  }

  async createBooking(input: BookingInput): Promise<Booking> {
    const { data, error } = await this.client.rpc('rpc_create_booking', {
      p_guest_name: input.guest_name,
      p_room_id: input.room_id,
      p_guest_count: input.guest_count,
      p_check_in_date: input.check_in_date,
      p_check_out_date: input.check_out_date,
      p_expected_arrival_time: input.expected_arrival_time ?? null,
      p_notes: input.notes ?? null,
      p_booking_code: input.booking_code ?? null,
      p_booking_source: input.booking_source,
    });
    if (error) {
      if (error.code === '23505') {
        const allActive = await this.listBookings({ includeCancelled: false });
        const dup = findDuplicateBookingCode(allActive, input.booking_code);
        if (dup) {
          throw new ConflictError(buildDuplicateCodeMessage(dup), [dup]);
        }
      }
      if (error.code === '23P01') {
        const [roomBookings, room] = await Promise.all([
          this.listBookings({ roomId: input.room_id }),
          this.getRoom(input.room_id),
        ]);
        const conflicts = findBookingConflicts(
          roomBookings,
          input.room_id,
          input.check_in_date,
          input.check_out_date
        );
        throw new ConflictError(
          buildOverlapConflictMessage(conflicts, room?.room_number),
          conflicts
        );
      }
      mapPostgresError(error);
    }
    return normalizeBooking(data as Booking);
  }

  async updateBooking(id: string, input: BookingInput): Promise<Booking> {
    const { data, error } = await this.client.rpc('rpc_update_booking', {
      p_booking_id: id,
      p_guest_name: input.guest_name,
      p_room_id: input.room_id,
      p_guest_count: input.guest_count,
      p_check_in_date: input.check_in_date,
      p_check_out_date: input.check_out_date,
      p_expected_arrival_time: input.expected_arrival_time ?? null,
      p_notes: input.notes ?? null,
      p_booking_code: input.booking_code ?? null,
      p_booking_source: input.booking_source,
    });
    if (error) {
      if (error.code === '23505') {
        const allActive = await this.listBookings({ includeCancelled: false });
        const dup = findDuplicateBookingCode(allActive, input.booking_code, id);
        if (dup) {
          throw new ConflictError(buildDuplicateCodeMessage(dup), [dup]);
        }
      }
      if (error.code === '23P01') {
        const [roomBookings, room] = await Promise.all([
          this.listBookings({ roomId: input.room_id }),
          this.getRoom(input.room_id),
        ]);
        const conflicts = findBookingConflicts(
          roomBookings,
          input.room_id,
          input.check_in_date,
          input.check_out_date,
          id
        );
        throw new ConflictError(
          buildOverlapConflictMessage(conflicts, room?.room_number),
          conflicts
        );
      }
      mapPostgresError(error);
    }
    return normalizeBooking(data as Booking);
  }

  async cancelBooking(id: string, reason: string | null): Promise<Booking> {
    const { data, error } = await this.client.rpc('rpc_cancel_booking', {
      p_booking_id: id,
      p_reason: reason,
    });
    if (error) mapPostgresError(error);
    return data as Booking;
  }

  async deleteBooking(id: string): Promise<void> {
    const { data: tasks, error: taskErr } = await this.client
      .from('cleaning_tasks')
      .select('id')
      .eq('booking_id', id)
      .limit(1);
    if (taskErr) mapPostgresError(taskErr);
    if ((tasks?.length ?? 0) > 0) {
      throw new ConflictError(
        'Cannot delete a booking that has cleaning task history. Cancel the booking instead.'
      );
    }

    const { error } = await this.client.from('bookings').delete().eq('id', id);
    if (error) mapPostgresError(error);
  }

  async updateGuestStatus(
    bookingId: string,
    newStatus: GuestStatus,
    checkoutDate: string
  ): Promise<{ booking: Booking; cleaningTask: CleaningTask | null }> {
    const { data, error } = await this.client.rpc('rpc_update_guest_status', {
      p_booking_id: bookingId,
      p_new_status: newStatus,
      p_checkout_date: checkoutDate,
    });
    if (error) mapPostgresError(error);
    const payload = data as {
      booking: Booking;
      cleaning_task: CleaningTask | null;
    };
    return {
      booking: payload.booking,
      cleaningTask: payload.cleaning_task ?? null,
    };
  }

  async changeBookingRoom(
    bookingId: string,
    newRoomId: string,
    reason: string | null
  ): Promise<{ booking: Booking; history: RoomChangeHistory }> {
    const { data, error } = await this.client.rpc('rpc_change_booking_room', {
      p_booking_id: bookingId,
      p_new_room_id: newRoomId,
      p_reason: reason,
    });
    if (error) {
      if (error.code === '23P01') {
        const [existing, roomBookings, targetRoom] = await Promise.all([
          this.getBooking(bookingId),
          this.listBookings({ roomId: newRoomId }),
          this.getRoom(newRoomId),
        ]);
        const conflicts = existing
          ? findBookingConflicts(
              roomBookings,
              newRoomId,
              existing.check_in_date,
              existing.check_out_date,
              bookingId
            )
          : [];
        throw new ConflictError(
          buildOverlapConflictMessage(conflicts, targetRoom?.room_number),
          conflicts
        );
      }
      mapPostgresError(error);
    }
    const payload = data as {
      booking: Booking;
      history: RoomChangeHistory;
    };
    return payload;
  }

  async listCleaningTasks(status?: CleaningStatus): Promise<CleaningTaskWithRoom[]> {
    let query = this.client
      .from('cleaning_tasks')
      .select('*, rooms!inner(room_number, room_type)')
      .order('checkout_date', { ascending: false })
      .order('created_at', { ascending: false });

    if (status) {
      query = query.eq('cleaning_status', status);
    }

    const { data, error } = await query;
    if (error) mapPostgresError(error);

    return ((data ?? []) as Array<CleaningTask & { rooms: { room_number: string; room_type: string | null } }>).map(
      ({ rooms, ...task }) => ({
        ...task,
        room_number: rooms.room_number,
        room_type: rooms.room_type,
      })
    );
  }

  async completeCleaningTask(taskId: string, notes: string | null): Promise<CleaningTask> {
    const { data, error } = await this.client.rpc('rpc_complete_cleaning_task', {
      p_task_id: taskId,
      p_notes: notes,
    });
    if (error) mapPostgresError(error);
    return data as CleaningTask;
  }

  async listRoomChangeHistory(
    bookingId?: string
  ): Promise<RoomChangeHistoryWithRooms[]> {
    let query = this.client
      .from('room_change_history')
      .select(
        '*, old_room:rooms!room_change_history_old_room_id_fkey(room_number), new_room:rooms!room_change_history_new_room_id_fkey(room_number)'
      )
      .order('changed_at', { ascending: false });

    if (bookingId) {
      query = query.eq('booking_id', bookingId);
    }

    const { data, error } = await query;
    if (error) mapPostgresError(error);

    return (
      (data ?? []) as Array<
        RoomChangeHistory & {
          old_room: { room_number: string };
          new_room: { room_number: string };
        }
      >
    ).map(({ old_room, new_room, ...row }) => ({
      ...row,
      old_room_number: old_room.room_number,
      new_room_number: new_room.room_number,
    }));
  }

  async listActivityLogs(options?: {
    bookingId?: string;
    roomId?: string;
    limit?: number;
  }): Promise<ActivityLogWithContext[]> {
    let query = this.client
      .from('activity_logs')
      .select('*, rooms(room_number), bookings(guest_name)')
      .order('created_at', { ascending: false })
      .limit(options?.limit ?? 100);

    if (options?.bookingId) {
      query = query.eq('booking_id', options.bookingId);
    }
    if (options?.roomId) {
      query = query.eq('room_id', options.roomId);
    }

    const { data, error } = await query;
    if (error) mapPostgresError(error);

    return (
      (data ?? []) as Array<
        ActivityLogWithContext & {
          rooms: { room_number: string } | null;
          bookings: { guest_name: string } | null;
        }
      >
    ).map(({ rooms, bookings, ...row }) => ({
      ...row,
      room_number: rooms?.room_number ?? null,
      guest_name: bookings?.guest_name ?? null,
    }));
  }

  async getDashboardSourceData(): Promise<{
    rooms: Room[];
    bookings: Booking[];
    cleaningTasks: CleaningTask[];
  }> {
    const [roomsRes, bookingsRes, tasksRes] = await Promise.all([
      this.client.from('rooms').select('*'),
      this.client.from('bookings').select('*').eq('is_cancelled', false),
      this.client.from('cleaning_tasks').select('*'),
    ]);

    if (roomsRes.error) mapPostgresError(roomsRes.error);
    if (bookingsRes.error) mapPostgresError(bookingsRes.error);
    if (tasksRes.error) mapPostgresError(tasksRes.error);

    return {
      rooms: (roomsRes.data ?? []) as Room[],
      bookings: (bookingsRes.data ?? []) as Booking[],
      cleaningTasks: (tasksRes.data ?? []) as CleaningTask[],
    };
  }
}
