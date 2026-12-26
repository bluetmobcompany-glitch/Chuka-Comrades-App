-- Keep the hostel form's free-text area field and the currently offered room types in sync with database validation.
alter table public.hostel_listings drop constraint if exists hostel_listings_area_check;
alter table public.hostel_listings add constraint hostel_listings_area_check
  check (length(trim(area)) between 2 and 100);
alter table public.hostel_rooms drop constraint if exists hostel_rooms_room_type_check;
alter table public.hostel_rooms add constraint hostel_rooms_room_type_check
  check (room_type in ('Single room','Two bed room','Bedsitter','One bedroom'));
