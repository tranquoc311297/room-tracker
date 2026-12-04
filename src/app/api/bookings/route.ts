import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { handleApiError } from '@/lib/api-response';
import {
  createBookingService,
  listBookingsService,
} from '@/lib/services/room-tracker-service';

export async function GET(request: NextRequest) {
  try {
    const roomId = request.nextUrl.searchParams.get('roomId') ?? undefined;
    const includeCancelled =
      request.nextUrl.searchParams.get('includeCancelled') === 'true';
    const bookings = await listBookingsService({ roomId, includeCancelled });
    return NextResponse.json({ bookings });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const booking = await createBookingService(body);
    return NextResponse.json({ booking }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
