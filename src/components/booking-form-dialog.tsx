'use client';

import { useState } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import { cn } from 'cn';
import { BookingCodeBadge, BookingSourceBadge } from '@/components/status-badges';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  addDaysToDateStr,
  formatGermanDate,
  getBerlinTodayDate,
} from '@/lib/timezone';
import type { Booking, BookingSource, Room } from '@/lib/types';

type ConflictBooking = Booking & { room_number?: string | null };

interface BookingFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rooms: Room[];
  booking?: Booking | null;
  defaultRoomId?: string;
  defaultCheckInDate?: string;
  onSaved: () => void;
}

const SOURCE_CARDS: ReadonlyArray<{
  value: BookingSource;
  label: string;
  sub: string;
  activeClass: string;
  idleClass: string;
  dotClass: string;
}> = [
  {
    value: 'BOOKING_COM',
    label: 'Booking.com',
    sub: 'Blue',
    activeClass: 'border-blue-700 bg-blue-600 text-white ring-2 ring-blue-300',
    idleClass: 'border-blue-200 bg-blue-50 text-blue-900 hover:bg-blue-100',
    dotClass: 'bg-blue-600',
  },
  {
    value: 'WEB',
    label: 'Web',
    sub: 'Yellow',
    activeClass: 'border-yellow-500 bg-yellow-400 text-neutral-950 ring-2 ring-yellow-200',
    idleClass: 'border-yellow-300 bg-yellow-50 text-yellow-950 hover:bg-yellow-100',
    dotClass: 'bg-yellow-400 border border-yellow-600',
  },
  {
    value: 'EXTERNAL',
    label: 'External',
    sub: 'Black',
    activeClass: 'border-neutral-950 bg-neutral-900 text-white ring-2 ring-neutral-400',
    idleClass: 'border-neutral-300 bg-neutral-100 text-neutral-900 hover:bg-neutral-200',
    dotClass: 'bg-neutral-900',
  },
];

