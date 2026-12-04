import { NextResponse } from 'next/server';
import { handleApiError } from '@/lib/api-response';
import { cancelBookingService } from '@/lib/services/room-tracker-service';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const booking = await cancelBookingService(id, body);
    return NextResponse.json({ booking });
  } catch (error) {
    return handleApiError(error);
  }
}
