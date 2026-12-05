-- Incremental migration: Add Lodgify booking_code and booking_source (BOOKING_COM / WEB / EXTERNAL)
-- Run this in Supabase SQL Editor if 001_initial_schema.sql was already applied.

alter table public.bookings
  add column if not exists booking_code text;

alter table public.bookings
  add column if not exists booking_source text not null default 'EXTERNAL';

alter table public.bookings
  drop constraint if exists chk_booking_source;

alter table public.bookings
  add constraint chk_booking_source
  check (booking_source in ('BOOKING_COM', 'WEB', 'EXTERNAL'));

create unique index if not exists idx_bookings_unique_code
  on public.bookings (lower(trim(booking_code)))
  where booking_code is not null and is_cancelled = false;

-- Drop old function signatures so parameter defaults remain unambiguous
drop function if exists public.rpc_create_booking(text, uuid, integer, date, date, text, text);
drop function if exists public.rpc_update_booking(uuid, text, uuid, integer, date, date, text, text);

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
