import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { handleApiError } from '@/lib/api-response';
import { listActivityLogsService } from '@/lib/services/room-tracker-service';

export async function GET(request: NextRequest) {
  try {
    const bookingId = request.nextUrl.searchParams.get('bookingId') ?? undefined;
    const roomId = request.nextUrl.searchParams.get('roomId') ?? undefined;
    const limitParam = request.nextUrl.searchParams.get('limit');
    const limit = limitParam ? Math.min(200, Math.max(1, Number(limitParam))) : 80;
    const logs = await listActivityLogsService({ bookingId, roomId, limit });
    return NextResponse.json({ logs });
  } catch (error) {
    return handleApiError(error);
  }
}
