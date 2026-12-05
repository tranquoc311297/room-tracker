export type GuestStatus = 'EXPECTED' | 'CHECKED_IN' | 'CHECKED_OUT' | 'NO_SHOW';

export type BookingSource = 'BOOKING_COM' | 'WEB' | 'EXTERNAL';

export const BOOKING_SOURCE_OPTIONS: ReadonlyArray<{
  value: BookingSource;
  label: string;
}> = [
  { value: 'BOOKING_COM', label: 'Booking.com' },
  { value: 'WEB', label: 'Web' },
  { value: 'EXTERNAL', label: 'External' },
];

export type CleaningStatus = 'NOT_CLEANED' | 'CLEANED';

export const ROOM_CHANGE_REASONS = [
  'Wrong room preparation',
  'Room maintenance',
  'Guest request',
  'Other',
] as const;

export type RoomChangeReason = (typeof ROOM_CHANGE_REASONS)[number];

export type ActivityActionType =
  | 'BOOKING_CREATED'
  | 'BOOKING_EDITED'
  | 'BOOKING_CANCELLED'
  | 'GUEST_CHECKED_IN'
  | 'GUEST_CHECKED_OUT'
  | 'ROOM_ASSIGNMENT_CHANGED'
  | 'CLEANING_TASK_CREATED'
  | 'CLEANING_TASK_COMPLETED';

export type ActivityEntityType = 'BOOKING' | 'ROOM' | 'CLEANING_TASK';

export interface Room {
  id: string;
  room_number: string;
  room_type: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface Booking {
  id: string;
  booking_code: string | null;
  booking_source: BookingSource;
  guest_name: string;
  room_id: string;
  guest_count: number;
  check_in_date: string; // YYYY-MM-DD
  check_out_date: string; // YYYY-MM-DD
  expected_arrival_time: string | null; // HH:MM (24h)
  actual_check_in_at: string | null;
  actual_check_out_at: string | null;
  guest_status: GuestStatus;
  is_cancelled: boolean;
  cancelled_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface BookingWithRoom extends Booking {
  room_number: string;
  room_type: string | null;
}

export interface CleaningTask {
  id: string;
  room_id: string;
  booking_id: string;
  guest_name: string;
  checkout_date: string; // YYYY-MM-DD
  cleaning_status: CleaningStatus;
  created_at: string;
  completed_at: string | null;
  notes: string | null;
}

export interface CleaningTaskWithRoom extends CleaningTask {
  room_number: string;
  room_type: string | null;
}

export interface RoomChangeHistory {
  id: string;
  booking_id: string;
  old_room_id: string;
  new_room_id: string;
  reason: string | null;
  changed_at: string;
}

export interface RoomChangeHistoryWithRooms extends RoomChangeHistory {
  old_room_number: string;
  new_room_number: string;
}

export interface ActivityLog {
  id: string;
  action_type: ActivityActionType;
  entity_type: ActivityEntityType;
  entity_id: string;
  room_id: string | null;
  booking_id: string | null;
  previous_value: string | null;
  new_value: string | null;
  reason: string | null;
  created_at: string;
}

export interface ActivityLogWithContext extends ActivityLog {
  room_number: string | null;
  guest_name: string | null;
}

export interface UrgentTurnoverItem {
  room: Room;
  outgoingBooking: Booking;
  incomingBooking: Booking;
  cleaningTask: CleaningTask | null;
  cleaningState: 'NOT_CLEANED' | 'CLEANED' | 'AWAITING_CHECKOUT';
}

export interface PendingCleaningItem {
  task: CleaningTask;
  room: Room;
  incomingBooking: Booking | null;
  daysPending: number;
}

export interface PrepareCheckInItem {
  room: Room;
  booking: Booking;
  lastCompletedCleaningAt: string | null;
}

export interface NormalCheckOutItem {
  room: Room;
  booking: Booking;
  cleaningTask: CleaningTask | null;
  cleaningState: 'CLEANED' | 'AWAITING_CHECKOUT';
}

export interface OccupiedRoomItem {
  room: Room;
  booking: Booking;
  arrivedToday: boolean;
}

export interface DashboardSummary {
  todayDate: string; // YYYY-MM-DD (Europe/Berlin)
  checkInsTodayCount: number;
  checkOutsTodayCount: number;
  occupiedRoomsCount: number;
  roomsRequiringCleaningCount: number;
  totalRoomsCount: number;
}

export interface DashboardData {
  summary: DashboardSummary;
  urgentTurnovers: UrgentTurnoverItem[];
  pendingCleanings: PendingCleaningItem[];
  prepareCheckIns: PrepareCheckInItem[];
  normalCheckOuts: NormalCheckOutItem[];
  occupiedRooms: OccupiedRoomItem[];
  noActivityRoomCount: number;
}
