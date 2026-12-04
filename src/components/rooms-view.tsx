'use client';

import { useCallback, useMemo, useState } from 'react';
import {
  BedDouble,
  CheckCircle2,
  Edit3,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { RoomDetailDialog, RoomFormDialog } from '@/components/room-dialogs';
import {
  CleaningStatusBadge,
  PriorityBadge,
} from '@/components/status-badges';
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
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { isActiveBooking } from '@/lib/domain/conflicts';
import { formatBerlinDateTime, formatGermanDate } from '@/lib/timezone';
import type {
  BookingWithRoom,
  CleaningTaskWithRoom,
  Room,
} from '@/lib/types';

interface RoomsViewProps {
  initialRooms: Room[];
  initialBookings: BookingWithRoom[];
  initialCleaningTasks: CleaningTaskWithRoom[];
  todayDate: string;
}

export function RoomsView({
  initialRooms,
  initialBookings,
  initialCleaningTasks,
  todayDate,
}: RoomsViewProps) {
  const [rooms, setRooms] = useState(initialRooms);
  const [bookings, setBookings] = useState(initialBookings);
  const [tasks, setTasks] = useState(initialCleaningTasks);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<Room | null>(null);
  const [detailRoomId, setDetailRoomId] = useState<string | null>(null);
  const [deletingRoom, setDeletingRoom] = useState<Room | null>(null);

  const refreshData = useCallback(async () => {
    setErrorMsg(null);
    try {
      const [rRes, bRes, tRes] = await Promise.all([
        fetch('/api/rooms', { cache: 'no-store' }),
        fetch('/api/bookings', { cache: 'no-store' }),
        fetch('/api/cleaning-tasks', { cache: 'no-store' }),
      ]);
      if (rRes.ok) {
        const rJson = await rRes.json();
        setRooms(rJson.rooms ?? []);
      }
      if (bRes.ok) {
        const bJson = await bRes.json();
        setBookings(bJson.bookings ?? []);
      }
      if (tRes.ok) {
        const tJson = await tRes.json();
        setTasks(tJson.tasks ?? []);
      }
    } catch {
      setErrorMsg('Failed to refresh rooms.');
    }
  }, []);

  async function handleDeleteRoom() {
    if (!deletingRoom) return;
    setBusyId(deletingRoom.id);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/rooms/${deletingRoom.id}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error || 'Could not delete room');
        setDeletingRoom(null);
        return;
      }
      setDeletingRoom(null);
      await refreshData();
    } catch {
      setErrorMsg('Network error deleting room.');
      setDeletingRoom(null);
    } finally {
      setBusyId(null);
    }
  }

  async function handleCompleteTask(taskId: string) {
    setBusyId(taskId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/cleaning-tasks/${taskId}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const json = await res.json();
        setErrorMsg(json.error || 'Could not mark cleaning task as cleaned');
        return;
      }
      await refreshData();
    } catch {
      setErrorMsg('Network error completing cleaning task.');
    } finally {
      setBusyId(null);
    }
  }

  const activeBookings = useMemo(
    () => bookings.filter(isActiveBooking),
    [bookings]
  );

  const pendingTasks = useMemo(
    () => tasks.filter((t) => t.cleaning_status === 'NOT_CLEANED'),
    [tasks]
  );

  const completedTasks = useMemo(
    () => tasks.filter((t) => t.cleaning_status === 'CLEANED'),
    [tasks]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-900">
            Rooms &amp; Cleaning
          </h1>
          <p className="mt-0.5 text-sm text-neutral-600">
            Manage rooms and track pending and completed cleaning tasks.
          </p>
        </div>

        <Button
          size="sm"
          onClick={() => {
            setEditingRoom(null);
            setAddOpen(true);
          }}
          className="min-h-[42px]"
        >
          <Plus className="mr-1.5 size-4" />
          Add Room
        </Button>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {errorMsg}
        </div>
      )}

      <Tabs defaultValue="rooms" className="space-y-4">
        <TabsList className="grid w-full max-w-md grid-cols-2">
          <TabsTrigger value="rooms" className="min-h-[38px]">
            <BedDouble className="mr-1.5 size-4" />
            Rooms ({rooms.length})
          </TabsTrigger>
          <TabsTrigger value="cleaning" className="min-h-[38px]">
            <Sparkles className="mr-1.5 size-4" />
            Cleaning ({pendingTasks.length} pending)
          </TabsTrigger>
        </TabsList>

        <TabsContent value="rooms" className="space-y-3">
          {rooms.length === 0 ? (
            <Card className="border-neutral-200 bg-white shadow-none">
              <CardContent className="flex flex-col items-center gap-3 py-8 text-center">
                <BedDouble className="size-8 text-neutral-400" />
                <div>
                  <div className="font-semibold text-neutral-900">No rooms yet</div>
                  <p className="mt-1 text-sm text-neutral-500">
                    Add your first hotel room (e.g. 101) to start tracking bookings.
                  </p>
                </div>
                <Button size="sm" onClick={() => setAddOpen(true)}>
                  <Plus className="mr-1.5 size-4" />
                  Add Room
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {rooms.map((room) => {
                const roomPendingTask = pendingTasks.find(
                  (t) => t.room_id === room.id
                );
                const staying = activeBookings.find(
                  (b) =>
                    b.room_id === room.id &&
                    b.guest_status !== 'CHECKED_OUT' &&
                    ((b.check_in_date < todayDate && b.check_out_date > todayDate) ||
                      (b.check_in_date === todayDate &&
                        b.guest_status === 'CHECKED_IN'))
                );
                const arrivingToday = activeBookings.find(
                  (b) =>
                    b.room_id === room.id &&
                    b.check_in_date === todayDate &&
                    b.guest_status === 'EXPECTED'
                );

                return (
                  <Card
                    key={room.id}
                    className="border-neutral-200 bg-white shadow-none"
                  >
                    <CardContent className="space-y-3 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="text-lg font-bold text-neutral-900">
                            Room {room.room_number}
                          </div>
                          {room.room_type && (
                            <div className="text-xs text-neutral-500">
                              {room.room_type}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {roomPendingTask && (
                            <CleaningStatusBadge status="NOT_CLEANED" />
                          )}
                          {staying && (
                            <PriorityBadge tone="occupied" label="OCCUPIED" />
                          )}
                          {arrivingToday && (
                            <PriorityBadge tone="prepare" label="CHECK-IN TODAY" />
                          )}
                          {!roomPendingTask && !staying && !arrivingToday && (
                            <PriorityBadge tone="normal" label="NO ACTIVITY TODAY" />
                          )}
                        </div>
                      </div>

                      {staying && (
                        <div className="text-xs text-neutral-700">
                          Current guest:{' '}
                          <span className="font-semibold">{staying.guest_name}</span>{' '}
                          (until {formatGermanDate(staying.check_out_date)})
                        </div>
                      )}

                      {room.notes && (
                        <p className="text-xs text-neutral-500">{room.notes}</p>
                      )}

                      <div className="flex flex-wrap gap-2">
                        {roomPendingTask && (
                          <Button
                            size="sm"
                            disabled={busyId === roomPendingTask.id}
                            onClick={() => handleCompleteTask(roomPendingTask.id)}
                            className="min-h-[38px] bg-emerald-600 text-xs text-white hover:bg-emerald-700"
                          >
                            <CheckCircle2 className="mr-1.5 size-3.5" />
                            Mark Cleaned
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setDetailRoomId(room.id)}
                          className="min-h-[38px] text-xs"
                        >
                          Details &amp; History
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setEditingRoom(room)}
                          className="min-h-[38px] text-xs"
                        >
                          <Edit3 className="mr-1.5 size-3.5" />
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setDeletingRoom(room)}
                          className="min-h-[38px] text-xs text-red-700 hover:bg-red-50 hover:text-red-800"
                        >
                          <Trash2 className="mr-1 size-3.5" />
                          Delete
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="cleaning" className="space-y-5">
          <div className="space-y-2.5">
            <h2 className="text-sm font-bold uppercase tracking-wide text-red-800">
              Pending Cleaning Tasks ({pendingTasks.length})
            </h2>
            {pendingTasks.length === 0 ? (
              <Card className="border-neutral-200 bg-white shadow-none">
                <CardContent className="py-6 text-center text-sm text-neutral-500">
                  All checkout cleaning tasks are completed.
                </CardContent>
              </Card>
            ) : (
              pendingTasks.map((task) => (
                <Card
                  key={task.id}
                  className="border-l-4 border-neutral-200 border-l-red-600 bg-white shadow-none"
                >
                  <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-neutral-900">
                          Room {task.room_number}
                        </span>
                        <CleaningStatusBadge status={task.cleaning_status} />
                      </div>
                      <div className="mt-1 text-xs text-neutral-600">
                        Checkout: {formatGermanDate(task.checkout_date)} ·{' '}
                        {task.guest_name}
                      </div>
                    </div>

                    <Button
                      size="sm"
                      disabled={busyId === task.id}
                      onClick={() => handleCompleteTask(task.id)}
                      className="min-h-[40px] bg-emerald-600 text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="mr-1.5 size-4" />
                      Mark Cleaned
                    </Button>
                  </CardContent>
                </Card>
              ))
            )}
          </div>

          <div className="space-y-2.5">
            <h2 className="text-sm font-bold uppercase tracking-wide text-neutral-700">
              Completed Cleaning History ({completedTasks.length})
            </h2>
            {completedTasks.length === 0 ? (
              <Card className="border-neutral-200 bg-white shadow-none">
                <CardContent className="py-6 text-center text-sm text-neutral-500">
                  No completed cleaning tasks yet.
                </CardContent>
              </Card>
            ) : (
              completedTasks.map((task) => (
                <Card
                  key={task.id}
                  className="border-neutral-200 bg-white shadow-none"
                >
                  <CardContent className="flex flex-wrap items-center justify-between gap-2 p-3.5 text-sm">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-neutral-900">
                          Room {task.room_number}
                        </span>
                        <CleaningStatusBadge status={task.cleaning_status} />
                      </div>
                      <div className="mt-1 text-xs text-neutral-600">
                        Checkout {formatGermanDate(task.checkout_date)} ·{' '}
                        {task.guest_name}
                      </div>
                    </div>
                    <div className="text-xs text-neutral-500">
                      Cleaned: {formatBerlinDateTime(task.completed_at)}
                    </div>
                  </CardContent>
                </Card>
              ))
            )}
          </div>
        </TabsContent>
      </Tabs>

      <RoomFormDialog
        open={addOpen || Boolean(editingRoom)}
        onOpenChange={(open) => {
          if (!open) {
            setAddOpen(false);
            setEditingRoom(null);
          }
        }}
        room={editingRoom}
        onSaved={refreshData}
      />

      <RoomDetailDialog
        roomId={detailRoomId}
        open={Boolean(detailRoomId)}
        onOpenChange={(open) => {
          if (!open) setDetailRoomId(null);
        }}
        onMutated={refreshData}
      />

      <AlertDialog
        open={Boolean(deletingRoom)}
        onOpenChange={(open) => {
          if (!open) setDeletingRoom(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete Room {deletingRoom?.room_number}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Rooms with existing bookings, cleaning tasks, or room change history
              cannot be deleted so historical records remain intact.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={Boolean(busyId)}
              onClick={handleDeleteRoom}
            >
              Delete Room
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
