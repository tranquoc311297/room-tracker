'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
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
import { findBookingConflicts } from '@/lib/domain/conflicts';
import { formatGermanDate } from '@/lib/timezone';
import {
  ROOM_CHANGE_REASONS,
  type Booking,
  type Room,
} from '@/lib/types';

interface ChangeRoomDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  booking: Booking | null;
  rooms: Room[];
  allBookings?: Booking[];
  onChanged: () => void;
}

export function ChangeRoomDialog({
  open,
  onOpenChange,
  booking,
  rooms,
  allBookings = [],
  onChanged,
}: ChangeRoomDialogProps) {
  if (!booking) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {open && (
          <ChangeRoomBody
            key={booking.id}
            booking={booking}
            rooms={rooms}
            allBookings={allBookings}
            onClose={() => onOpenChange(false)}
            onChanged={onChanged}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ChangeRoomBody({
  booking,
  rooms,
  allBookings,
  onClose,
  onChanged,
}: {
  booking: Booking;
  rooms: Room[];
  allBookings: Booking[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const candidateRooms = useMemo(
    () => rooms.filter((r) => r.id !== booking.room_id),
    [rooms, booking.room_id]
  );

  const firstAvailable = useMemo(
    () =>
      candidateRooms.find(
        (r) =>
          findBookingConflicts(
            allBookings,
            r.id,
            booking.check_in_date,
            booking.check_out_date,
            booking.id
          ).length === 0
      ),
    [candidateRooms, allBookings, booking]
  );

  const [newRoomId, setNewRoomId] = useState(
    firstAvailable?.id ?? candidateRooms[0]?.id ?? ''
  );
  const [selectedReason, setSelectedReason] = useState('');
  const [customReason, setCustomReason] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const currentRoom = useMemo(
    () => rooms.find((r) => r.id === booking.room_id) ?? null,
    [rooms, booking.room_id]
  );

  const targetRoom = useMemo(
    () => rooms.find((r) => r.id === newRoomId) ?? null,
    [rooms, newRoomId]
  );

  const targetConflicts = useMemo(() => {
    if (!newRoomId) return [];
    return findBookingConflicts(
      allBookings,
      newRoomId,
      booking.check_in_date,
      booking.check_out_date,
      booking.id
    );
  }, [allBookings, booking, newRoomId]);

  const effectiveReason =
    selectedReason === 'Other'
      ? customReason.trim() || 'Other'
      : selectedReason || null;

  async function executeRoomChange() {
    if (!newRoomId) return;
    setSubmitting(true);
    setErrorMessage(null);

    try {
      const res = await fetch(`/api/bookings/${booking.id}/change-room`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          new_room_id: newRoomId,
          reason: effectiveReason,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || 'Could not change room');
        setConfirmOpen(false);
        return;
      }

      setConfirmOpen(false);
      onClose();
      onChanged();
    } catch {
      setErrorMessage('Network error while changing room.');
      setConfirmOpen(false);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Change Assigned Room</DialogTitle>
        <DialogDescription>
          Move <strong>{booking.guest_name}</strong> (
          {formatGermanDate(booking.check_in_date)} –{' '}
          {formatGermanDate(booking.check_out_date)}) while preserving history.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4">
        {errorMessage && (
          <Alert variant="destructive">
            <AlertTriangle className="size-4" />
            <AlertTitle>Room Change Blocked</AlertTitle>
            <AlertDescription>{errorMessage}</AlertDescription>
          </Alert>
        )}

        <div className="flex items-center justify-between rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2.5 text-sm">
          <div>
            <div className="text-xs text-neutral-500">Current room</div>
            <div className="font-semibold">
              Room {currentRoom?.room_number ?? '—'}
            </div>
          </div>
          <ArrowRight className="size-4 text-neutral-400" />
          <div className="text-right">
            <div className="text-xs text-neutral-500">New room</div>
            <div className="font-semibold">
              {targetRoom ? `Room ${targetRoom.room_number}` : 'Select'}
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="change-room-target">New room *</Label>
          <select
            id="change-room-target"
            value={newRoomId}
            onChange={(e) => setNewRoomId(e.target.value)}
            className="flex h-10 w-full rounded-lg border border-input bg-white px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {candidateRooms.map((r) => {
              const hasConflict =
                findBookingConflicts(
                  allBookings,
                  r.id,
                  booking.check_in_date,
                  booking.check_out_date,
                  booking.id
                ).length > 0;
              return (
                <option key={r.id} value={r.id}>
                  Room {r.room_number}
                  {r.room_type ? ` (${r.room_type})` : ''}
                  {hasConflict ? ' — Conflict on these dates' : ''}
                </option>
              );
            })}
          </select>
        </div>

        {targetConflicts.length > 0 && (
          <Alert variant="destructive">
            <AlertTriangle className="size-4" />
            <AlertTitle>Date Conflict</AlertTitle>
            <AlertDescription>
              Room {targetRoom?.room_number} already has{' '}
              {targetConflicts[0].booking_code
                ? `Booking #${targetConflicts[0].booking_code} — `
                : ''}
              <strong>{targetConflicts[0].guest_name}</strong> (from{' '}
              {formatGermanDate(targetConflicts[0].check_in_date)} to{' '}
              {formatGermanDate(targetConflicts[0].check_out_date)}).
            </AlertDescription>
          </Alert>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="change-room-reason">Reason (optional)</Label>
          <select
            id="change-room-reason"
            value={selectedReason}
            onChange={(e) => setSelectedReason(e.target.value)}
            className="flex h-10 w-full rounded-lg border border-input bg-white px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <option value="">No reason specified</option>
            {ROOM_CHANGE_REASONS.map((reason) => (
              <option key={reason} value={reason}>
                {reason}
              </option>
            ))}
          </select>
        </div>

        {selectedReason === 'Other' && (
          <div className="space-y-1.5">
            <Label htmlFor="change-room-custom-reason">Reason details</Label>
            <Input
              id="change-room-custom-reason"
              placeholder="Enter reason..."
              value={customReason}
              onChange={(e) => setCustomReason(e.target.value)}
              className="h-10"
            />
          </div>
        )}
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
          type="button"
          disabled={!newRoomId || targetConflicts.length > 0 || submitting}
          onClick={() => setConfirmOpen(true)}
          className="min-h-[42px]"
        >
          Continue
        </Button>
      </DialogFooter>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Change booking from Room {currentRoom?.room_number ?? '—'} to Room{' '}
              {targetRoom?.room_number ?? '—'}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This will update {booking.guest_name}&apos;s room assignment, preserve the
              original room in history, and recalculate room activity and cleaning
              priorities.
              {effectiveReason ? ` Reason: ${effectiveReason}.` : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting}>Go Back</AlertDialogCancel>
            <AlertDialogAction
              disabled={submitting}
              onClick={executeRoomChange}
            >
              {submitting ? 'Changing...' : 'Confirm Change'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
