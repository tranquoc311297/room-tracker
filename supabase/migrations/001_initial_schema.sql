-- Room Tracker: Initial PostgreSQL Schema & Atomic RPC Functions
-- Target: Supabase PostgreSQL

create extension if not exists pgcrypto;

-- 1. Rooms
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  room_number text not null unique,
  room_type text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_rooms_room_number on public.rooms (room_number);

-- 2. Bookings (Minimal guest data: guest_name only)
create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  booking_code text,
  booking_source text not null default 'EXTERNAL'
    check (booking_source in ('BOOKING_COM', 'WEB', 'EXTERNAL')),
  guest_name text not null check (char_length(trim(guest_name)) > 0),
  room_id uuid not null references public.rooms(id) on delete restrict,
  guest_count integer not null default 1 check (guest_count >= 1),
  check_in_date date not null,
  check_out_date date not null,
  expected_arrival_time text,
  actual_check_in_at timestamptz,
  actual_check_out_at timestamptz,
  guest_status text not null default 'EXPECTED'
    check (guest_status in ('EXPECTED', 'CHECKED_IN', 'CHECKED_OUT', 'NO_SHOW')),
  is_cancelled boolean not null default false,
  cancelled_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_booking_dates check (check_out_date > check_in_date),
  constraint chk_expected_arrival_time check (
    expected_arrival_time is null or expected_arrival_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
  )
);

create index if not exists idx_bookings_room_dates
  on public.bookings (room_id, check_in_date, check_out_date)
  where is_cancelled = false;

create index if not exists idx_bookings_dates
  on public.bookings (check_in_date, check_out_date)
  where is_cancelled = false;

create unique index if not exists idx_bookings_unique_code
  on public.bookings (lower(trim(booking_code)))
  where booking_code is not null and is_cancelled = false;

-- 3. Cleaning Tasks (Independent of booking/room status, persisted across days)
create table if not exists public.cleaning_tasks (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete restrict,
  booking_id uuid not null references public.bookings(id) on delete restrict,
  guest_name text not null,
  checkout_date date not null,
  cleaning_status text not null default 'NOT_CLEANED'
    check (cleaning_status in ('NOT_CLEANED', 'CLEANED')),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  notes text,
  constraint uq_cleaning_tasks_booking unique (booking_id)
);

create index if not exists idx_cleaning_tasks_pending
  on public.cleaning_tasks (cleaning_status, checkout_date, room_id);

-- 4. Room Change History
create table if not exists public.room_change_history (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  old_room_id uuid not null references public.rooms(id) on delete restrict,
  new_room_id uuid not null references public.rooms(id) on delete restrict,
  reason text,
  changed_at timestamptz not null default now()
);

create index if not exists idx_room_change_history_booking
  on public.room_change_history (booking_id, changed_at desc);

-- 5. Activity Logs
create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  action_type text not null check (
    action_type in (
      'BOOKING_CREATED',
      'BOOKING_EDITED',
      'BOOKING_CANCELLED',
      'GUEST_CHECKED_IN',
      'GUEST_CHECKED_OUT',
      'ROOM_ASSIGNMENT_CHANGED',
      'CLEANING_TASK_CREATED',
      'CLEANING_TASK_COMPLETED'
    )
  ),
  entity_type text not null check (entity_type in ('BOOKING', 'ROOM', 'CLEANING_TASK')),
  entity_id uuid not null,
  room_id uuid references public.rooms(id) on delete set null,
  booking_id uuid references public.bookings(id) on delete set null,
  previous_value text,
  new_value text,
  reason text,
  created_at timestamptz not null default now()
);

create index if not exists idx_activity_logs_created_at
  on public.activity_logs (created_at desc);

create index if not exists idx_activity_logs_booking
  on public.activity_logs (booking_id, created_at desc);

create index if not exists idx_activity_logs_room
  on public.activity_logs (room_id, created_at desc);

