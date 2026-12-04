import { Suspense } from 'react';
import { connection } from 'next/server';
import { RoomsView } from '@/components/rooms-view';
import {
  listBookingsService,
  listCleaningTasksService,
  listRoomsService,
  resolveTodayDate,
} from '@/lib/services/room-tracker-service';

async function RoomsLoader() {
  await connection();
  const todayDate = resolveTodayDate();
  const [rooms, bookings, cleaningTasks] = await Promise.all([
    listRoomsService(),
    listBookingsService({ includeCancelled: false }),
    listCleaningTasksService(),
  ]);

  return (
    <RoomsView
      initialRooms={rooms}
      initialBookings={bookings}
      initialCleaningTasks={cleaningTasks}
      todayDate={todayDate}
    />
  );
}

export default function RoomsPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-8 w-40 animate-pulse rounded-md bg-neutral-200" />
          <div className="h-32 animate-pulse rounded-xl bg-neutral-200" />
        </div>
      }
    >
      <RoomsLoader />
    </Suspense>
  );
}
