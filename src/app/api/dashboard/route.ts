import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { handleApiError } from '@/lib/api-response';
import { getDashboardService } from '@/lib/services/room-tracker-service';

export async function GET(request: NextRequest) {
  try {
    const dateParam = request.nextUrl.searchParams.get('date');
    const data = await getDashboardService(dateParam);
    return NextResponse.json(data);
  } catch (error) {
    return handleApiError(error);
  }
}
