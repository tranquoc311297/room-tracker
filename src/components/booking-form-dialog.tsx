'use client';

import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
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
import type { Booking, Room } from '@/lib/types';

interface BookingFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rooms: Room[];
  booking?: Booking | null;
  defaultRoomId?: string;
  defaultCheckInDate?: string;
  onSaved: () => void;
}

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
  const [conflicts, setConflicts] = useState<Booking[]>([]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMessage(null);
    setConflicts([]);

    try {
      const payload = {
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
          Enter guest name and stay dates. Dates use DD.MM.YYYY display and 24-hour time.
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMessage && (
          <Alert variant="destructive">
            <AlertTriangle className="size-4" />
            <AlertTitle>Cannot Save Booking</AlertTitle>
            <AlertDescription className="space-y-1">
              <p>{errorMessage}</p>
              {conflicts.length > 0 && (
                <ul className="mt-1 list-disc pl-4 text-xs">
                  {conflicts.map((c) => (
                    <li key={c.id}>
                      {c.guest_name}: {formatGermanDate(c.check_in_date)} –{' '}
                      {formatGermanDate(c.check_out_date)} ({c.guest_status})
                    </li>
                  ))}
                </ul>
              )}
            </AlertDescription>
          </Alert>
        )}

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
