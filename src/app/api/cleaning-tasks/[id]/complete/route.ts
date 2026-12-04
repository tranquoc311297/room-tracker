import { NextResponse } from 'next/server';
import { handleApiError } from '@/lib/api-response';
import { completeCleaningTaskService } from '@/lib/services/room-tracker-service';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const task = await completeCleaningTaskService(id, body);
    return NextResponse.json({ task });
  } catch (error) {
    return handleApiError(error);
  }
}
