import type {
  ActivityLogWithContext,
  Booking,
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

export interface RoomTrackerRepository {
  // Rooms
  listRooms(): Promise<Room[]>;
  getRoom(id: string): Promise<Room | null>;
  createRoom(input: RoomInput): Promise<Room>;
  updateRoom(id: string, input: RoomInput): Promise<Room>;
  deleteRoom(id: string): Promise<void>;

  // Bookings
  listBookings(options?: {
    roomId?: string;
    includeCancelled?: boolean;
  }): Promise<BookingWithRoom[]>;
  getBooking(id: string): Promise<BookingWithRoom | null>;
  createBooking(input: BookingInput): Promise<Booking>;
  updateBooking(id: string, input: BookingInput): Promise<Booking>;
  cancelBooking(id: string, reason: string | null): Promise<Booking>;
  deleteBooking(id: string): Promise<void>;

  // Guest status & room change
  updateGuestStatus(
    bookingId: string,
    newStatus: GuestStatus,
    checkoutDate: string
  ): Promise<{ booking: Booking; cleaningTask: CleaningTask | null }>;

  changeBookingRoom(
    bookingId: string,
    newRoomId: string,
    reason: string | null
  ): Promise<{ booking: Booking; history: RoomChangeHistory }>;

  // Cleaning tasks
  listCleaningTasks(status?: CleaningStatus): Promise<CleaningTaskWithRoom[]>;
  completeCleaningTask(taskId: string, notes: string | null): Promise<CleaningTask>;

  // History & logs
  listRoomChangeHistory(bookingId?: string): Promise<RoomChangeHistoryWithRooms[]>;
  listActivityLogs(options?: {
    bookingId?: string;
    roomId?: string;
    limit?: number;
  }): Promise<ActivityLogWithContext[]>;

  // Raw snapshot for dashboard calculation
  getDashboardSourceData(): Promise<{
    rooms: Room[];
    bookings: Booking[];
    cleaningTasks: CleaningTask[];
  }>;
}
