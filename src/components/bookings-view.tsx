'use client';

import { useCallback, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  CalendarPlus,
  Edit3,
  History,
  LogIn,
  LogOut,
  Search,
} from 'lucide-react';
import { BookingDetailDialog } from '@/components/booking-detail-dialog';
import { BookingFormDialog } from '@/components/booking-form-dialog';
import { ChangeRoomDialog } from '@/components/change-room-dialog';
import {
  BookingCodeBadge,
  BookingSourceBadge,
  GuestStatusBadge,
} from '@/components/status-badges';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatBerlinDateTime, formatGermanDate } from '@/lib/timezone';
import type {
  ActivityLogWithContext,
  Booking,
  BookingWithRoom,
  Room,
} from '@/lib/types';

interface BookingsViewProps {
  initialBookings: BookingWithRoom[];
  initialRooms: Room[];
  initialLogs: ActivityLogWithContext[];
  todayDate: string;
}

type BookingFilter = 'active' | 'today' | 'upcoming' | 'past' | 'cancelled' | 'activity';

export function BookingsView({
  initialBookings,
  initialRooms,
  initialLogs,
  todayDate,
}: BookingsViewProps) {
  const [bookings, setBookings] = useState(initialBookings);
  const [rooms, setRooms] = useState(initialRooms);
  const [logs, setLogs] = useState(initialLogs);
  const [filter, setFilter] = useState<BookingFilter>('active');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [newOpen, setNewOpen] = useState(false);
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);
  const [changeRoomBooking, setChangeRoomBooking] = useState<Booking | null>(null);
  const [detailBookingId, setDetailBookingId] = useState<string | null>(null);

  const refreshData = useCallback(async () => {
    setErrorMsg(null);
    try {
      const [bRes, rRes, lRes] = await Promise.all([
        fetch('/api/bookings?includeCancelled=true', { cache: 'no-store' }),
        fetch('/api/rooms', { cache: 'no-store' }),
        fetch('/api/activity-logs?limit=60', { cache: 'no-store' }),
      ]);
      if (bRes.ok) {
        const bJson = await bRes.json();
        setBookings(bJson.bookings ?? []);
      }
      if (rRes.ok) {
        const rJson = await rRes.json();
        setRooms(rJson.rooms ?? []);
      }
      if (lRes.ok) {
        const lJson = await lRes.json();
        setLogs(lJson.logs ?? []);
      }
    } catch {
      setErrorMsg('Failed to refresh bookings.');
    }
  }, []);

  async function handleStatusAction(
    bookingId: string,
    status: 'CHECKED_IN' | 'CHECKED_OUT'
  ) {
    setBusyId(bookingId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/bookings/${bookingId}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guest_status: status }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error || 'Could not update status');
        return;
      }
      await refreshData();
    } catch {
      setErrorMsg('Network error updating booking status.');
    } finally {
      setBusyId(null);
    }
  }

  const filteredBookings = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bookings.filter((b) => {
      if (q) {
        const matchesQuery =
          b.guest_name.toLowerCase().includes(q) ||
          b.room_number.toLowerCase().includes(q) ||
          (b.booking_code?.toLowerCase().includes(q) ?? false);
        if (!matchesQuery) return false;
      }

      switch (filter) {
        case 'active':
          return (
            !b.is_cancelled &&
            b.guest_status !== 'CHECKED_OUT' &&
            b.guest_status !== 'NO_SHOW'
          );
        case 'today':
          return (
            !b.is_cancelled &&
            b.guest_status !== 'NO_SHOW' &&
            (b.check_in_date === todayDate ||
              b.check_out_date === todayDate ||
              (b.check_in_date < todayDate && b.check_out_date > todayDate))
          );
        case 'upcoming':
          return (
            !b.is_cancelled &&
            b.guest_status === 'EXPECTED' &&
            b.check_in_date >= todayDate
          );
        case 'past':
          return (
            !b.is_cancelled &&
            (b.guest_status === 'CHECKED_OUT' || b.guest_status === 'NO_SHOW')
          );
        case 'cancelled':
          return b.is_cancelled;
        default:
          return true;
      }
    });
  }, [bookings, filter, search, todayDate]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-900">
            Bookings
          </h1>
          <p className="mt-0.5 text-sm text-neutral-600">
            Manual booking entry, status updates, and room assignments.
          </p>
        </div>
        <Button
          size="sm"
          disabled={rooms.length === 0}
          onClick={() => {
            setEditingBooking(null);
            setNewOpen(true);
          }}
          className="min-h-[42px]"
        >
          <CalendarPlus className="mr-1.5 size-4" />
          Add Booking
        </Button>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {errorMsg}
        </div>
      )}

      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-neutral-400" />
        <Input
          placeholder="Search by guest name, room number, or booking code..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-10 bg-white pl-9"
        />
      </div>

      <Tabs
        value={filter}
        onValueChange={(v) => setFilter(v as BookingFilter)}
        className="space-y-4"
      >
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1 bg-neutral-100 p-1">
          <TabsTrigger value="active" className="min-h-[36px] text-xs sm:text-sm">
            Active
          </TabsTrigger>
          <TabsTrigger value="today" className="min-h-[36px] text-xs sm:text-sm">
            Today
          </TabsTrigger>
          <TabsTrigger value="upcoming" className="min-h-[36px] text-xs sm:text-sm">
            Upcoming
          </TabsTrigger>
          <TabsTrigger value="past" className="min-h-[36px] text-xs sm:text-sm">
            Checked Out
          </TabsTrigger>
          <TabsTrigger value="cancelled" className="min-h-[36px] text-xs sm:text-sm">
            Cancelled
          </TabsTrigger>
          <TabsTrigger value="activity" className="min-h-[36px] text-xs sm:text-sm">
            <History className="mr-1 size-3.5" />
            Activity Log
          </TabsTrigger>
        </TabsList>

        <TabsContent value="activity" className="space-y-2">
          {logs.length === 0 ? (
            <Card className="border-neutral-200 bg-white shadow-none">
              <CardContent className="py-8 text-center text-sm text-neutral-500">
                No activity recorded yet.
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-2">
              {logs.map((log) => (
                <Card key={log.id} className="border-neutral-200 bg-white shadow-none">
                  <CardContent className="p-3.5 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-neutral-900">
                        {log.action_type.replaceAll('_', ' ')}
                      </span>
                      <span className="text-xs text-neutral-500">
                        {formatBerlinDateTime(log.created_at)}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-neutral-600">
                      {log.room_number ? `Room ${log.room_number} · ` : ''}
                      {log.guest_name ? `${log.guest_name} · ` : ''}
                      {log.previous_value ? `${log.previous_value} → ` : ''}
                      {log.new_value ?? ''}
                    </div>
                    {log.reason && (
                      <div className="mt-1 text-xs text-neutral-500">
                        Reason: {log.reason}
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        {(['active', 'today', 'upcoming', 'past', 'cancelled'] as const).map(
          (tabKey) => (
            <TabsContent key={tabKey} value={tabKey} className="space-y-2.5">
              {filteredBookings.length === 0 ? (
                <Card className="border-neutral-200 bg-white shadow-none">
                  <CardContent className="py-8 text-center text-sm text-neutral-500">
                    {rooms.length === 0
                      ? 'Add rooms first before creating bookings.'
                      : 'No bookings match this view.'}
                  </CardContent>
                </Card>
              ) : (
                filteredBookings.map((b) => (
                  <Card key={b.id} className="border-neutral-200 bg-white shadow-none">
                    <CardContent className="space-y-3 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-base font-bold text-neutral-900">
                              {b.guest_name}
                            </span>
                            <BookingSourceBadge source={b.booking_source} />
                            <BookingCodeBadge code={b.booking_code} />
                            <span className="rounded-md bg-neutral-100 px-2 py-0.5 text-xs font-semibold text-neutral-800">
                              Room {b.room_number}
                            </span>
                          </div>
                          <div className="mt-1 text-sm text-neutral-600">
                            {formatGermanDate(b.check_in_date)} –{' '}
                            {formatGermanDate(b.check_out_date)} · {b.guest_count}{' '}
                            {b.guest_count === 1 ? 'guest' : 'guests'}
                            {b.expected_arrival_time
                              ? ` · Arrival ${b.expected_arrival_time}`
                              : ''}
                          </div>
                        </div>

                        <GuestStatusBadge
                          status={b.guest_status}
                          isCancelled={b.is_cancelled}
                        />
                      </div>

                      {b.notes && (
                        <p className="text-xs text-neutral-500">{b.notes}</p>
                      )}

                      <div className="flex flex-wrap gap-2">
                        {!b.is_cancelled && b.guest_status === 'EXPECTED' && (
                          <Button
                            size="sm"
                            disabled={busyId === b.id}
                            onClick={() => handleStatusAction(b.id, 'CHECKED_IN')}
                            className="min-h-[38px] bg-blue-600 text-xs text-white hover:bg-blue-700"
                          >
                            <LogIn className="mr-1.5 size-3.5" />
                            Check In
                          </Button>
                        )}
                        {!b.is_cancelled && b.guest_status === 'CHECKED_IN' && (
                          <Button
                            size="sm"
                            disabled={busyId === b.id}
                            onClick={() => handleStatusAction(b.id, 'CHECKED_OUT')}
                            className="min-h-[38px] text-xs"
                          >
                            <LogOut className="mr-1.5 size-3.5" />
                            Check Out
                          </Button>
                        )}
                        {!b.is_cancelled && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setChangeRoomBooking(b)}
                              className="min-h-[38px] text-xs"
                            >
                              <ArrowRightLeft className="mr-1.5 size-3.5" />
                              Change Room
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setEditingBooking(b)}
                              className="min-h-[38px] text-xs"
                            >
                              <Edit3 className="mr-1.5 size-3.5" />
                              Edit
                            </Button>
                          </>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setDetailBookingId(b.id)}
                          className="min-h-[38px] text-xs"
                        >
                          Details &amp; History
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))
              )}
            </TabsContent>
          )
        )}
      </Tabs>

      <BookingFormDialog
        open={newOpen || Boolean(editingBooking)}
        onOpenChange={(open) => {
          if (!open) {
            setNewOpen(false);
            setEditingBooking(null);
          }
        }}
        rooms={rooms}
        booking={editingBooking}
        defaultCheckInDate={todayDate}
        onSaved={refreshData}
      />

      <ChangeRoomDialog
        open={Boolean(changeRoomBooking)}
        onOpenChange={(open) => {
          if (!open) setChangeRoomBooking(null);
        }}
        booking={changeRoomBooking}
        rooms={rooms}
        allBookings={bookings}
        onChanged={refreshData}
      />

      <BookingDetailDialog
        bookingId={detailBookingId}
        open={Boolean(detailBookingId)}
        onOpenChange={(open) => {
          if (!open) setDetailBookingId(null);
        }}
        onEdit={(b) => setEditingBooking(b)}
        onChangeRoom={(b) => setChangeRoomBooking(b)}
        onMutated={refreshData}
      />
    </div>
  );
}
