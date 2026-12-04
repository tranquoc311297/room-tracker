import { Suspense } from 'react';
import { connection } from 'next/server';
import { BookingsView } from '@/components/bookings-view';
import {
  listActivityLogsService,
  listBookingsService,
  listRoomsService,
  resolveTodayDate,
} from '@/lib/services/room-tracker-service';

async function BookingsLoader() {
  await connection();
  const todayDate = resolveTodayDate();
  const [bookings, rooms, logs] = await Promise.all([
    listBookingsService({ includeCancelled: true }),
    listRoomsService(),
    listActivityLogsService({ limit: 60 }),
  ]);

  return (
    <BookingsView
      initialBookings={bookings}
      initialRooms={rooms}
      initialLogs={logs}
      todayDate={todayDate}
    />
  );
}

export default function BookingsPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-8 w-40 animate-pulse rounded-md bg-neutral-200" />
          <div className="h-32 animate-pulse rounded-xl bg-neutral-200" />
        </div>
      }
    >
      <BookingsLoader />
    </Suspense>
  );
}
