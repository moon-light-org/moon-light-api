-- Apply to existing databases before enabling Home recommendations at scale.
create index if not exists location_checkins_location_id_idx
  on public.location_checkins (location_id);
