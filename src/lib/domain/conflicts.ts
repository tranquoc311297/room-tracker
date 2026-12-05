import { formatGermanDate } from '@/lib/timezone';
import type { Booking } from '@/lib/types';

/**
 * Checks whether two date ranges [aStart, aEnd) and [bStart, bEnd) overlap.
 * Same-day checkout (aEnd === bStart) and check-in do NOT overlap.
 */
export function doDatesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string
): boolean {
  return aStart < bEnd && aEnd > bStart;
}

export function isActiveBooking(booking: Booking): boolean {
  return !booking.is_cancelled && booking.guest_status !== 'NO_SHOW';
}

export function findBookingConflicts(
  bookings: Booking[],
  roomId: string,
  checkInDate: string,
  checkOutDate: string,
  excludeBookingId?: string
): Booking[] {
  return bookings.filter((b) => {
    if (b.room_id !== roomId) return false;
    if (excludeBookingId && b.id === excludeBookingId) return false;
    if (!isActiveBooking(b)) return false;
    return doDatesOverlap(b.check_in_date, b.check_out_date, checkInDate, checkOutDate);
  });
}

export function findDuplicateBookingCode(
  bookings: Booking[],
  bookingCode: string | null | undefined,
  excludeBookingId?: string
): Booking | null {
  const normalized = bookingCode?.trim().toLowerCase();
  if (!normalized) return null;

  return (
    bookings.find((b) => {
      if (excludeBookingId && b.id === excludeBookingId) return false;
      if (b.is_cancelled) return false;
      return b.booking_code?.trim().toLowerCase() === normalized;
    }) ?? null
  );
}

export function formatBookingConflictSummary(
  booking: Pick<Booking, 'booking_code' | 'guest_name' | 'check_in_date' | 'check_out_date'>,
  roomNumber?: string | null
): string {
  const codePart = booking.booking_code
    ? `Booking code "${booking.booking_code}"`
    : 'No booking code';
  const roomPart = roomNumber ? `Room ${roomNumber}, ` : '';
  return `${codePart} (${roomPart}Guest: ${booking.guest_name}, from ${formatGermanDate(booking.check_in_date)} to ${formatGermanDate(booking.check_out_date)})`;
}

export function buildOverlapConflictMessage(
  conflicts: Array<
    Pick<Booking, 'booking_code' | 'guest_name' | 'check_in_date' | 'check_out_date'> & {
      room_number?: string | null;
    }
  >,
  fallbackRoomNumber?: string | null
): string {
  if (conflicts.length === 0) {
    return 'This room already has an overlapping active booking for the selected dates.';
  }
  const first = conflicts[0];
  const roomNumber = first.room_number ?? fallbackRoomNumber;
  return `Date conflict in ${roomNumber ? `Room ${roomNumber}` : 'this room'}: ${formatBookingConflictSummary(first)}.`;
}

export function buildDuplicateCodeMessage(
  existing: Pick<Booking, 'booking_code' | 'guest_name' | 'check_in_date' | 'check_out_date'> & {
    room_number?: string | null;
  },
  fallbackRoomNumber?: string | null
): string {
  const roomNumber = existing.room_number ?? fallbackRoomNumber;
  return `Duplicate booking code: ${formatBookingConflictSummary(existing, roomNumber)}.`;
}
