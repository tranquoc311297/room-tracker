'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRightLeft,
  BedDouble,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Info,
  LogIn,
  LogOut,
  RefreshCw,
  Sparkles,
  Users,
} from 'lucide-react';
import { BookingDetailDialog } from '@/components/booking-detail-dialog';
import { BookingFormDialog } from '@/components/booking-form-dialog';
import { ChangeRoomDialog } from '@/components/change-room-dialog';
import {
  BookingCodeBadge,
  BookingSourceBadge,
  CleaningStatusBadge,
  GuestStatusBadge,
  PriorityBadge,
} from '@/components/status-badges';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  formatBerlinHeaderDate,
  formatBerlinTime,
  formatGermanDate,
} from '@/lib/timezone';
import type { Booking, DashboardData, Room } from '@/lib/types';

interface DashboardViewProps {
  initialData: DashboardData & { storageMode?: 'supabase' | 'local-sqlite' };
  initialRooms: Room[];
  initialBookings: Booking[];
  dateOverride?: string | null;
}

export function DashboardView({
  initialData,
  initialRooms,
  initialBookings,
  dateOverride,
}: DashboardViewProps) {
  const [data, setData] = useState(initialData);
  const [rooms, setRooms] = useState(initialRooms);
  const [bookings, setBookings] = useState(initialBookings);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [newBookingOpen, setNewBookingOpen] = useState(false);
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);
  const [changeRoomBooking, setChangeRoomBooking] = useState<Booking | null>(null);
  const [detailBookingId, setDetailBookingId] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    setRefreshing(true);
    setErrorMsg(null);
    try {
      const dateQuery = dateOverride
        ? `?date=${encodeURIComponent(dateOverride)}`
        : '';
      const [dashRes, roomsRes, bookingsRes] = await Promise.all([
        fetch(`/api/dashboard${dateQuery}`, { cache: 'no-store' }),
        fetch('/api/rooms', { cache: 'no-store' }),
        fetch('/api/bookings', { cache: 'no-store' }),
      ]);
      if (dashRes.ok) setData(await dashRes.json());
      if (roomsRes.ok) {
        const rJson = await roomsRes.json();
        setRooms(rJson.rooms ?? []);
      }
      if (bookingsRes.ok) {
        const bJson = await bookingsRes.json();
        setBookings(bJson.bookings ?? []);
      }
    } catch {
      setErrorMsg('Failed to refresh dashboard data.');
    } finally {
      setRefreshing(false);
    }
  }, [dateOverride]);

  async function handleStatusAction(
    bookingId: string,
    status: 'CHECKED_IN' | 'CHECKED_OUT'
  ) {
    setBusyKey(`status-${bookingId}`);
    setErrorMsg(null);
    try {
      const dateQuery = dateOverride
        ? `?date=${encodeURIComponent(dateOverride)}`
        : '';
      const res = await fetch(`/api/bookings/${bookingId}/status${dateQuery}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guest_status: status }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error || 'Action failed');
        return;
      }
      await refreshAll();
    } catch {
      setErrorMsg('Network error updating guest status.');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCompleteCleaning(taskId: string) {
    setBusyKey(`clean-${taskId}`);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/cleaning-tasks/${taskId}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error || 'Could not complete cleaning task');
        return;
      }
      await refreshAll();
    } catch {
      setErrorMsg('Network error completing cleaning task.');
    } finally {
      setBusyKey(null);
    }
  }

  const { summary } = data;
  const hasAnyActivity =
    data.urgentTurnovers.length > 0 ||
    data.pendingCleanings.length > 0 ||
    data.prepareCheckIns.length > 0 ||
    data.normalCheckOuts.length > 0 ||
    data.occupiedRooms.length > 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-neutral-900">
              Today&apos;s Overview
            </h1>
            {dateOverride && (
              <PriorityBadge tone="prepare" label={`Preview: ${formatGermanDate(dateOverride)}`} />
            )}
          </div>
          <p className="mt-0.5 text-sm text-neutral-600">
            {formatBerlinHeaderDate(summary.todayDate)} · Europe/Berlin
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={refreshAll}
            disabled={refreshing}
            className="min-h-[40px]"
          >
            <RefreshCw className={`mr-1.5 size-4 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button
            size="sm"
            disabled={rooms.length === 0}
            onClick={() => {
              setEditingBooking(null);
              setNewBookingOpen(true);
            }}
            className="min-h-[40px]"
          >
            <CalendarPlus className="mr-1.5 size-4" />
            New Booking
          </Button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {errorMsg}
        </div>
      )}

      {/* Summary Counters */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="border-neutral-200 bg-white shadow-none">
          <CardContent className="p-3.5">
            <div className="text-xs font-medium text-neutral-500">Check-ins Today</div>
            <div className="mt-1 text-2xl font-bold text-neutral-900">
              {summary.checkInsTodayCount}
            </div>
          </CardContent>
        </Card>

        <Card className="border-neutral-200 bg-white shadow-none">
          <CardContent className="p-3.5">
            <div className="text-xs font-medium text-neutral-500">Check-outs Today</div>
            <div className="mt-1 text-2xl font-bold text-neutral-900">
              {summary.checkOutsTodayCount}
            </div>
          </CardContent>
        </Card>

        <Card className="border-neutral-200 bg-white shadow-none">
          <CardContent className="p-3.5">
            <div className="text-xs font-medium text-neutral-500">Occupied Rooms</div>
            <div className="mt-1 text-2xl font-bold text-blue-700">
              {summary.occupiedRoomsCount}
              <span className="ml-1 text-xs font-normal text-neutral-400">
                / {summary.totalRoomsCount}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card
          className={`shadow-none ${
            summary.roomsRequiringCleaningCount > 0
              ? 'border-red-200 bg-red-50/70'
              : 'border-neutral-200 bg-white'
          }`}
        >
          <CardContent className="p-3.5">
            <div
              className={`text-xs font-medium ${
                summary.roomsRequiringCleaningCount > 0
                  ? 'text-red-700'
                  : 'text-neutral-500'
              }`}
            >
              Needs Cleaning
            </div>
            <div
              className={`mt-1 text-2xl font-bold ${
                summary.roomsRequiringCleaningCount > 0
                  ? 'text-red-700'
                  : 'text-emerald-700'
              }`}
            >
              {summary.roomsRequiringCleaningCount}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Empty state when no rooms configured yet */}
      {summary.totalRoomsCount === 0 && (
        <Card className="border-neutral-200 bg-white shadow-none">
          <CardContent className="flex flex-col items-center gap-3 py-8 text-center">
            <BedDouble className="size-8 text-neutral-400" />
            <div>
              <h2 className="font-semibold text-neutral-900">No rooms set up yet</h2>
              <p className="mt-1 text-sm text-neutral-500">
                Add your hotel rooms first, then create bookings to see today&apos;s priorities.
              </p>
            </div>
            <Link
              href="/rooms"
              className="inline-flex min-h-[42px] items-center justify-center rounded-lg bg-neutral-900 px-4 text-sm font-medium text-white hover:bg-neutral-800"
            >
              Go to Rooms
            </Link>
          </CardContent>
        </Card>
      )}

      {/* A. URGENT – Same-day Check-in & Check-out */}
      {data.urgentTurnovers.length > 0 && (
        <section aria-labelledby="section-urgent-turnover" className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2
              id="section-urgent-turnover"
              className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-red-800"
            >
              <AlertCircle className="size-4 text-red-600" />
              URGENT – Same-day Check-in &amp; Check-out ({data.urgentTurnovers.length})
            </h2>
          </div>

          <div className="space-y-2.5">
            {data.urgentTurnovers.map((item) => (
              <Card
                key={item.room.id}
                className="border-l-4 border-neutral-200 border-l-red-600 bg-white shadow-none"
              >
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-lg font-bold text-neutral-900">
                        Room {item.room.room_number}
                      </span>
                      <PriorityBadge tone="urgent" label="URGENT · TURNOVER" />
                      {item.cleaningState === 'NOT_CLEANED' && (
                        <CleaningStatusBadge status="NOT_CLEANED" />
                      )}
                      {item.cleaningState === 'CLEANED' && (
                        <CleaningStatusBadge status="CLEANED" />
                      )}
                      {item.cleaningState === 'AWAITING_CHECKOUT' && (
                        <PriorityBadge tone="normal" label="AWAITING CHECKOUT" />
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 text-sm sm:grid-cols-2">
                    <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-neutral-500">
                          Checking out today
                        </span>
                        <GuestStatusBadge status={item.outgoingBooking.guest_status} />
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 font-semibold text-neutral-900">
                        <span>{item.outgoingBooking.guest_name}</span>
                        <BookingSourceBadge source={item.outgoingBooking.booking_source} />
                        <BookingCodeBadge code={item.outgoingBooking.booking_code} />
                      </div>
                      <div className="mt-0.5 text-xs text-neutral-600">
                        Checkout: {formatGermanDate(item.outgoingBooking.check_out_date)}
                        {item.outgoingBooking.actual_check_out_at
                          ? ` at ${formatBerlinTime(item.outgoingBooking.actual_check_out_at)}`
                          : ''}
                      </div>
                    </div>

                    <div className="rounded-lg border border-orange-200 bg-orange-50/50 p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-orange-800">
                          Arriving today
                        </span>
                        <GuestStatusBadge status={item.incomingBooking.guest_status} />
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 font-semibold text-neutral-900">
                        <span>{item.incomingBooking.guest_name}</span>
                        <BookingSourceBadge source={item.incomingBooking.booking_source} />
                        <BookingCodeBadge code={item.incomingBooking.booking_code} />
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-xs text-neutral-600">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="size-3.5" />
                          Expected:{' '}
                          {item.incomingBooking.expected_arrival_time ?? 'Not specified'}
                        </span>
                        <span>· {item.incomingBooking.guest_count} guests</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {item.outgoingBooking.guest_status !== 'CHECKED_OUT' && (
                      <Button
                        size="sm"
                        disabled={busyKey === `status-${item.outgoingBooking.id}`}
                        onClick={() =>
                          handleStatusAction(item.outgoingBooking.id, 'CHECKED_OUT')
                        }
                        className="min-h-[40px]"
                      >
                        <LogOut className="mr-1.5 size-4" />
                        Check Out {item.outgoingBooking.guest_name}
                      </Button>
                    )}
                    {item.cleaningTask &&
                      item.cleaningTask.cleaning_status === 'NOT_CLEANED' && (
                        <Button
                          size="sm"
                          disabled={busyKey === `clean-${item.cleaningTask.id}`}
                          onClick={() =>
                            handleCompleteCleaning(item.cleaningTask!.id)
                          }
                          className="min-h-[40px] bg-emerald-600 text-white hover:bg-emerald-700"
                        >
                          <CheckCircle2 className="mr-1.5 size-4" />
                          Mark Cleaned
                        </Button>
                      )}
                    {item.incomingBooking.guest_status === 'EXPECTED' && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busyKey === `status-${item.incomingBooking.id}`}
                        onClick={() =>
                          handleStatusAction(item.incomingBooking.id, 'CHECKED_IN')
                        }
                        className="min-h-[40px] border-blue-200 text-blue-700 hover:bg-blue-50"
                      >
                        <LogIn className="mr-1.5 size-4" />
                        Check In {item.incomingBooking.guest_name}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setDetailBookingId(item.incomingBooking.id)}
                      className="min-h-[40px]"
                    >
                      <Info className="mr-1.5 size-4" />
                      Incoming Details
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      )}

      {/* B. URGENT – Checked Out but Not Cleaned */}
      {data.pendingCleanings.length > 0 && (
        <section aria-labelledby="section-pending-cleaning" className="space-y-2.5">
          <h2
            id="section-pending-cleaning"
            className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-red-800"
          >
            <Sparkles className="size-4 text-red-600" />
            URGENT – Checked Out but Not Cleaned ({data.pendingCleanings.length})
          </h2>

          <div className="space-y-2.5">
            {data.pendingCleanings.map((item) => (
              <Card
                key={item.task.id}
                className="border-l-4 border-neutral-200 border-l-red-600 bg-white shadow-none"
              >
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-lg font-bold text-neutral-900">
                        Room {item.room.room_number}
                      </span>
                      <PriorityBadge tone="urgent" label="URGENT" />
                      <CleaningStatusBadge status={item.task.cleaning_status} />
                      {item.daysPending > 0 && (
                        <PriorityBadge
                          tone="urgent"
                          label={`${item.daysPending} ${
                            item.daysPending === 1 ? 'DAY' : 'DAYS'
                          } OVERDUE`}
                        />
                      )}
                      {item.incomingBooking && (
                        <PriorityBadge tone="urgent" label="INCOMING GUEST TODAY" />
                      )}
                    </div>
                  </div>

                  <div className="space-y-1 text-sm text-neutral-700">
                    <div>
                      Checked out guest:{' '}
                      <span className="font-semibold text-neutral-900">
                        {item.task.guest_name}
                      </span>{' '}
                      · Checkout date:{' '}
                      <span className="font-medium">
                        {formatGermanDate(item.task.checkout_date)}
                      </span>
                    </div>
                    {item.incomingBooking && (
                      <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-900">
                        Incoming guest today:{' '}
                        <strong>{item.incomingBooking.guest_name}</strong>{' '}
                        <BookingSourceBadge source={item.incomingBooking.booking_source} className="ml-1" />{' '}
                        <BookingCodeBadge code={item.incomingBooking.booking_code} className="ml-1" /> · Expected
                        arrival:{' '}
                        <strong>
                          {item.incomingBooking.expected_arrival_time ?? 'Not specified'}
                        </strong>{' '}
                        — Clean before arrival!
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      disabled={busyKey === `clean-${item.task.id}`}
                      onClick={() => handleCompleteCleaning(item.task.id)}
                      className="min-h-[40px] bg-emerald-600 text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="mr-1.5 size-4" />
                      Mark Cleaned
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        setDetailBookingId(
                          item.incomingBooking?.id ?? item.task.booking_id
                        )
                      }
                      className="min-h-[40px]"
                    >
                      <Info className="mr-1.5 size-4" />
                      Details
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      )}

      {/* C. PREPARE – Check-in Only */}
      {data.prepareCheckIns.length > 0 && (
        <section aria-labelledby="section-prepare-checkin" className="space-y-2.5">
          <h2
            id="section-prepare-checkin"
            className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-orange-800"
          >
            <LogIn className="size-4 text-orange-600" />
            PREPARE – Check-in Only ({data.prepareCheckIns.length})
          </h2>

          <div className="space-y-2.5">
            {data.prepareCheckIns.map((item) => (
              <Card
                key={item.booking.id}
                className="border-l-4 border-neutral-200 border-l-orange-500 bg-white shadow-none"
              >
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-lg font-bold text-neutral-900">
                        Room {item.room.room_number}
                      </span>
                      <PriorityBadge tone="prepare" label="PREPARE" />
                      <CleaningStatusBadge status="CLEANED" />
                    </div>
                    <GuestStatusBadge status={item.booking.guest_status} />
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-neutral-700">
                    <span className="font-semibold text-neutral-900">
                      {item.booking.guest_name}
                    </span>
                    <BookingSourceBadge source={item.booking.booking_source} />
                    <BookingCodeBadge code={item.booking.booking_code} />
                    <span className="inline-flex items-center gap-1 text-neutral-600">
                      <Users className="size-3.5" />
                      {item.booking.guest_count}{' '}
                      {item.booking.guest_count === 1 ? 'guest' : 'guests'}
                    </span>
                    <span className="inline-flex items-center gap-1 text-neutral-600">
                      <Clock className="size-3.5" />
                      Arrival:{' '}
                      {item.booking.expected_arrival_time ?? 'Not specified'}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      disabled={busyKey === `status-${item.booking.id}`}
                      onClick={() =>
                        handleStatusAction(item.booking.id, 'CHECKED_IN')
                      }
                      className="min-h-[40px] bg-blue-600 text-white hover:bg-blue-700"
                    >
                      <LogIn className="mr-1.5 size-4" />
                      Check In
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setChangeRoomBooking(item.booking)}
                      className="min-h-[40px]"
                    >
                      <ArrowRightLeft className="mr-1.5 size-4" />
                      Change Room
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setDetailBookingId(item.booking.id)}
                      className="min-h-[40px]"
                    >
                      Details
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      )}

      {/* D. NORMAL – Check-out Only */}
      {data.normalCheckOuts.length > 0 && (
        <section aria-labelledby="section-normal-checkout" className="space-y-2.5">
          <h2
            id="section-normal-checkout"
            className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-neutral-700"
          >
            <LogOut className="size-4 text-neutral-500" />
            NORMAL – Check-out Only ({data.normalCheckOuts.length})
          </h2>

          <div className="space-y-2.5">
            {data.normalCheckOuts.map((item) => (
              <Card
                key={item.booking.id}
                className="border-l-4 border-neutral-200 border-l-neutral-400 bg-white shadow-none"
              >
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-lg font-bold text-neutral-900">
                        Room {item.room.room_number}
                      </span>
                      <PriorityBadge tone="normal" label="NORMAL · CHECK-OUT" />
                      {item.cleaningState === 'CLEANED' ? (
                        <CleaningStatusBadge status="CLEANED" />
                      ) : (
                        <PriorityBadge tone="normal" label="AWAITING CHECKOUT" />
                      )}
                    </div>
                    <GuestStatusBadge status={item.booking.guest_status} />
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-neutral-700">
                    <span className="font-semibold text-neutral-900">
                      {item.booking.guest_name}
                    </span>
                    <BookingSourceBadge source={item.booking.booking_source} />
                    <BookingCodeBadge code={item.booking.booking_code} />
                    <span>
                      Checkout: {formatGermanDate(item.booking.check_out_date)}
                      {item.booking.actual_check_out_at
                        ? ` at ${formatBerlinTime(item.booking.actual_check_out_at)}`
                        : ''}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {item.booking.guest_status !== 'CHECKED_OUT' && (
                      <Button
                        size="sm"
                        disabled={busyKey === `status-${item.booking.id}`}
                        onClick={() =>
                          handleStatusAction(item.booking.id, 'CHECKED_OUT')
                        }
                        className="min-h-[40px]"
                      >
                        <LogOut className="mr-1.5 size-4" />
                        Check Out
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setDetailBookingId(item.booking.id)}
                      className="min-h-[40px]"
                    >
                      Details
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      )}

      {/* E. OCCUPIED – Guest Staying */}
      {data.occupiedRooms.length > 0 && (
        <section aria-labelledby="section-occupied" className="space-y-2.5">
          <h2
            id="section-occupied"
            className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-blue-800"
          >
            <BedDouble className="size-4 text-blue-600" />
            OCCUPIED – Guest Staying ({data.occupiedRooms.length})
          </h2>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {data.occupiedRooms.map((item) => (
              <Card
                key={item.booking.id}
                className="border-l-4 border-neutral-200 border-l-blue-600 bg-white shadow-none"
              >
                <CardContent className="space-y-2.5 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-base font-bold text-neutral-900">
                        Room {item.room.room_number}
                      </span>
                      <PriorityBadge tone="occupied" label="OCCUPIED" />
                    </div>
                    <GuestStatusBadge status={item.booking.guest_status} />
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-neutral-900">
                    <span>{item.booking.guest_name}</span>
                    <BookingSourceBadge source={item.booking.booking_source} />
                    <BookingCodeBadge code={item.booking.booking_code} />
                  </div>

                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-600">
                    <span>
                      {item.booking.guest_count}{' '}
                      {item.booking.guest_count === 1 ? 'guest' : 'guests'}
                    </span>
                    <span>
                      In: {formatGermanDate(item.booking.check_in_date)}
                    </span>
                    <span>
                      Out: {formatGermanDate(item.booking.check_out_date)}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    {item.booking.guest_status === 'EXPECTED' && (
                      <Button
                        size="sm"
                        disabled={busyKey === `status-${item.booking.id}`}
                        onClick={() =>
                          handleStatusAction(item.booking.id, 'CHECKED_IN')
                        }
                        className="h-9 bg-blue-600 text-xs text-white hover:bg-blue-700"
                      >
                        <LogIn className="mr-1 size-3.5" />
                        Check In
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setChangeRoomBooking(item.booking)}
                      className="h-9 text-xs"
                    >
                      <ArrowRightLeft className="mr-1 size-3.5" />
                      Change Room
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setDetailBookingId(item.booking.id)}
                      className="h-9 text-xs"
                    >
                      Details
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      )}

      {summary.totalRoomsCount > 0 && !hasAnyActivity && (
        <Card className="border-neutral-200 bg-white shadow-none">
          <CardContent className="py-8 text-center text-sm text-neutral-600">
            No check-ins, check-outs, occupied stays, or pending cleaning tasks for{' '}
            {formatGermanDate(summary.todayDate)}.
          </CardContent>
        </Card>
      )}

      {data.noActivityRoomCount > 0 && (
        <div className="flex items-center justify-between border-t border-neutral-200 pt-3 text-xs text-neutral-500">
          <span>
            {data.noActivityRoomCount}{' '}
            {data.noActivityRoomCount === 1 ? 'room has' : 'rooms have'} no activity
            today.
          </span>
          <Link href="/rooms" className="font-medium text-neutral-700 underline-offset-2 hover:underline">
            View all rooms
          </Link>
        </div>
      )}

      {/* Dialogs */}
      <BookingFormDialog
        open={newBookingOpen || Boolean(editingBooking)}
        onOpenChange={(open) => {
          if (!open) {
            setNewBookingOpen(false);
            setEditingBooking(null);
          }
        }}
        rooms={rooms}
        booking={editingBooking}
        defaultCheckInDate={summary.todayDate}
        onSaved={refreshAll}
      />

      <ChangeRoomDialog
        open={Boolean(changeRoomBooking)}
        onOpenChange={(open) => {
          if (!open) setChangeRoomBooking(null);
        }}
        booking={changeRoomBooking}
        rooms={rooms}
        allBookings={bookings}
        onChanged={refreshAll}
      />

      <BookingDetailDialog
        bookingId={detailBookingId}
        open={Boolean(detailBookingId)}
        onOpenChange={(open) => {
          if (!open) setDetailBookingId(null);
        }}
        onEdit={(b) => setEditingBooking(b)}
        onChangeRoom={(b) => setChangeRoomBooking(b)}
        onMutated={refreshAll}
      />
    </div>
  );
}
