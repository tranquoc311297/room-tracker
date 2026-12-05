'use client';

import { useEffect, useState } from 'react';
import {
  ArrowRightLeft,
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
  History,
  LogIn,
  LogOut,
  Trash2,
  UserX,
  Users,
  XCircle,
} from 'lucide-react';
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
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import {
  BookingCodeBadge,
  BookingSourceBadge,
  CleaningStatusBadge,
  GuestStatusBadge,
} from '@/components/status-badges';
import { formatBerlinDateTime, formatGermanDate } from '@/lib/timezone';
import type {
  ActivityLogWithContext,
  BookingWithRoom,
  CleaningTaskWithRoom,
  GuestStatus,
  RoomChangeHistoryWithRooms,
} from '@/lib/types';

interface BookingDetailDialogProps {
  bookingId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit: (booking: BookingWithRoom) => void;
  onChangeRoom: (booking: BookingWithRoom) => void;
  onMutated: () => void;
}

interface BookingDetailPayload {
  booking: BookingWithRoom;
  roomChangeHistory: RoomChangeHistoryWithRooms[];
  cleaningTasks: CleaningTaskWithRoom[];
  activityLogs: ActivityLogWithContext[];
}

export function BookingDetailDialog({
  bookingId,
  open,
  onOpenChange,
  onEdit,
  onChangeRoom,
  onMutated,
}: BookingDetailDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        {open && bookingId && (
          <BookingDetailBody
            key={bookingId}
            bookingId={bookingId}
            onClose={() => onOpenChange(false)}
            onEdit={onEdit}
            onChangeRoom={onChangeRoom}
            onMutated={onMutated}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function BookingDetailBody({
  bookingId,
  onClose,
  onEdit,
  onChangeRoom,
  onMutated,
}: {
  bookingId: string;
  onClose: () => void;
  onEdit: (booking: BookingWithRoom) => void;
  onChangeRoom: (booking: BookingWithRoom) => void;
  onMutated: () => void;
}) {
  const [data, setData] = useState<BookingDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/bookings/${bookingId}`, { cache: 'no-store' })
      .then(async (res) => {
        const json = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setErrorMsg(json.error || 'Could not load booking details');
        } else {
          setData(json);
        }
      })
      .catch(() => {
        if (!cancelled) setErrorMsg('Network error loading booking details');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [bookingId, reloadTick]);

  async function handleStatusChange(status: GuestStatus) {
    if (!data) return;
    setActionBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/bookings/${data.booking.id}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guest_status: status }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error || 'Could not update guest status');
        return;
      }
      setReloadTick((t) => t + 1);
      onMutated();
    } catch {
      setErrorMsg('Network error updating guest status');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCancelBooking() {
    if (!data) return;
    setActionBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/bookings/${data.booking.id}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: cancelReason || null }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error || 'Could not cancel booking');
        return;
      }
      setCancelConfirmOpen(false);
      setReloadTick((t) => t + 1);
      onMutated();
    } catch {
      setErrorMsg('Network error cancelling booking');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleDeleteBooking() {
    if (!data) return;
    setActionBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/bookings/${data.booking.id}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error || 'Could not delete booking');
        return;
      }
      onClose();
      onMutated();
    } catch {
      setErrorMsg('Network error deleting booking');
    } finally {
      setActionBusy(false);
    }
  }

  const booking = data?.booking;

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {booking
            ? `${booking.guest_name} · Room ${booking.room_number}`
            : 'Booking Details'}
        </DialogTitle>
        <DialogDescription>
          Guest stay details, status actions, room change history, and activity log.
        </DialogDescription>
      </DialogHeader>

      {loading && !booking && (
        <div className="py-6 text-center text-sm text-neutral-500">
          Loading booking details...
        </div>
      )}

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
          {errorMsg}
        </div>
      )}

      {booking && data && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-200 bg-neutral-50 p-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-base font-semibold text-neutral-900">
                  {booking.guest_name}
                </span>
                <BookingSourceBadge source={booking.booking_source} />
                <BookingCodeBadge code={booking.booking_code} />
              </div>
              <div className="text-sm text-neutral-600">
                Room {booking.room_number}
                {booking.room_type ? ` (${booking.room_type})` : ''}
              </div>
            </div>
            <GuestStatusBadge
              status={booking.guest_status}
              isCancelled={booking.is_cancelled}
            />
          </div>

          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-lg border border-neutral-200 p-2.5">
              <div className="flex items-center gap-1.5 text-xs text-neutral-500">
                <Calendar className="size-3.5" /> Stay Dates
              </div>
              <div className="mt-1 font-medium">
                {formatGermanDate(booking.check_in_date)} –{' '}
                {formatGermanDate(booking.check_out_date)}
              </div>
            </div>

            <div className="rounded-lg border border-neutral-200 p-2.5">
              <div className="flex items-center gap-1.5 text-xs text-neutral-500">
                <Users className="size-3.5" /> Guests &amp; Arrival
              </div>
              <div className="mt-1 font-medium">
                {booking.guest_count}{' '}
                {booking.guest_count === 1 ? 'guest' : 'guests'}
                {booking.expected_arrival_time
                  ? ` · ${booking.expected_arrival_time}`
                  : ''}
              </div>
            </div>

            <div className="rounded-lg border border-neutral-200 p-2.5">
              <div className="flex items-center gap-1.5 text-xs text-neutral-500">
                <Clock className="size-3.5" /> Actual Check-in
              </div>
              <div className="mt-1 font-medium">
                {formatBerlinDateTime(booking.actual_check_in_at)}
              </div>
            </div>

            <div className="rounded-lg border border-neutral-200 p-2.5">
              <div className="flex items-center gap-1.5 text-xs text-neutral-500">
                <Clock className="size-3.5" /> Actual Check-out
              </div>
              <div className="mt-1 font-medium">
                {formatBerlinDateTime(booking.actual_check_out_at)}
              </div>
            </div>
          </div>

          {booking.notes && (
            <div className="rounded-lg border border-neutral-200 bg-white p-2.5 text-sm">
              <div className="text-xs font-medium text-neutral-500">Notes</div>
              <div className="mt-0.5 text-neutral-800">{booking.notes}</div>
            </div>
          )}

          {!booking.is_cancelled && (
            <div className="flex flex-wrap gap-2">
              {booking.guest_status === 'EXPECTED' && (
                <>
                  <Button
                    size="sm"
                    disabled={actionBusy}
                    onClick={() => handleStatusChange('CHECKED_IN')}
                    className="min-h-[40px] bg-blue-600 text-white hover:bg-blue-700"
                  >
                    <LogIn className="mr-1.5 size-4" />
                    Check In
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={actionBusy}
                    onClick={() => handleStatusChange('NO_SHOW')}
                    className="min-h-[40px]"
                  >
                    <UserX className="mr-1.5 size-4" />
                    No-Show
                  </Button>
                </>
              )}
              {booking.guest_status === 'CHECKED_IN' && (
                <Button
                  size="sm"
                  disabled={actionBusy}
                  onClick={() => handleStatusChange('CHECKED_OUT')}
                  className="min-h-[40px]"
                >
                  <LogOut className="mr-1.5 size-4" />
                  Check Out
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                disabled={actionBusy}
                onClick={() => {
                  onClose();
                  onChangeRoom(booking);
                }}
                className="min-h-[40px]"
              >
                <ArrowRightLeft className="mr-1.5 size-4" />
                Change Room
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={actionBusy}
                onClick={() => {
                  onClose();
                  onEdit(booking);
                }}
                className="min-h-[40px]"
              >
                <Edit3 className="mr-1.5 size-4" />
                Edit
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={actionBusy}
                onClick={() => setCancelConfirmOpen(true)}
                className="min-h-[40px] text-red-700 hover:bg-red-50 hover:text-red-800"
              >
                <XCircle className="mr-1.5 size-4" />
                Cancel Booking
              </Button>
            </div>
          )}

          {booking.is_cancelled && data.cleaningTasks.length === 0 && (
            <div className="flex justify-end">
              <Button
                size="sm"
                variant="outline"
                disabled={actionBusy}
                onClick={handleDeleteBooking}
                className="text-red-700 hover:bg-red-50"
              >
                <Trash2 className="mr-1.5 size-4" />
                Delete Permanently
              </Button>
            </div>
          )}

          {data.cleaningTasks.length > 0 && (
            <>
              <Separator />
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                  <CheckCircle2 className="size-3.5" /> Cleaning Task
                </div>
                {data.cleaningTasks.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between rounded-lg border border-neutral-200 p-2.5 text-xs"
                  >
                    <div>
                      <div className="font-medium">
                        Room {t.room_number} · Checkout{' '}
                        {formatGermanDate(t.checkout_date)}
                      </div>
                      {t.completed_at && (
                        <div className="text-neutral-500">
                          Completed: {formatBerlinDateTime(t.completed_at)}
                        </div>
                      )}
                    </div>
                    <CleaningStatusBadge status={t.cleaning_status} />
                  </div>
                ))}
              </div>
            </>
          )}

          {data.roomChangeHistory.length > 0 && (
            <>
              <Separator />
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                  <ArrowRightLeft className="size-3.5" /> Room Change History
                </div>
                <div className="space-y-1.5">
                  {data.roomChangeHistory.map((h) => (
                    <div
                      key={h.id}
                      className="rounded-lg border border-neutral-200 p-2.5 text-xs"
                    >
                      <div className="font-medium text-neutral-900">
                        Room {h.old_room_number} → Room {h.new_room_number}
                      </div>
                      <div className="text-neutral-500">
                        {formatBerlinDateTime(h.changed_at)}
                        {h.reason ? ` · Reason: ${h.reason}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          <Separator />
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500">
              <History className="size-3.5" /> Activity Log
            </div>
            {data.activityLogs.length === 0 ? (
              <p className="text-xs text-neutral-500">No activity recorded.</p>
            ) : (
              <div className="space-y-1.5">
                {data.activityLogs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-md border border-neutral-100 bg-neutral-50 px-2.5 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-neutral-800">
                        {log.action_type.replaceAll('_', ' ')}
                      </span>
                      <span className="text-neutral-500">
                        {formatBerlinDateTime(log.created_at)}
                      </span>
                    </div>
                    {(log.previous_value || log.new_value) && (
                      <div className="mt-0.5 text-neutral-600">
                        {log.previous_value ? `${log.previous_value} → ` : ''}
                        {log.new_value ?? ''}
                      </div>
                    )}
                    {log.reason && (
                      <div className="mt-0.5 text-neutral-500">
                        Reason: {log.reason}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <AlertDialog open={cancelConfirmOpen} onOpenChange={setCancelConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel this booking?</AlertDialogTitle>
            <AlertDialogDescription>
              Cancelling preserves the record in history and frees Room{' '}
              {booking?.room_number} for other guests.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input
            placeholder="Optional cancellation reason..."
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            className="h-10"
          />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={actionBusy}>Keep Booking</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={actionBusy}
              onClick={handleCancelBooking}
            >
              {actionBusy ? 'Cancelling...' : 'Confirm Cancel'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