-- Trigger to keep updated_at fresh
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_rooms_updated_at on public.rooms;
create trigger trg_rooms_updated_at
  before update on public.rooms
  for each row execute function public.set_updated_at();

drop trigger if exists trg_bookings_updated_at on public.bookings;
create trigger trg_bookings_updated_at
  before update on public.bookings
  for each row execute function public.set_updated_at();

-- =====================================================================
-- Atomic RPC Functions (run inside single PostgreSQL transaction)
-- =====================================================================

-- Create Booking with duplicate code + overlap check + activity log
create or replace function public.rpc_create_booking(
  p_guest_name text,
  p_room_id uuid,
  p_guest_count integer,
  p_check_in_date date,
  p_check_out_date date,
  p_expected_arrival_time text default null,
  p_notes text default null,
  p_booking_code text default null,
  p_booking_source text default 'EXTERNAL'
)
returns public.bookings
language plpgsql
security definer
as $$
declare
  v_room public.rooms;
  v_conflict public.bookings;
  v_booking public.bookings;
  v_code text;
  v_source text;
begin
  if p_check_out_date <= p_check_in_date then
    raise exception 'Check-out date must be later than check-in date' using errcode = '22023';
  end if;

  v_code := nullif(trim(coalesce(p_booking_code, '')), '');
  v_source := coalesce(nullif(trim(coalesce(p_booking_source, '')), ''), 'EXTERNAL');

  if v_source not in ('BOOKING_COM', 'WEB', 'EXTERNAL') then
    raise exception 'Invalid booking source' using errcode = '22023';
  end if;

  select * into v_room from public.rooms where id = p_room_id for update;
  if not found then
    raise exception 'Room not found' using errcode = 'P0002';
  end if;

  if v_code is not null then
    select * into v_conflict
    from public.bookings
    where booking_code is not null
      and lower(trim(booking_code)) = lower(v_code)
      and is_cancelled = false
    limit 1;

    if found then
      raise exception 'DUPLICATE_CODE:%|%|%|%',
        v_conflict.booking_code, v_conflict.guest_name, v_conflict.check_in_date, v_conflict.check_out_date
        using errcode = '23505';
    end if;
  end if;

  select * into v_conflict
  from public.bookings
  where room_id = p_room_id
    and is_cancelled = false
    and guest_status <> 'NO_SHOW'
    and check_in_date < p_check_out_date
    and check_out_date > p_check_in_date
  limit 1;

  if found then
    raise exception 'BOOKING_CONFLICT:%|%|%|%',
      coalesce(v_conflict.booking_code, ''), v_conflict.guest_name, v_conflict.check_in_date, v_conflict.check_out_date
      using errcode = '23P01';
  end if;

  insert into public.bookings (
    guest_name,
    room_id,
    guest_count,
    check_in_date,
    check_out_date,
    expected_arrival_time,
    guest_status,
    notes,
    booking_code,
    booking_source
  ) values (
    trim(p_guest_name),
    p_room_id,
    p_guest_count,
    p_check_in_date,
    p_check_out_date,
    nullif(trim(coalesce(p_expected_arrival_time, '')), ''),
    'EXPECTED',
    nullif(trim(coalesce(p_notes, '')), ''),
    v_code,
    v_source
  )
  returning * into v_booking;

  insert into public.activity_logs (
    action_type, entity_type, entity_id, room_id, booking_id, new_value
  ) values (
    'BOOKING_CREATED',
    'BOOKING',
    v_booking.id,
    v_room.id,
    v_booking.id,
    format(
      'Room %s · %s%s [%s] (%s – %s)',
      v_room.room_number,
      v_booking.guest_name,
      case when v_booking.booking_code is not null then format(' #%s', v_booking.booking_code) else '' end,
      v_booking.booking_source,
      v_booking.check_in_date,
      v_booking.check_out_date
    )
  );

  return v_booking;
end;
$$;

