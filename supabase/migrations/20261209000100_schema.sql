-- Ironwood schema.
-- Every user-owned row carries user_id and is locked to its owner with RLS.
-- Exercises with owner_id = null are the shared library everyone can read.
-- Rows are soft-deleted (deleted_at) so devices can sync deletions.
-- Weights are kg, distances km, lengths cm, durations seconds.

-- ---------------------------------------------------------------- helpers

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------- profiles

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
create policy "profiles: read own" on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy "profiles: update own" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- ---------------------------------------------------------------- exercises

create table public.exercises (
  -- Built-in exercises use readable slugs ('bench-press-barbell'); custom ones use a uuid string.
  id text primary key check (char_length(id) between 1 and 80),
  owner_id uuid references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  type text not null check (type in ('weight_reps', 'reps_only', 'weighted_bodyweight', 'assisted_bodyweight', 'duration', 'weight_duration', 'distance_duration', 'weight_distance')),
  equipment text not null check (equipment in ('none', 'barbell', 'dumbbell', 'kettlebell', 'machine', 'cable', 'plate', 'band', 'suspension', 'other')),
  primary_muscle text not null check (primary_muscle in ('abdominals', 'abductors', 'adductors', 'biceps', 'calves', 'cardio', 'chest', 'forearms', 'full_body', 'glutes', 'hamstrings', 'lats', 'lower_back', 'neck', 'quadriceps', 'shoulders', 'traps', 'triceps', 'upper_back', 'other')),
  secondary_muscles text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index exercises_owner_updated on public.exercises (owner_id, updated_at);
create trigger exercises_updated_at before update on public.exercises
  for each row execute function public.set_updated_at();

alter table public.exercises enable row level security;
create policy "exercises: read shared and own" on public.exercises for select to authenticated
  using (owner_id is null or owner_id = (select auth.uid()));
create policy "exercises: insert own" on public.exercises for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "exercises: update own" on public.exercises for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------- routine folders

create table public.folders (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  position integer not null default 0,
  collapsed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index folders_user_updated on public.folders (user_id, updated_at);
create trigger folders_updated_at before update on public.folders
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------- routines

create table public.routines (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  folder_id uuid references public.folders (id) on delete set null,
  name text not null check (char_length(name) between 1 and 120),
  notes text not null default '',
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index routines_user_updated on public.routines (user_id, updated_at);
create index routines_folder on public.routines (folder_id);
create trigger routines_updated_at before update on public.routines
  for each row execute function public.set_updated_at();

create table public.routine_exercises (
  id uuid primary key,
  routine_id uuid not null references public.routines (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  exercise_id text not null references public.exercises (id),
  position integer not null,
  notes text not null default '',
  rest_seconds integer not null default 0 check (rest_seconds between 0 and 3600),
  superset_id integer
);

create index routine_exercises_routine on public.routine_exercises (routine_id, position);
create index routine_exercises_exercise on public.routine_exercises (exercise_id);
create index routine_exercises_user on public.routine_exercises (user_id);

create table public.routine_sets (
  id uuid primary key,
  routine_exercise_id uuid not null references public.routine_exercises (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  position integer not null,
  type text not null default 'normal' check (type in ('normal', 'warmup', 'drop', 'failure')),
  weight_kg numeric(8, 3),
  reps integer check (reps >= 0),
  distance_km numeric(10, 4),
  duration_seconds integer check (duration_seconds >= 0),
  rpe numeric(3, 1) check (rpe between 1 and 10)
);

create index routine_sets_parent on public.routine_sets (routine_exercise_id, position);
create index routine_sets_user on public.routine_sets (user_id);

-- ---------------------------------------------------------------- workouts

create table public.workouts (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  routine_id uuid references public.routines (id) on delete set null,
  name text not null check (char_length(name) between 1 and 120),
  notes text not null default '',
  started_at timestamptz not null,
  ended_at timestamptz not null,
  health_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (ended_at >= started_at)
);

create index workouts_user_started on public.workouts (user_id, started_at desc);
create index workouts_user_updated on public.workouts (user_id, updated_at);
create index workouts_routine on public.workouts (routine_id);
create trigger workouts_updated_at before update on public.workouts
  for each row execute function public.set_updated_at();

create table public.workout_exercises (
  id uuid primary key,
  workout_id uuid not null references public.workouts (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  exercise_id text not null references public.exercises (id),
  position integer not null,
  notes text not null default '',
  rest_seconds integer not null default 0 check (rest_seconds between 0 and 3600),
  superset_id integer
);

create index workout_exercises_workout on public.workout_exercises (workout_id, position);
create index workout_exercises_exercise on public.workout_exercises (user_id, exercise_id);

create table public.workout_sets (
  id uuid primary key,
  workout_exercise_id uuid not null references public.workout_exercises (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  position integer not null,
  type text not null default 'normal' check (type in ('normal', 'warmup', 'drop', 'failure')),
  weight_kg numeric(8, 3),
  reps integer check (reps >= 0),
  distance_km numeric(10, 4),
  duration_seconds integer check (duration_seconds >= 0),
  rpe numeric(3, 1) check (rpe between 1 and 10)
);

create index workout_sets_parent on public.workout_sets (workout_exercise_id, position);
create index workout_sets_user on public.workout_sets (user_id);

-- ---------------------------------------------------------------- measurements

create table public.measurements (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  measured_at timestamptz not null,
  weight_kg numeric(6, 2),
  body_fat_pct numeric(4, 1) check (body_fat_pct between 0 and 100),
  neck_cm numeric(5, 1),
  shoulders_cm numeric(5, 1),
  chest_cm numeric(5, 1),
  left_bicep_cm numeric(5, 1),
  right_bicep_cm numeric(5, 1),
  left_forearm_cm numeric(5, 1),
  right_forearm_cm numeric(5, 1),
  abdomen_cm numeric(5, 1),
  waist_cm numeric(5, 1),
  hips_cm numeric(5, 1),
  left_thigh_cm numeric(5, 1),
  right_thigh_cm numeric(5, 1),
  left_calf_cm numeric(5, 1),
  right_calf_cm numeric(5, 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index measurements_user_measured on public.measurements (user_id, measured_at desc);
create index measurements_user_updated on public.measurements (user_id, updated_at);
create trigger measurements_updated_at before update on public.measurements
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------- owner-only RLS

do $$
declare
  t text;
begin
  foreach t in array array['folders', 'routines', 'routine_exercises', 'routine_sets', 'workouts', 'workout_exercises', 'workout_sets', 'measurements']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "%s: select own" on public.%I for select to authenticated using (user_id = (select auth.uid()))', t, t);
    execute format('create policy "%s: insert own" on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t, t);
    execute format('create policy "%s: update own" on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t, t);
    execute format('create policy "%s: delete own" on public.%I for delete to authenticated using (user_id = (select auth.uid()))', t, t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------- API keys

create table public.api_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  -- First characters of the key, shown in the UI so people can tell keys apart.
  prefix text not null,
  -- sha256 of the full key, hex. The key itself is never stored.
  key_hash text not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

create index api_keys_user on public.api_keys (user_id);

alter table public.api_keys enable row level security;
create policy "api_keys: select own" on public.api_keys for select to authenticated using (user_id = (select auth.uid()));
create policy "api_keys: update own" on public.api_keys for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- No insert policy: keys are minted by create_api_key() so the hash is always computed server-side.
-- Hide the hash from clients: a column-level revoke is a no-op while the
-- table-level grant exists, so drop that and grant the safe columns back.
revoke all on public.api_keys from anon, authenticated;
grant select (id, user_id, name, prefix, created_at, last_used_at, revoked_at) on public.api_keys to authenticated;
grant update (name, revoked_at) on public.api_keys to authenticated;
