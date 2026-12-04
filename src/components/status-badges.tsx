import { cn } from 'cn';
import type { CleaningStatus, GuestStatus } from '@/lib/types';

export function PriorityBadge({
  tone,
  label,
  className,
}: {
  tone: 'urgent' | 'prepare' | 'cleaned' | 'normal' | 'occupied';
  label: string;
  className?: string;
}) {
  const styles: Record<typeof tone, string> = {
    urgent: 'border-red-200 bg-red-50 text-red-800',
    prepare: 'border-orange-200 bg-orange-50 text-orange-800',
    cleaned: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    normal: 'border-neutral-200 bg-neutral-100 text-neutral-700',
    occupied: 'border-blue-200 bg-blue-50 text-blue-800',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold tracking-wide',
        styles[tone],
        className
      )}
    >
      {label}
    </span>
  );
}

export function GuestStatusBadge({
  status,
  isCancelled,
}: {
  status: GuestStatus;
  isCancelled?: boolean;
}) {
  if (isCancelled) {
    return <PriorityBadge tone="normal" label="CANCELLED" />;
  }

  switch (status) {
    case 'EXPECTED':
      return <PriorityBadge tone="prepare" label="EXPECTED" />;
    case 'CHECKED_IN':
      return <PriorityBadge tone="occupied" label="CHECKED-IN" />;
    case 'CHECKED_OUT':
      return <PriorityBadge tone="normal" label="CHECKED-OUT" />;
    case 'NO_SHOW':
      return <PriorityBadge tone="normal" label="NO-SHOW" />;
  }
}

export function CleaningStatusBadge({ status }: { status: CleaningStatus }) {
  return status === 'NOT_CLEANED' ? (
    <PriorityBadge tone="urgent" label="NOT CLEANED" />
  ) : (
    <PriorityBadge tone="cleaned" label="CLEANED" />
  );
}