-- Update Booking with duplicate code + overlap check + activity log
create or replace function public.rpc_update_booking(
  p_booking_id uuid,
  p_guest_name text,
  p_room_id uuid,
  p_guest_count integer,
  p_check_in_date date,
  p_check_out_date date,
  p_expected_arrival_time text default null,
  p_notes text default null,
  p_booking_code text default null,
  p_booking_source text default 'EXTERNAL'
)
returns public.bookings
language plpgsql
security definer
as $$
declare
  v_existing public.bookings;
  v_room public.rooms;
  v_conflict public.bookings;
  v_updated public.bookings;
  v_code text;
  v_source text;
begin
  if p_check_out_date <= p_check_in_date then
    raise exception 'Check-out date must be later than check-in date' using errcode = '22023';
  end if;

  v_code := nullif(trim(coalesce(p_booking_code, '')), '');
  v_source := coalesce(nullif(trim(coalesce(p_booking_source, '')), ''), 'EXTERNAL');

  if v_source not in ('BOOKING_COM', 'WEB', 'EXTERNAL') then
    raise exception 'Invalid booking source' using errcode = '22023';
  end if;

  select * into v_existing from public.bookings where id = p_booking_id for update;
  if not found then
    raise exception 'Booking not found' using errcode = 'P0002';
  end if;

  select * into v_room from public.rooms where id = p_room_id for update;
  if not found then
    raise exception 'Room not found' using errcode = 'P0002';
  end if;

  if v_existing.is_cancelled = false and v_code is not null then
    select * into v_conflict
    from public.bookings
    where id <> p_booking_id
      and booking_code is not null
      and lower(trim(booking_code)) = lower(v_code)
      and is_cancelled = false
    limit 1;

    if found then
      raise exception 'DUPLICATE_CODE:%|%|%|%',
        v_conflict.booking_code, v_conflict.guest_name, v_conflict.check_in_date, v_conflict.check_out_date
        using errcode = '23505';
    end if;
  end if;

  if v_existing.is_cancelled = false then
    select * into v_conflict
    from public.bookings
    where room_id = p_room_id
      and id <> p_booking_id
      and is_cancelled = false
      and guest_status <> 'NO_SHOW'
      and check_in_date < p_check_out_date
      and check_out_date > p_check_in_date
    limit 1;

    if found then
      raise exception 'BOOKING_CONFLICT:%|%|%|%',
        coalesce(v_conflict.booking_code, ''), v_conflict.guest_name, v_conflict.check_in_date, v_conflict.check_out_date
        using errcode = '23P01';
    end if;
  end if;

  update public.bookings
  set
    guest_name = trim(p_guest_name),
    room_id = p_room_id,
    guest_count = p_guest_count,
    check_in_date = p_check_in_date,
    check_out_date = p_check_out_date,
    expected_arrival_time = nullif(trim(coalesce(p_expected_arrival_time, '')), ''),
    notes = nullif(trim(coalesce(p_notes, '')), ''),
    booking_code = v_code,
    booking_source = v_source
  where id = p_booking_id
  returning * into v_updated;

  insert into public.activity_logs (
    action_type, entity_type, entity_id, room_id, booking_id, previous_value, new_value
  ) values (
    'BOOKING_EDITED',
    'BOOKING',
    v_updated.id,
    v_room.id,
    v_updated.id,
    format('%s (%s – %s)', v_existing.guest_name, v_existing.check_in_date, v_existing.check_out_date),
    format(
      'Room %s · %s%s [%s] (%s – %s)',
      v_room.room_number,
      v_updated.guest_name,
      case when v_updated.booking_code is not null then format(' #%s', v_updated.booking_code) else '' end,
      v_updated.booking_source,
      v_updated.check_in_date,
      v_updated.check_out_date
    )
  );

  return v_updated;
end;
$$;

-- Cancel Booking + activity log
create or replace function public.rpc_cancel_booking(
  p_booking_id uuid,
  p_reason text default null
)
returns public.bookings
language plpgsql
security definer
as $$
declare
  v_existing public.bookings;
  v_room public.rooms;
  v_updated public.bookings;
