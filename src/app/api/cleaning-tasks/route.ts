import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { handleApiError } from '@/lib/api-response';
import { listCleaningTasksService } from '@/lib/services/room-tracker-service';
import type { CleaningStatus } from '@/lib/types';

export async function GET(request: NextRequest) {
  try {
    const statusParam = request.nextUrl.searchParams.get('status');
    const status =
      statusParam === 'NOT_CLEANED' || statusParam === 'CLEANED'
        ? (statusParam as CleaningStatus)
        : undefined;
    const tasks = await listCleaningTasksService(status);
    return NextResponse.json({ tasks });
  } catch (error) {
    return handleApiError(error);
  }
}
