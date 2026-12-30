begin;

create table public.practice_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  run_key uuid not null,
  lesson_id text not null check (char_length(lesson_id) between 1 and 180),
  updated_at bigint not null check (updated_at between 0 and 9007199254740991),
  elapsed_ms double precision not null check (elapsed_ms >= 0 and elapsed_ms < 'Infinity'::float8),
  event_index bigint not null check (event_index between 0 and 9007199254740991),
  measure bigint not null check (measure between 1 and 9007199254740991),
  progress double precision not null check (progress between 0 and 1),
  completed boolean not null,
  accuracy double precision not null check (accuracy between 0 and 100),
  correct bigint not null check (correct between 0 and 9007199254740991),
  wrong bigint not null check (wrong between 0 and 9007199254740991),
  missed bigint not null check (missed between 0 and 9007199254740991),
  extras bigint not null check (extras between 0 and 9007199254740991),
  wrong_octaves bigint not null check (wrong_octaves between 0 and 9007199254740991),
  early_releases bigint not null check (early_releases between 0 and 9007199254740991),
  left_correct bigint not null check (left_correct between 0 and 9007199254740991),
  left_attempts bigint not null check (left_attempts between 0 and 9007199254740991),
  right_correct bigint not null check (right_correct between 0 and 9007199254740991),
  right_attempts bigint not null check (right_attempts between 0 and 9007199254740991),
  chords_correct bigint not null check (chords_correct between 0 and 9007199254740991),
  chords_attempts bigint not null check (chords_attempts between 0 and 9007199254740991),
  timing_correct bigint not null check (timing_correct between 0 and 9007199254740991),
  timing_attempts bigint not null check (timing_attempts between 0 and 9007199254740991),
  primary key (user_id, run_key)
);

create index practice_progress_by_time
  on public.practice_progress (user_id, updated_at desc, run_key);

revoke all on table public.practice_progress from public, anon, authenticated;
grant select, insert, update, delete on table public.practice_progress to authenticated;
alter table public.practice_progress enable row level security;

create policy read_own_progress on public.practice_progress
  for select to authenticated using ((select auth.uid()) = user_id);
create policy insert_own_progress on public.practice_progress
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy update_own_progress on public.practice_progress
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy delete_own_progress on public.practice_progress
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Atomic even when devices upsert the same run concurrently. Older updates
-- and retries do not overwrite a later or equally recent stored checkpoint.
create function public.guard_practice_progress() returns trigger
  language plpgsql security invoker set search_path = ''
as $$
begin
  if (new.user_id, new.run_key, new.lesson_id) is distinct from
     (old.user_id, old.run_key, old.lesson_id) then
    raise exception 'Practice run identity cannot change' using errcode = '23514';
  end if;
  if new.updated_at <= old.updated_at then
    return null;
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_practice_progress() from public, anon, authenticated;
create trigger keep_newest_progress before update on public.practice_progress
  for each row execute function public.guard_practice_progress();

commit;
