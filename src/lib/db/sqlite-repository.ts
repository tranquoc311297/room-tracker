import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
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
  ActivityActionType,
  ActivityEntityType,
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

function mapRoomRow(row: Record<string, unknown>): Room {
  return {
    id: String(row.id),
    room_number: String(row.room_number),
    room_type: row.room_type ? String(row.room_type) : null,
    notes: row.notes ? String(row.notes) : null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

function mapBookingRow(row: Record<string, unknown>): Booking {
  return {
    id: String(row.id),
    booking_code: row.booking_code ? String(row.booking_code) : null,
    booking_source: (row.booking_source
      ? String(row.booking_source)
      : 'EXTERNAL') as BookingSource,
    guest_name: String(row.guest_name),
    room_id: String(row.room_id),
    guest_count: Number(row.guest_count),
    check_in_date: String(row.check_in_date),
    check_out_date: String(row.check_out_date),
    expected_arrival_time: row.expected_arrival_time
      ? String(row.expected_arrival_time)
      : null,
    actual_check_in_at: row.actual_check_in_at
      ? String(row.actual_check_in_at)
      : null,
    actual_check_out_at: row.actual_check_out_at
      ? String(row.actual_check_out_at)
      : null,
    guest_status: String(row.guest_status) as GuestStatus,
    is_cancelled: Boolean(row.is_cancelled),
    cancelled_at: row.cancelled_at ? String(row.cancelled_at) : null,
    notes: row.notes ? String(row.notes) : null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

function mapCleaningTaskRow(row: Record<string, unknown>): CleaningTask {
  return {
    id: String(row.id),
    room_id: String(row.room_id),
    booking_id: String(row.booking_id),
    guest_name: String(row.guest_name),
    checkout_date: String(row.checkout_date),
    cleaning_status: String(row.cleaning_status) as CleaningStatus,
    created_at: String(row.created_at),
    completed_at: row.completed_at ? String(row.completed_at) : null,
    notes: row.notes ? String(row.notes) : null,
  };
}

export class SqliteRoomTrackerRepository implements RoomTrackerRepository {
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.migrate();
  }

  close(): void {
    this.db.close();
  }

  private migrate(): void {
    this.db.exec(`
      create table if not exists rooms (
        id text primary key,
        room_number text not null unique,
        room_type text,
        notes text,
        created_at text not null,
        updated_at text not null
      );

      create table if not exists bookings (
        id text primary key,
        booking_code text,
        booking_source text not null default 'EXTERNAL'
          check (booking_source in ('BOOKING_COM', 'WEB', 'EXTERNAL')),
        guest_name text not null,
        room_id text not null references rooms(id) on delete restrict,
        guest_count integer not null check (guest_count >= 1),
        check_in_date text not null,
        check_out_date text not null,
        expected_arrival_time text,
        actual_check_in_at text,
        actual_check_out_at text,
        guest_status text not null default 'EXPECTED'
          check (guest_status in ('EXPECTED', 'CHECKED_IN', 'CHECKED_OUT', 'NO_SHOW')),
        is_cancelled integer not null default 0,
        cancelled_at text,
        notes text,
        created_at text not null,
        updated_at text not null,
        check (check_out_date > check_in_date)
      );

      create table if not exists cleaning_tasks (
        id text primary key,
        room_id text not null references rooms(id) on delete restrict,
        booking_id text not null references bookings(id) on delete restrict,
        guest_name text not null,
        checkout_date text not null,
        cleaning_status text not null default 'NOT_CLEANED'
          check (cleaning_status in ('NOT_CLEANED', 'CLEANED')),
        created_at text not null,
        completed_at text,
        notes text,
        unique (booking_id)
      );

      create table if not exists room_change_history (
        id text primary key,
        booking_id text not null references bookings(id) on delete cascade,
        old_room_id text not null references rooms(id) on delete restrict,
        new_room_id text not null references rooms(id) on delete restrict,
        reason text,
        changed_at text not null
      );

      create table if not exists activity_logs (
        id text primary key,
        action_type text not null,
        entity_type text not null,
        entity_id text not null,
        room_id text references rooms(id) on delete set null,
        booking_id text references bookings(id) on delete set null,
        previous_value text,
        new_value text,
        reason text,
        created_at text not null
      );
    `);

    const cols = this.db.prepare('pragma table_info(bookings)').all();
    const colNames = new Set(cols.map((c) => String(c.name)));
    if (!colNames.has('booking_code')) {
      this.db.exec('alter table bookings add column booking_code text;');
    }
    if (!colNames.has('booking_source')) {
      this.db.exec(
        "alter table bookings add column booking_source text not null default 'EXTERNAL';"
      );
    }
    this.db.exec(`
      create unique index if not exists idx_bookings_unique_code
        on bookings (lower(trim(booking_code)))
        where booking_code is not null and is_cancelled = 0;
    `);
  }

  private withTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const result = fn();
      this.db.exec('COMMIT;');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }
  }

  private insertActivityLog(params: {
    actionType: ActivityActionType;
    entityType: ActivityEntityType;
    entityId: string;
    roomId: string | null;
    bookingId: string | null;
    previousValue?: string | null;
    newValue?: string | null;
    reason?: string | null;
    createdAt?: string;
  }): void {
    const now = params.createdAt ?? new Date().toISOString();
    this.db
      .prepare(
        `insert into activity_logs (
          id, action_type, entity_type, entity_id, room_id, booking_id, previous_value, new_value, reason, created_at
        ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        randomUUID(),
        params.actionType,
        params.entityType,
        params.entityId,
        params.roomId,
        params.bookingId,
        params.previousValue ?? null,
        params.newValue ?? null,
        params.reason ?? null,
        now
      );
  }

  async listRooms(): Promise<Room[]> {
    const rows = this.db
      .prepare('select * from rooms order by room_number asc')
      .all();
    return rows.map(mapRoomRow);
  }

  async getRoom(id: string): Promise<Room | null> {
    const row = this.db.prepare('select * from rooms where id = ?').get(id);
    return row ? mapRoomRow(row) : null;
  }

  async createRoom(input: RoomInput): Promise<Room> {
    const now = new Date().toISOString();
    const id = randomUUID();
    try {
      this.db
        .prepare(
          'insert into rooms (id, room_number, room_type, notes, created_at, updated_at) values (?, ?, ?, ?, ?, ?)'
        )
        .run(
          id,
          input.room_number,
          input.room_type ?? null,
          input.notes ?? null,
          now,
          now
        );
    } catch (err) {
      if (String(err).includes('UNIQUE')) {
        throw new ConflictError(`Room "${input.room_number}" already exists.`);
      }
      throw err;
    }
    const created = await this.getRoom(id);
    if (!created) throw new NotFoundError('Room not found');
    return created;
  }

  async updateRoom(id: string, input: RoomInput): Promise<Room> {
    const existing = await this.getRoom(id);
    if (!existing) throw new NotFoundError('Room not found');
    const now = new Date().toISOString();
    try {
      this.db
        .prepare(
          'update rooms set room_number = ?, room_type = ?, notes = ?, updated_at = ? where id = ?'
        )
        .run(
          input.room_number,
          input.room_type ?? null,
          input.notes ?? null,
          now,
          id
        );
    } catch (err) {
      if (String(err).includes('UNIQUE')) {
        throw new ConflictError(`Room "${input.room_number}" already exists.`);
      }
      throw err;
    }
    const updated = await this.getRoom(id);
    if (!updated) throw new NotFoundError('Room not found');
    return updated;
  }

  async deleteRoom(id: string): Promise<void> {
    const existing = await this.getRoom(id);
    if (!existing) throw new NotFoundError('Room not found');

    const hasBooking = this.db
      .prepare('select 1 from bookings where room_id = ? limit 1')
      .get(id);
    const hasTask = this.db
      .prepare('select 1 from cleaning_tasks where room_id = ? limit 1')
      .get(id);
    const hasHistory = this.db
      .prepare(
        'select 1 from room_change_history where old_room_id = ? or new_room_id = ? limit 1'
      )
      .get(id, id);

    if (hasBooking || hasTask || hasHistory) {
      throw new ConflictError(
        'Room cannot be deleted because it has active or historical bookings, cleaning tasks, or room change records.'
      );
    }

    this.db.prepare('delete from rooms where id = ?').run(id);
  }

  async listBookings(options?: {
    roomId?: string;
    includeCancelled?: boolean;
  }): Promise<BookingWithRoom[]> {
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (options?.roomId) {
      clauses.push('b.room_id = ?');
      params.push(options.roomId);
    }
    if (!options?.includeCancelled) {
      clauses.push('b.is_cancelled = 0');
    }

    const whereSql = clauses.length > 0 ? `where ${clauses.join(' and ')}` : '';
    const rows = this.db
      .prepare(
        `select b.*, r.room_number, r.room_type
         from bookings b
         inner join rooms r on r.id = b.room_id
         ${whereSql}
         order by b.check_in_date asc, r.room_number asc`
      )
      .all(...params);

    return rows.map((row) => ({
      ...mapBookingRow(row),
      room_number: String(row.room_number),
      room_type: row.room_type ? String(row.room_type) : null,
    }));
  }

  async getBooking(id: string): Promise<BookingWithRoom | null> {
    const row = this.db
      .prepare(
        `select b.*, r.room_number, r.room_type
         from bookings b
         inner join rooms r on r.id = b.room_id
         where b.id = ?`
      )
      .get(id);
    if (!row) return null;
    return {
      ...mapBookingRow(row),
      room_number: String(row.room_number),
      room_type: row.room_type ? String(row.room_type) : null,
    };
  }

  async createBooking(input: BookingInput): Promise<Booking> {
    return this.withTransaction(() => {
      const roomRow = this.db
        .prepare('select * from rooms where id = ?')
        .get(input.room_id);
      if (!roomRow) throw new NotFoundError('Selected room not found');
      const room = mapRoomRow(roomRow);

      if (input.booking_code) {
        const allActive = this.db
          .prepare(
            `select b.*, r.room_number
             from bookings b
             inner join rooms r on r.id = b.room_id
             where b.is_cancelled = 0`
          )
          .all();
        const mapped = allActive.map((r) => ({
          ...mapBookingRow(r),
          room_number: String(r.room_number),
        }));
        const dup = findDuplicateBookingCode(mapped, input.booking_code);
        if (dup) {
          const dupWithRoom = mapped.find((m) => m.id === dup.id) ?? dup;
          throw new ConflictError(
            buildDuplicateCodeMessage(dupWithRoom),
            [dupWithRoom]
          );
        }
      }

      const roomBookings = this.db
        .prepare('select * from bookings where room_id = ?')
        .all(input.room_id)
        .map(mapBookingRow);
      const conflicts = findBookingConflicts(
        roomBookings,
        input.room_id,
        input.check_in_date,
        input.check_out_date
      );
      if (conflicts.length > 0) {
        throw new ConflictError(
          buildOverlapConflictMessage(conflicts, room.room_number),
          conflicts.map((c) => ({ ...c, room_number: room.room_number }))
        );
      }

      const now = new Date().toISOString();
      const id = randomUUID();
      this.db
        .prepare(
          `insert into bookings (
            id, booking_code, booking_source, guest_name, room_id, guest_count, check_in_date, check_out_date,
            expected_arrival_time, actual_check_in_at, actual_check_out_at,
            guest_status, is_cancelled, cancelled_at, notes, created_at, updated_at
          ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, null, null, 'EXPECTED', 0, null, ?, ?, ?)`
        )
        .run(
          id,
          input.booking_code ?? null,
          input.booking_source,
          input.guest_name,
          input.room_id,
          input.guest_count,
          input.check_in_date,
          input.check_out_date,
          input.expected_arrival_time ?? null,
          input.notes ?? null,
          now,
          now
        );

      this.insertActivityLog({
        actionType: 'BOOKING_CREATED',
        entityType: 'BOOKING',
        entityId: id,
        roomId: room.id,
        bookingId: id,
        newValue: `Room ${room.room_number} · ${input.guest_name}${input.booking_code ? ` #${input.booking_code}` : ''} [${input.booking_source}] (${input.check_in_date} – ${input.check_out_date})`,
        createdAt: now,
      });

      const createdRow = this.db
        .prepare('select * from bookings where id = ?')
        .get(id);
      return mapBookingRow(createdRow!);
    });
  }

  async updateBooking(id: string, input: BookingInput): Promise<Booking> {
    return this.withTransaction(() => {
      const existingRow = this.db
        .prepare('select * from bookings where id = ?')
        .get(id);
      if (!existingRow) throw new NotFoundError('Booking not found');
      const existing = mapBookingRow(existingRow);

      const roomRow = this.db
        .prepare('select * from rooms where id = ?')
        .get(input.room_id);
      if (!roomRow) throw new NotFoundError('Selected room not found');
      const room = mapRoomRow(roomRow);

      if (!existing.is_cancelled && input.booking_code) {
        const allActive = this.db
          .prepare(
            `select b.*, r.room_number
             from bookings b
             inner join rooms r on r.id = b.room_id
             where b.is_cancelled = 0`
          )
          .all();
        const mapped = allActive.map((r) => ({
          ...mapBookingRow(r),
          room_number: String(r.room_number),
        }));
        const dup = findDuplicateBookingCode(mapped, input.booking_code, id);
        if (dup) {
          const dupWithRoom = mapped.find((m) => m.id === dup.id) ?? dup;
          throw new ConflictError(
            buildDuplicateCodeMessage(dupWithRoom),
            [dupWithRoom]
          );
        }
      }

      if (!existing.is_cancelled) {
        const roomBookings = this.db
          .prepare('select * from bookings where room_id = ?')
          .all(input.room_id)
          .map(mapBookingRow);
        const conflicts = findBookingConflicts(
          roomBookings,
          input.room_id,
          input.check_in_date,
          input.check_out_date,
          id
        );
        if (conflicts.length > 0) {
          throw new ConflictError(
            buildOverlapConflictMessage(conflicts, room.room_number),
            conflicts.map((c) => ({ ...c, room_number: room.room_number }))
          );
        }
      }

      const now = new Date().toISOString();
      this.db
        .prepare(
          `update bookings set
            booking_code = ?, booking_source = ?, guest_name = ?, room_id = ?, guest_count = ?, check_in_date = ?,
            check_out_date = ?, expected_arrival_time = ?, notes = ?, updated_at = ?
          where id = ?`
        )
        .run(
          input.booking_code ?? null,
          input.booking_source,
          input.guest_name,
          input.room_id,
          input.guest_count,
          input.check_in_date,
          input.check_out_date,
          input.expected_arrival_time ?? null,
          input.notes ?? null,
          now,
          id
        );

      this.insertActivityLog({
        actionType: 'BOOKING_EDITED',
        entityType: 'BOOKING',
        entityId: id,
        roomId: room.id,
        bookingId: id,
        previousValue: `${existing.guest_name} (${existing.check_in_date} – ${existing.check_out_date})`,
        newValue: `Room ${room.room_number} · ${input.guest_name} (${input.check_in_date} – ${input.check_out_date})`,
        createdAt: now,
      });

      const updatedRow = this.db
        .prepare('select * from bookings where id = ?')
        .get(id);
      return mapBookingRow(updatedRow!);
    });
  }

  async cancelBooking(id: string, reason: string | null): Promise<Booking> {
    return this.withTransaction(() => {
      const existingRow = this.db
        .prepare('select * from bookings where id = ?')
        .get(id);
      if (!existingRow) throw new NotFoundError('Booking not found');
      const existing = mapBookingRow(existingRow);

      const now = new Date().toISOString();
      const cancelledAt = existing.cancelled_at ?? now;

      this.db
        .prepare(
          'update bookings set is_cancelled = 1, cancelled_at = ?, updated_at = ? where id = ?'
        )
        .run(cancelledAt, now, id);

      if (!existing.is_cancelled) {
        this.insertActivityLog({
          actionType: 'BOOKING_CANCELLED',
          entityType: 'BOOKING',
          entityId: id,
          roomId: existing.room_id,
          bookingId: id,
          previousValue: existing.guest_status,
          newValue: 'CANCELLED',
          reason,
          createdAt: now,
        });
      }

      const updatedRow = this.db
        .prepare('select * from bookings where id = ?')
        .get(id);
      return mapBookingRow(updatedRow!);
    });
  }

  async deleteBooking(id: string): Promise<void> {
    return this.withTransaction(() => {
      const existingRow = this.db
        .prepare('select * from bookings where id = ?')
        .get(id);
      if (!existingRow) throw new NotFoundError('Booking not found');
      const existing = mapBookingRow(existingRow);

      const hasTask = this.db
        .prepare('select 1 from cleaning_tasks where booking_id = ? limit 1')
        .get(id);
      if (hasTask) {
        throw new ConflictError(
          'Cannot delete a booking that has cleaning task history. Cancel the booking instead.'
        );
      }

      this.insertActivityLog({
        actionType: 'BOOKING_CANCELLED',
        entityType: 'BOOKING',
        entityId: id,
        roomId: existing.room_id,
        bookingId: null,
        previousValue: `${existing.guest_name} (${existing.check_in_date} – ${existing.check_out_date})`,
        newValue: 'DELETED',
      });

      this.db.prepare('delete from bookings where id = ?').run(id);
    });
  }

  async updateGuestStatus(
    bookingId: string,
    newStatus: GuestStatus,
    checkoutDate: string
  ): Promise<{ booking: Booking; cleaningTask: CleaningTask | null }> {
    return this.withTransaction(() => {
      const existingRow = this.db
        .prepare('select * from bookings where id = ?')
        .get(bookingId);
      if (!existingRow) throw new NotFoundError('Booking not found');
      const existing = mapBookingRow(existingRow);

      if (existing.is_cancelled) {
        throw new ValidationError('Cannot update status of a cancelled booking');
      }

      const roomRow = this.db
        .prepare('select * from rooms where id = ?')
        .get(existing.room_id);
      const room = roomRow ? mapRoomRow(roomRow) : null;

      const now = new Date().toISOString();
      const actualCheckInAt =
        newStatus === 'CHECKED_IN'
          ? (existing.actual_check_in_at ?? now)
          : existing.actual_check_in_at;
      const actualCheckOutAt =
        newStatus === 'CHECKED_OUT'
          ? (existing.actual_check_out_at ?? now)
          : existing.actual_check_out_at;

      this.db
        .prepare(
          `update bookings set
            guest_status = ?, actual_check_in_at = ?, actual_check_out_at = ?, updated_at = ?
          where id = ?`
        )
        .run(newStatus, actualCheckInAt, actualCheckOutAt, now, bookingId);

      if (existing.guest_status !== newStatus) {
        const actionType: ActivityActionType =
          newStatus === 'CHECKED_IN'
            ? 'GUEST_CHECKED_IN'
            : newStatus === 'CHECKED_OUT'
              ? 'GUEST_CHECKED_OUT'
              : 'BOOKING_EDITED';

        this.insertActivityLog({
          actionType,
          entityType: 'BOOKING',
          entityId: bookingId,
          roomId: existing.room_id,
          bookingId,
          previousValue: existing.guest_status,
          newValue: newStatus,
          createdAt: now,
        });
      }

      let cleaningTask: CleaningTask | null = null;
      if (newStatus === 'CHECKED_OUT') {
        const existingTaskRow = this.db
          .prepare('select * from cleaning_tasks where booking_id = ?')
          .get(bookingId);

        if (existingTaskRow) {
          cleaningTask = mapCleaningTaskRow(existingTaskRow);
        } else {
          const taskId = randomUUID();
          this.db
            .prepare(
              `insert into cleaning_tasks (
                id, room_id, booking_id, guest_name, checkout_date, cleaning_status, created_at, completed_at, notes
              ) values (?, ?, ?, ?, ?, 'NOT_CLEANED', ?, null, null)`
            )
            .run(
              taskId,
              existing.room_id,
              bookingId,
              existing.guest_name,
              checkoutDate,
              now
            );

          this.insertActivityLog({
            actionType: 'CLEANING_TASK_CREATED',
            entityType: 'CLEANING_TASK',
            entityId: taskId,
            roomId: existing.room_id,
            bookingId,
            newValue: `Room ${room?.room_number ?? existing.room_id} · NOT_CLEANED (${checkoutDate})`,
            createdAt: now,
          });

          const taskRow = this.db
            .prepare('select * from cleaning_tasks where id = ?')
            .get(taskId);
          cleaningTask = mapCleaningTaskRow(taskRow!);
        }
      }

      const updatedRow = this.db
        .prepare('select * from bookings where id = ?')
        .get(bookingId);
      return {
        booking: mapBookingRow(updatedRow!),
        cleaningTask,
      };
    });
  }

  async changeBookingRoom(
    bookingId: string,
    newRoomId: string,
    reason: string | null
  ): Promise<{ booking: Booking; history: RoomChangeHistory }> {
    return this.withTransaction(() => {
      const bookingRow = this.db
        .prepare('select * from bookings where id = ?')
        .get(bookingId);
      if (!bookingRow) throw new NotFoundError('Booking not found');
      const booking = mapBookingRow(bookingRow);

      if (booking.is_cancelled) {
        throw new ValidationError('Cannot change room of a cancelled booking');
      }
      if (booking.room_id === newRoomId) {
        throw new ValidationError('Booking is already assigned to this room');
      }

      const oldRoomRow = this.db
        .prepare('select * from rooms where id = ?')
        .get(booking.room_id);
      const newRoomRow = this.db
        .prepare('select * from rooms where id = ?')
        .get(newRoomId);
      if (!oldRoomRow || !newRoomRow) {
        throw new NotFoundError('Target room not found');
      }
      const oldRoom = mapRoomRow(oldRoomRow);
      const newRoom = mapRoomRow(newRoomRow);

      const targetBookings = this.db
        .prepare('select * from bookings where room_id = ?')
        .all(newRoomId)
        .map(mapBookingRow);
      const conflicts = findBookingConflicts(
        targetBookings,
        newRoomId,
        booking.check_in_date,
        booking.check_out_date,
        bookingId
      );
      if (conflicts.length > 0) {
        throw new ConflictError(
          buildOverlapConflictMessage(conflicts, newRoom.room_number),
          conflicts.map((c) => ({ ...c, room_number: newRoom.room_number }))
        );
      }

      const now = new Date().toISOString();
      this.db
        .prepare('update bookings set room_id = ?, updated_at = ? where id = ?')
        .run(newRoomId, now, bookingId);

      const historyId = randomUUID();
      this.db
        .prepare(
          `insert into room_change_history (id, booking_id, old_room_id, new_room_id, reason, changed_at)
           values (?, ?, ?, ?, ?, ?)`
        )
        .run(historyId, bookingId, oldRoom.id, newRoom.id, reason, now);

      this.insertActivityLog({
        actionType: 'ROOM_ASSIGNMENT_CHANGED',
        entityType: 'BOOKING',
        entityId: bookingId,
        roomId: newRoom.id,
        bookingId,
        previousValue: oldRoom.room_number,
        newValue: newRoom.room_number,
        reason,
        createdAt: now,
      });

      const updatedBookingRow = this.db
        .prepare('select * from bookings where id = ?')
        .get(bookingId);
      const historyRow = this.db
        .prepare('select * from room_change_history where id = ?')
        .get(historyId);

      return {
        booking: mapBookingRow(updatedBookingRow!),
        history: {
          id: String(historyRow!.id),
          booking_id: String(historyRow!.booking_id),
          old_room_id: String(historyRow!.old_room_id),
          new_room_id: String(historyRow!.new_room_id),
          reason: historyRow!.reason ? String(historyRow!.reason) : null,
          changed_at: String(historyRow!.changed_at),
        },
      };
    });
  }

  async listCleaningTasks(status?: CleaningStatus): Promise<CleaningTaskWithRoom[]> {
    const whereSql = status ? 'where ct.cleaning_status = ?' : '';
    const params = status ? [status] : [];
    const rows = this.db
      .prepare(
        `select ct.*, r.room_number, r.room_type
         from cleaning_tasks ct
         inner join rooms r on r.id = ct.room_id
         ${whereSql}
         order by ct.checkout_date desc, ct.created_at desc`
      )
      .all(...params);

    return rows.map((row) => ({
      ...mapCleaningTaskRow(row),
      room_number: String(row.room_number),
      room_type: row.room_type ? String(row.room_type) : null,
    }));
  }

  async completeCleaningTask(taskId: string, notes: string | null): Promise<CleaningTask> {
    return this.withTransaction(() => {
      const row = this.db
        .prepare('select * from cleaning_tasks where id = ?')
        .get(taskId);
      if (!row) throw new NotFoundError('Cleaning task not found');
      const existing = mapCleaningTaskRow(row);

      if (existing.cleaning_status === 'CLEANED') {
        return existing;
      }

      const now = new Date().toISOString();
      const mergedNotes = notes ?? existing.notes;
      this.db
        .prepare(
          `update cleaning_tasks
           set cleaning_status = 'CLEANED', completed_at = ?, notes = ?
           where id = ?`
        )
        .run(now, mergedNotes, taskId);

      this.insertActivityLog({
        actionType: 'CLEANING_TASK_COMPLETED',
        entityType: 'CLEANING_TASK',
        entityId: taskId,
        roomId: existing.room_id,
        bookingId: existing.booking_id,
        previousValue: 'NOT_CLEANED',
        newValue: 'CLEANED',
        reason: notes,
        createdAt: now,
      });

      const updatedRow = this.db
        .prepare('select * from cleaning_tasks where id = ?')
        .get(taskId);
      return mapCleaningTaskRow(updatedRow!);
    });
  }

  async listRoomChangeHistory(
    bookingId?: string
  ): Promise<RoomChangeHistoryWithRooms[]> {
    const whereSql = bookingId ? 'where h.booking_id = ?' : '';
    const params = bookingId ? [bookingId] : [];
    const rows = this.db
      .prepare(
        `select h.*, r_old.room_number as old_room_number, r_new.room_number as new_room_number
         from room_change_history h
         inner join rooms r_old on r_old.id = h.old_room_id
         inner join rooms r_new on r_new.id = h.new_room_id
         ${whereSql}
         order by h.changed_at desc`
      )
      .all(...params);

    return rows.map((row) => ({
      id: String(row.id),
      booking_id: String(row.booking_id),
      old_room_id: String(row.old_room_id),
      new_room_id: String(row.new_room_id),
      reason: row.reason ? String(row.reason) : null,
      changed_at: String(row.changed_at),
      old_room_number: String(row.old_room_number),
      new_room_number: String(row.new_room_number),
    }));
  }

  async listActivityLogs(options?: {
    bookingId?: string;
    roomId?: string;
    limit?: number;
  }): Promise<ActivityLogWithContext[]> {
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (options?.bookingId) {
      clauses.push('l.booking_id = ?');
      params.push(options.bookingId);
    }
    if (options?.roomId) {
      clauses.push('l.room_id = ?');
      params.push(options.roomId);
    }

    const whereSql = clauses.length > 0 ? `where ${clauses.join(' and ')}` : '';
    const limit = options?.limit ?? 100;
    params.push(limit);

    const rows = this.db
      .prepare(
        `select l.*, r.room_number, b.guest_name
         from activity_logs l
         left join rooms r on r.id = l.room_id
         left join bookings b on b.id = l.booking_id
         ${whereSql}
         order by l.created_at desc
         limit ?`
      )
      .all(...params);

    return rows.map((row) => ({
      id: String(row.id),
      action_type: String(row.action_type) as ActivityActionType,
      entity_type: String(row.entity_type) as ActivityEntityType,
      entity_id: String(row.entity_id),
      room_id: row.room_id ? String(row.room_id) : null,
      booking_id: row.booking_id ? String(row.booking_id) : null,
      previous_value: row.previous_value ? String(row.previous_value) : null,
      new_value: row.new_value ? String(row.new_value) : null,
      reason: row.reason ? String(row.reason) : null,
      created_at: String(row.created_at),
      room_number: row.room_number ? String(row.room_number) : null,
      guest_name: row.guest_name ? String(row.guest_name) : null,
    }));
  }

  async getDashboardSourceData(): Promise<{
    rooms: Room[];
    bookings: Booking[];
    cleaningTasks: CleaningTask[];
  }> {
    const rooms = this.db.prepare('select * from rooms').all().map(mapRoomRow);
    const bookings = this.db
      .prepare('select * from bookings where is_cancelled = 0')
      .all()
      .map(mapBookingRow);
    const cleaningTasks = this.db
      .prepare('select * from cleaning_tasks')
      .all()
      .map(mapCleaningTaskRow);

    return { rooms, bookings, cleaningTasks };
  }
}
