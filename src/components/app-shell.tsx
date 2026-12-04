'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BedDouble, CalendarDays, LayoutDashboard } from 'lucide-react';
import { cn } from 'cn';

const NAV_ITEMS = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/bookings', label: 'Bookings', icon: CalendarDays },
  { href: '/rooms', label: 'Rooms', icon: BedDouble },
] as const;

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      {/* Desktop compact sidebar */}
      <aside className="hidden md:flex md:w-56 md:shrink-0 md:flex-col md:border-r md:border-neutral-200 md:bg-white">
        <div className="flex h-14 items-center border-b border-neutral-200 px-4">
          <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight text-neutral-900">
            <span className="flex size-8 items-center justify-center rounded-lg bg-neutral-900 text-xs font-bold text-white">
              RT
            </span>
            <span className="text-base">Room Tracker</span>
          </Link>
        </div>

        <nav aria-label="Main navigation" className="flex flex-1 flex-col gap-1 p-3">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active =
              href === '/' ? pathname === '/' : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                  active
                    ? 'bg-neutral-900 text-white'
                    : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900'
                )}
              >
                <Icon className="size-4 shrink-0" />
                <span>{label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-neutral-200 px-4 py-3 text-xs text-neutral-500">
          <div>Timezone: Europe/Berlin</div>
          <div>Format: DD.MM.YYYY · 24h</div>
        </div>
      </aside>

      {/* Mobile compact top bar */}
      <header className="sticky top-0 z-30 flex h-13 items-center justify-between border-b border-neutral-200 bg-white/95 px-4 backdrop-blur md:hidden">
        <Link href="/" className="flex items-center gap-2 font-semibold text-neutral-900">
          <span className="flex size-7 items-center justify-center rounded-md bg-neutral-900 text-xs font-bold text-white">
            RT
          </span>
          <span className="text-base">Room Tracker</span>
        </Link>
        <span className="text-xs font-medium text-neutral-500">
          Europe/Berlin · 24h
        </span>
      </header>

      {/* Main content */}
      <main className="min-w-0 flex-1 pb-24 md:pb-8">
        <div className="mx-auto w-full max-w-5xl px-4 py-4 sm:px-6 sm:py-6">
          {children}
        </div>
      </main>

      {/* Mobile bottom navigation bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed right-0 bottom-0 left-0 z-40 border-t border-neutral-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      >
        <div className="grid grid-cols-3">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active =
              href === '/' ? pathname === '/' : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  'flex min-h-[56px] flex-col items-center justify-center gap-1 text-xs font-medium transition-colors',
                  active
                    ? 'text-neutral-900'
                    : 'text-neutral-500 hover:text-neutral-900'
                )}
              >
                <Icon
                  className={cn(
                    'size-5',
                    active ? 'stroke-[2.25] text-neutral-900' : 'text-neutral-500'
                  )}
                />
                <span className={cn(active && 'font-semibold')}>{label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
