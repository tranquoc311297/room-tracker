import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { handleApiError } from '@/lib/api-response';
import { updateGuestStatusService } from '@/lib/services/room-tracker-service';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const dateOverride = request.nextUrl.searchParams.get('date');
    const result = await updateGuestStatusService(id, body, dateOverride);
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}
