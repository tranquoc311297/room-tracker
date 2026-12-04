import { NextResponse } from 'next/server';
import { handleApiError } from '@/lib/api-response';
import {
  deleteRoomService,
  getRoomDetailsService,
  updateRoomService,
} from '@/lib/services/room-tracker-service';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const details = await getRoomDetailsService(id);
    return NextResponse.json(details);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const room = await updateRoomService(id, body);
    return NextResponse.json({ room });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    await deleteRoomService(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