export function BookingFormDialog({
  open,
  onOpenChange,
  rooms,
  booking,
  defaultRoomId,
  defaultCheckInDate,
  onSaved,
}: BookingFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        {open && (
          <BookingFormBody
            key={`${booking?.id ?? 'new'}-${defaultRoomId ?? ''}-${defaultCheckInDate ?? ''}`}
            rooms={rooms}
            booking={booking}
            defaultRoomId={defaultRoomId}
            defaultCheckInDate={defaultCheckInDate}
            onClose={() => onOpenChange(false)}
            onSaved={onSaved}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function BookingFormBody({
  rooms,
  booking,
  defaultRoomId,
  defaultCheckInDate,
  onClose,
  onSaved,
}: {
  rooms: Room[];
  booking?: Booking | null;
  defaultRoomId?: string;
  defaultCheckInDate?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isEditing = Boolean(booking);
  const initialCheckIn = booking
    ? booking.check_in_date
    : defaultCheckInDate || getBerlinTodayDate();
  const initialCheckOut = booking
    ? booking.check_out_date
    : addDaysToDateStr(initialCheckIn, 1);

  const [bookingCode, setBookingCode] = useState(booking?.booking_code ?? '');
  const [bookingSource, setBookingSource] = useState<BookingSource>(
    booking?.booking_source ?? 'BOOKING_COM'
  );
  const [guestName, setGuestName] = useState(booking?.guest_name ?? '');
  const [roomId, setRoomId] = useState(
    booking?.room_id ?? defaultRoomId ?? rooms[0]?.id ?? ''
  );
  const [guestCount, setGuestCount] = useState(
    booking ? String(booking.guest_count) : '1'
  );
  const [checkInDate, setCheckInDate] = useState(initialCheckIn);
  const [checkOutDate, setCheckOutDate] = useState(initialCheckOut);
  const [expectedArrivalTime, setExpectedArrivalTime] = useState(
    booking?.expected_arrival_time ?? ''
  );
  const [notes, setNotes] = useState(booking?.notes ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<ConflictBooking[]>([]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMessage(null);
    setConflicts([]);

    try {
      const payload = {
        booking_code: bookingCode || null,
        booking_source: bookingSource,
        guest_name: guestName,
        room_id: roomId,
        guest_count: Number(guestCount),
        check_in_date: checkInDate,
        check_out_date: checkOutDate,
        expected_arrival_time: expectedArrivalTime || null,
        notes: notes || null,
      };

      const url = isEditing ? `/api/bookings/${booking!.id}` : '/api/bookings';
      const method = isEditing ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || 'Could not save booking');
        if (data.details?.conflicts && Array.isArray(data.details.conflicts)) {
          setConflicts(data.details.conflicts);
        }
        return;
      }

      onClose();
      onSaved();
    } catch {
      setErrorMessage('Network error while saving booking.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{isEditing ? 'Edit Booking' : 'New Booking'}</DialogTitle>
        <DialogDescription>
          Enter Lodgify booking code, channel source, guest name, and stay dates (DD.MM.YYYY, 24h).
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMessage && (
          <Alert variant="destructive">
            <AlertTriangle className="size-4" />
            <AlertTitle>Cannot Save Booking</AlertTitle>
            <AlertDescription className="space-y-2">
              <p>{errorMessage}</p>
              {conflicts.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {conflicts.map((c) => {
                    const roomNum =
                      c.room_number ??
                      rooms.find((r) => r.id === c.room_id)?.room_number;
                    return (
                      <div
                        key={c.id}
                        className="rounded-md border border-red-300 bg-white/90 p-2 text-xs text-neutral-900"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          {c.booking_code ? (
                            <BookingCodeBadge code={c.booking_code} />
                          ) : (
                            <span className="rounded bg-neutral-200 px-1.5 py-0.5 text-[11px] font-medium text-neutral-700">
                              No booking code
                            </span>
                          )}
                          <BookingSourceBadge source={c.booking_source} />
                          {roomNum && (
                            <span className="font-semibold">Room {roomNum}</span>
                          )}
                        </div>
                        <div className="mt-1">
                          Guest: <strong>{c.guest_name}</strong> · From{' '}
                          <strong>{formatGermanDate(c.check_in_date)}</strong> to{' '}
                          <strong>{formatGermanDate(c.check_out_date)}</strong>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </AlertDescription>
          </Alert>
        )}

        <div className="space-y-1.5">
          <Label>Booking source *</Label>
          <div className="grid grid-cols-3 gap-2">
            {SOURCE_CARDS.map((opt) => {
              const selected = bookingSource === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setBookingSource(opt.value)}
                  className={cn(
                    'flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border px-2 py-2 text-xs font-semibold transition-all',
                    selected ? opt.activeClass : opt.idleClass
                  )}
                >
                  {selected ? (
                    <Check className="size-3.5 shrink-0" />
                  ) : (
                    <span className={cn('size-2.5 shrink-0 rounded-full', opt.dotClass)} />
                  )}
                  <span className="truncate">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="booking-code">
              Booking code{' '}
              <span className="font-normal text-neutral-500">
                ({bookingSource === 'EXTERNAL' ? 'optional' : 'Lodgify'})
              </span>
            </Label>
            <Input
              id="booking-code"
              placeholder={
                bookingSource === 'EXTERNAL'
                  ? 'Optional for external bookings'
                  : 'e.g. B-123456'
              }
              value={bookingCode}
              onChange={(e) => setBookingCode(e.target.value)}
              className="h-10 font-mono"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="booking-guest-name">Guest name *</Label>
            <Input
              id="booking-guest-name"
              required
              placeholder="e.g. Max Mustermann"
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
              className="h-10"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="booking-room">Room *</Label>
            <select
              id="booking-room"
              required
              value={roomId}
              onChange={(e) => setRoomId(e.target.value)}
              className="flex h-10 w-full rounded-lg border border-input bg-white px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <option value="" disabled>
                Select room
              </option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  Room {r.room_number}
                  {r.room_type ? ` (${r.room_type})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="booking-guest-count">Number of guests *</Label>
            <Input
              id="booking-guest-count"
              type="number"
              min={1}
              max={20}
              required
              value={guestCount}
              onChange={(e) => setGuestCount(e.target.value)}
              className="h-10"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="booking-check-in">
              Check-in date *{' '}
              {checkInDate && (
                <span className="font-normal text-neutral-500">
                  ({formatGermanDate(checkInDate)})
                </span>
              )}
            </Label>
            <Input
              id="booking-check-in"
              type="date"
              required
              value={checkInDate}
              onChange={(e) => {
                const val = e.target.value;
                setCheckInDate(val);
                if (val && checkOutDate && checkOutDate <= val) {
                  setCheckOutDate(addDaysToDateStr(val, 1));
                }
              }}
              className="h-10"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="booking-check-out">
              Check-out date *{' '}
              {checkOutDate && (
                <span className="font-normal text-neutral-500">
                  ({formatGermanDate(checkOutDate)})
                </span>
              )}
            </Label>
            <Input
              id="booking-check-out"
              type="date"
              required
              min={checkInDate ? addDaysToDateStr(checkInDate, 1) : undefined}
              value={checkOutDate}
              onChange={(e) => setCheckOutDate(e.target.value)}
              className="h-10"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="booking-arrival-time">
            Expected arrival time (24h, optional)
          </Label>
          <Input
            id="booking-arrival-time"
            type="time"
            value={expectedArrivalTime}
            onChange={(e) => setExpectedArrivalTime(e.target.value)}
            className="h-10"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="booking-notes">Notes (optional)</Label>
          <Textarea
            id="booking-notes"
            rows={2}
            placeholder="e.g. Baby crib requested, late arrival..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <DialogFooter className="pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="min-h-[42px]"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={submitting || rooms.length === 0}
            className="min-h-[42px]"
          >
            {submitting
              ? 'Saving...'
              : isEditing
                ? 'Save Changes'
                : 'Create Booking'}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
