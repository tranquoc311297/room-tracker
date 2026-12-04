import { NextResponse } from 'next/server';
import { handleApiError } from '@/lib/api-response';
import {
  createRoomService,
  listRoomsService,
} from '@/lib/services/room-tracker-service';

export async function GET() {
  try {
    const rooms = await listRoomsService();
    return NextResponse.json({ rooms });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const room = await createRoomService(body);
    return NextResponse.json({ room }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