begin
  select * into v_existing from public.bookings where id = p_booking_id for update;
  if not found then
    raise exception 'Booking not found' using errcode = 'P0002';
  end if;

  select * into v_room from public.rooms where id = v_existing.room_id;

  update public.bookings
  set is_cancelled = true,
      cancelled_at = coalesce(cancelled_at, now())
  where id = p_booking_id
  returning * into v_updated;

  insert into public.activity_logs (
    action_type, entity_type, entity_id, room_id, booking_id, previous_value, new_value, reason
  ) values (
    'BOOKING_CANCELLED',
    'BOOKING',
    v_updated.id,
    v_updated.room_id,
    v_updated.id,
    v_existing.guest_status,
    'CANCELLED',
    nullif(trim(coalesce(p_reason, '')), '')
  );

  return v_updated;
end;
$$;

-- Update Guest Status (automatically creates cleaning task on CHECKED_OUT, prevents duplicates)
create or replace function public.rpc_update_guest_status(
  p_booking_id uuid,
  p_new_status text,
  p_checkout_date date
)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_existing public.bookings;
  v_room public.rooms;
  v_updated public.bookings;
  v_task public.cleaning_tasks;
  v_action text;
begin
  if p_new_status not in ('EXPECTED', 'CHECKED_IN', 'CHECKED_OUT', 'NO_SHOW') then
    raise exception 'Invalid guest status' using errcode = '22023';
  end if;

  select * into v_existing from public.bookings where id = p_booking_id for update;
  if not found then
    raise exception 'Booking not found' using errcode = 'P0002';
  end if;

  if v_existing.is_cancelled then
    raise exception 'Cannot update status of a cancelled booking' using errcode = '22023';
  end if;

  select * into v_room from public.rooms where id = v_existing.room_id;

  update public.bookings
  set
    guest_status = p_new_status,
    actual_check_in_at = case
      when p_new_status = 'CHECKED_IN' then coalesce(actual_check_in_at, now())
      else actual_check_in_at
    end,
    actual_check_out_at = case
      when p_new_status = 'CHECKED_OUT' then coalesce(actual_check_out_at, now())
      else actual_check_out_at
    end
  where id = p_booking_id
  returning * into v_updated;

  v_action := case
    when p_new_status = 'CHECKED_IN' then 'GUEST_CHECKED_IN'
    when p_new_status = 'CHECKED_OUT' then 'GUEST_CHECKED_OUT'
    else 'BOOKING_EDITED'
  end;

  if v_existing.guest_status <> p_new_status then
    insert into public.activity_logs (
      action_type, entity_type, entity_id, room_id, booking_id, previous_value, new_value
    ) values (
      v_action,
      'BOOKING',
      v_updated.id,
      v_updated.room_id,
      v_updated.id,
      v_existing.guest_status,
      p_new_status
    );
  end if;

  if p_new_status = 'CHECKED_OUT' then
    insert into public.cleaning_tasks (
      room_id, booking_id, guest_name, checkout_date, cleaning_status
    ) values (
      v_updated.room_id,
      v_updated.id,
      v_updated.guest_name,
      p_checkout_date,
      'NOT_CLEANED'
    )
    on conflict (booking_id) do nothing
    returning * into v_task;

    if found then
      insert into public.activity_logs (
        action_type, entity_type, entity_id, room_id, booking_id, new_value
      ) values (
        'CLEANING_TASK_CREATED',
        'CLEANING_TASK',
        v_task.id,
        v_task.room_id,
        v_task.booking_id,
        format('Room %s · NOT_CLEANED (%s)', v_room.room_number, v_task.checkout_date)
      );
    else
      select * into v_task from public.cleaning_tasks where booking_id = v_updated.id;
    end if;
  end if;

  return jsonb_build_object(
    'booking', to_jsonb(v_updated),
    'cleaning_task', case when v_task.id is not null then to_jsonb(v_task) else null end
  );
