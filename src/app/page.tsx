import { Suspense } from 'react';
import { connection } from 'next/server';
import { DashboardView } from '@/components/dashboard-view';
import {
  getDashboardService,
  listBookingsService,
  listRoomsService,
} from '@/lib/services/room-tracker-service';

async function DashboardLoader({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  await connection();
  const params = await searchParams;
  const dateOverride = params?.date ?? null;

  const [dashboardData, rooms, bookings] = await Promise.all([
    getDashboardService(dateOverride),
    listRoomsService(),
    listBookingsService({ includeCancelled: false }),
  ]);

  return (
    <DashboardView
      initialData={dashboardData}
      initialRooms={rooms}
      initialBookings={bookings}
      dateOverride={dateOverride}
    />
  );
}

export default function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-8 w-52 animate-pulse rounded-md bg-neutral-200" />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="h-20 animate-pulse rounded-xl bg-neutral-200" />
            <div className="h-20 animate-pulse rounded-xl bg-neutral-200" />
            <div className="h-20 animate-pulse rounded-xl bg-neutral-200" />
            <div className="h-20 animate-pulse rounded-xl bg-neutral-200" />
          </div>
        </div>
      }
    >
      <DashboardLoader searchParams={searchParams} />
    </Suspense>
  );
}
