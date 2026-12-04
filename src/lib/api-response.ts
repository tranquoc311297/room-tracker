import { NextResponse } from 'next/server';
import { unstable_rethrow } from 'next/navigation';
import { ZodError } from 'zod';
import { AppError } from '@/lib/db/errors';

export function handleApiError(error: unknown) {
  unstable_rethrow(error);

  if (error instanceof ZodError) {
    const firstIssue = error.issues[0];
    return NextResponse.json(
      {
        error: firstIssue?.message ?? 'Validation failed',
        code: 'VALIDATION_ERROR',
        issues: error.issues,
      },
      { status: 400 }
    );
  }

  if (error instanceof AppError) {
    return NextResponse.json(
      {
        error: error.message,
        code: error.code,
        details: error.details ?? null,
      },
      { status: error.status }
    );
  }

  console.error('Unexpected API error:', error);
  return NextResponse.json(
    {
      error: 'An unexpected server error occurred',
      code: 'INTERNAL_ERROR',
    },
    { status: 500 }
  );
}
