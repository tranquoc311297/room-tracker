-- Optional sample data for testing Room Tracker (fictional guest names only)
insert into public.rooms (room_number, room_type, notes)
values
  ('101', 'Single', 'Quiet courtyard view'),
  ('102', 'Double', 'Near stairs, first floor'),
  ('103', 'Double', 'Balcony'),
  ('104', 'Suite', 'Corner room, extra sofa'),
  ('105', 'Double', 'Ground floor accessible'),
  ('106', 'Single', null)
on conflict (room_number) do nothing;
