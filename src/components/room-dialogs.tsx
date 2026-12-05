'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, History, Sparkles } from 'lucide-react';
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
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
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
  Room,
} from '@/lib/types';

interface RoomFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  room?: Room | null;
  onSaved: () => void;
}

export function RoomFormDialog({
  open,
  onOpenChange,
  room,
  onSaved,
}: RoomFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {open && (
          <RoomFormBody
            key={room?.id ?? 'new'}
            room={room}
            onClose={() => onOpenChange(false)}
            onSaved={onSaved}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function RoomFormBody({
  room,
  onClose,
  onSaved,
}: {
  room?: Room | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isEditing = Boolean(room);
  const [roomNumber, setRoomNumber] = useState(room?.room_number ?? '');
  const [roomType, setRoomType] = useState(room?.room_type ?? '');
  const [notes, setNotes] = useState(room?.notes ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const url = isEditing ? `/api/rooms/${room!.id}` : '/api/rooms';
      const method = isEditing ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          room_number: roomNumber,
          room_type: roomType || null,
          notes: notes || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error || 'Could not save room');
        return;
      }
      onClose();
      onSaved();
    } catch {
      setErrorMsg('Network error while saving room.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{isEditing ? 'Edit Room' : 'Add Room'}</DialogTitle>
        <DialogDescription>
          Rooms stay simple: number or name, optional room type, and optional notes.
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg && (
          <Alert variant="destructive">
            <AlertTriangle className="size-4" />
            <AlertTitle>Cannot Save Room</AlertTitle>
            <AlertDescription>{errorMsg}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="room-number">Room number or name *</Label>
          <Input
            id="room-number"
            required
            placeholder="e.g. 101"
            value={roomNumber}
            onChange={(e) => setRoomNumber(e.target.value)}
            className="h-10"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="room-type">Room type (optional)</Label>
          <Input
            id="room-type"
            placeholder="e.g. Single, Double, Suite"
            value={roomType}
            onChange={(e) => setRoomType(e.target.value)}
            className="h-10"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="room-notes">Notes (optional)</Label>
          <Textarea
            id="room-notes"
            rows={2}
            placeholder="e.g. Ground floor, balcony, quiet courtyard..."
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
          <Button type="submit" disabled={submitting} className="min-h-[42px]">
            {submitting ? 'Saving...' : isEditing ? 'Save Room' : 'Add Room'}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}

interface RoomDetailDialogProps {
  roomId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onMutated: () => void;
}

export function RoomDetailDialog({
  roomId,
  open,
  onOpenChange,
  onMutated,
}: RoomDetailDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        {open && roomId && (
          <RoomDetailBody
            key={roomId}
            roomId={roomId}
            onMutated={onMutated}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function RoomDetailBody({
  roomId,
  onMutated,
}: {
  roomId: string;
  onMutated: () => void;
}) {
  const [data, setData] = useState<{
    room: Room;
    bookings: BookingWithRoom[];
    cleaningTasks: CleaningTaskWithRoom[];
    activityLogs: ActivityLogWithContext[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/rooms/${roomId}`, { cache: 'no-store' })
      .then(async (res) => {
        const json = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setErrorMsg(json.error || 'Could not load room details');
        } else {
          setData(json);
        }
      })
      .catch(() => {
        if (!cancelled) setErrorMsg('Network error loading room details');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [roomId, reloadTick]);

  async function handleCompleteTask(taskId: string) {
    setBusyTaskId(taskId);
    try {
      const res = await fetch(`/api/cleaning-tasks/${taskId}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (res.ok) {
        setReloadTick((t) => t + 1);
        onMutated();
      }
    } finally {
      setBusyTaskId(null);
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {data ? `Room ${data.room.room_number}` : 'Room Details'}
        </DialogTitle>
        <DialogDescription>
          {data?.room.room_type
            ? `${data.room.room_type} · Bookings, cleaning history, and activity log`
            : 'Bookings, cleaning history, and activity log'}
        </DialogDescription>
      </DialogHeader>

      {loading && !data && (
        <div className="py-6 text-center text-sm text-neutral-500">
          Loading room details...
        </div>
      )}

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
          {errorMsg}
        </div>
      )}

      {data && (
        <div className="space-y-4">
          {data.room.notes && (
            <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-2.5 text-sm text-neutral-700">
              {data.room.notes}
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500">
              <Sparkles className="size-3.5" /> Cleaning History (
              {data.cleaningTasks.length})
            </div>
            {data.cleaningTasks.length === 0 ? (
              <p className="text-xs text-neutral-500">No cleaning tasks yet.</p>
            ) : (
              <div className="space-y-2">
                {data.cleaningTasks.map((task) => (
                  <div
                    key={task.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-200 p-2.5 text-xs"
                  >
                    <div>
                      <div className="font-medium text-neutral-900">
                        Checkout {formatGermanDate(task.checkout_date)} ·{' '}
                        {task.guest_name}
                      </div>
                      <div className="text-neutral-500">
                        Created: {formatBerlinDateTime(task.created_at)}
                        {task.completed_at
                          ? ` · Cleaned: ${formatBerlinDateTime(task.completed_at)}`
                          : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <CleaningStatusBadge status={task.cleaning_status} />
                      {task.cleaning_status === 'NOT_CLEANED' && (
                        <Button
                          size="sm"
                          disabled={busyTaskId === task.id}
                          onClick={() => handleCompleteTask(task.id)}
                          className="h-8 bg-emerald-600 text-xs text-white hover:bg-emerald-700"
                        >
                          <CheckCircle2 className="mr-1 size-3.5" />
                          Mark Cleaned
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <Separator />

          <div className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
              Bookings ({data.bookings.length})
            </div>
            {data.bookings.length === 0 ? (
              <p className="text-xs text-neutral-500">
                No bookings assigned to this room.
              </p>
            ) : (
              <div className="space-y-1.5">
                {data.bookings.map((b) => (
                  <div
                    key={b.id}
                    className="flex items-center justify-between rounded-lg border border-neutral-200 p-2.5 text-xs"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5 font-medium text-neutral-900">
                        <span>{b.guest_name}</span>
                        <BookingSourceBadge source={b.booking_source} />
                        <BookingCodeBadge code={b.booking_code} />
                      </div>
                      <div className="text-neutral-500">
                        {formatGermanDate(b.check_in_date)} –{' '}
                        {formatGermanDate(b.check_out_date)} · {b.guest_count}{' '}
                        {b.guest_count === 1 ? 'guest' : 'guests'}
                      </div>
                    </div>
                    <GuestStatusBadge
                      status={b.guest_status}
                      isCancelled={b.is_cancelled}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          <Separator />

          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500">
              <History className="size-3.5" /> Room Activity Log
            </div>
            {data.activityLogs.length === 0 ? (
              <p className="text-xs text-neutral-500">No activity recorded.</p>
            ) : (
              <div className="space-y-1.5">
                {data.activityLogs.slice(0, 15).map((log) => (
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
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
