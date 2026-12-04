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
