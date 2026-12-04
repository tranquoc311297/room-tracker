import { NextResponse } from 'next/server';
import { handleApiError } from '@/lib/api-response';
import { changeBookingRoomService } from '@/lib/services/room-tracker-service';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const result = await changeBookingRoomService(id, body);
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}
