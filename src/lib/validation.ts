import { z } from 'zod';
import { isValidDateStr, isValidTimeStr } from '@/lib/timezone';

const optionalTrimmed = (maxLen: number) =>
  z
    .string()
    .max(maxLen)
    .optional()
    .nullable()
    .transform((v) => {
      if (v === null || v === undefined) return null;
      const trimmed = v.trim();
      return trimmed.length > 0 ? trimmed : null;
    });

export const roomInputSchema = z.object({
  room_number: z
    .string()
    .trim()
    .min(1, 'Room number or name is required')
    .max(30, 'Room number must be 30 characters or fewer'),
  room_type: optionalTrimmed(60),
  notes: optionalTrimmed(500),
});

export type RoomInput = z.infer<typeof roomInputSchema>;

export const bookingInputSchema = z
  .object({
    booking_code: optionalTrimmed(60),
    booking_source: z
      .enum(['BOOKING_COM', 'WEB', 'EXTERNAL'])
      .optional()
      .default('EXTERNAL'),
    guest_name: z
      .string()
      .trim()
      .min(1, 'Guest name is required')
      .max(120, 'Guest name must be 120 characters or fewer'),
    room_id: z.string().uuid('Please select a valid room'),
    guest_count: z.coerce
      .number()
      .int('Number of guests must be a whole number')
      .min(1, 'At least 1 guest is required')
      .max(20, 'Maximum 20 guests per booking'),
    check_in_date: z
      .string()
      .refine(isValidDateStr, 'Check-in date must be a valid date (YYYY-MM-DD)'),
    check_out_date: z
      .string()
      .refine(isValidDateStr, 'Check-out date must be a valid date (YYYY-MM-DD)'),
    expected_arrival_time: z
      .string()
      .optional()
      .nullable()
      .transform((v) => {
        if (!v) return null;
        const trimmed = v.trim();
        return trimmed.length > 0 ? trimmed : null;
      })
      .refine(
        (v) => v === null || isValidTimeStr(v),
        'Expected arrival time must be in 24-hour HH:MM format'
      ),
    notes: optionalTrimmed(1000),
  })
  .refine((data) => data.check_out_date > data.check_in_date, {
    message: 'Check-out date must be later than check-in date',
    path: ['check_out_date'],
  });

export type BookingInput = z.infer<typeof bookingInputSchema>;

export const updateGuestStatusSchema = z.object({
  guest_status: z.enum(['EXPECTED', 'CHECKED_IN', 'CHECKED_OUT', 'NO_SHOW']),
});

export const changeRoomSchema = z.object({
  new_room_id: z.string().uuid('Please select a valid target room'),
  reason: optionalTrimmed(200),
});

export const cancelBookingSchema = z.object({
  reason: optionalTrimmed(200),
});

export const completeCleaningTaskSchema = z.object({
  notes: optionalTrimmed(500),
});