end;
$$;

-- Atomic Room Change with history + conflict validation + activity log
create or replace function public.rpc_change_booking_room(
  p_booking_id uuid,
  p_new_room_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_booking public.bookings;
  v_old_room public.rooms;
  v_new_room public.rooms;
  v_conflict public.bookings;
  v_updated public.bookings;
  v_history public.room_change_history;
begin
  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then
    raise exception 'Booking not found' using errcode = 'P0002';
  end if;

  if v_booking.is_cancelled then
    raise exception 'Cannot change room of a cancelled booking' using errcode = '22023';
  end if;

  if v_booking.room_id = p_new_room_id then
    raise exception 'Booking is already assigned to this room' using errcode = '22023';
  end if;

  -- Lock rooms in deterministic order
  perform 1 from public.rooms where id in (v_booking.room_id, p_new_room_id) order by id for update;

  select * into v_old_room from public.rooms where id = v_booking.room_id;
  select * into v_new_room from public.rooms where id = p_new_room_id;
  if not found then
    raise exception 'Target room not found' using errcode = 'P0002';
  end if;

  select * into v_conflict
  from public.bookings
  where room_id = p_new_room_id
    and id <> p_booking_id
    and is_cancelled = false
    and guest_status <> 'NO_SHOW'
    and check_in_date < v_booking.check_out_date
    and check_out_date > v_booking.check_in_date
  limit 1;

  if found then
    raise exception 'BOOKING_CONFLICT:% (% to %)', v_conflict.guest_name, v_conflict.check_in_date, v_conflict.check_out_date
      using errcode = '23P01';
  end if;

  update public.bookings
  set room_id = p_new_room_id
  where id = p_booking_id
  returning * into v_updated;

  insert into public.room_change_history (
    booking_id, old_room_id, new_room_id, reason
  ) values (
    p_booking_id, v_old_room.id, v_new_room.id, nullif(trim(coalesce(p_reason, '')), '')
  )
  returning * into v_history;

  insert into public.activity_logs (
    action_type, entity_type, entity_id, room_id, booking_id, previous_value, new_value, reason
  ) values (
    'ROOM_ASSIGNMENT_CHANGED',
    'BOOKING',
    p_booking_id,
    v_new_room.id,
    p_booking_id,
    v_old_room.room_number,
    v_new_room.room_number,
    nullif(trim(coalesce(p_reason, '')), '')
  );

  return jsonb_build_object(
    'booking', to_jsonb(v_updated),
    'history', to_jsonb(v_history)
  );
end;
$$;

-- Complete Cleaning Task + activity log
create or replace function public.rpc_complete_cleaning_task(
  p_task_id uuid,
  p_notes text default null
)
returns public.cleaning_tasks
language plpgsql
security definer
as $$
declare
  v_existing public.cleaning_tasks;
  v_room public.rooms;
  v_updated public.cleaning_tasks;
begin
  select * into v_existing from public.cleaning_tasks where id = p_task_id for update;
  if not found then
    raise exception 'Cleaning task not found' using errcode = 'P0002';
  end if;

  if v_existing.cleaning_status = 'CLEANED' then
    return v_existing;
  end if;

  select * into v_room from public.rooms where id = v_existing.room_id;

  update public.cleaning_tasks
  set
    cleaning_status = 'CLEANED',
    completed_at = now(),
    notes = coalesce(nullif(trim(coalesce(p_notes, '')), ''), notes)
  where id = p_task_id
  returning * into v_updated;

  insert into public.activity_logs (
    action_type, entity_type, entity_id, room_id, booking_id, previous_value, new_value, reason
  ) values (
    'CLEANING_TASK_COMPLETED',
    'CLEANING_TASK',
    v_updated.id,
    v_updated.room_id,
    v_updated.booking_id,
    'NOT_CLEANED',
    'CLEANED',
    nullif(trim(coalesce(p_notes, '')), '')
  );

  return v_updated;
end;
$$;
