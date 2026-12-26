-- ============================================================================
-- ECO school OLTINSOY — Supabase Database & Auth Schema (Applied to Cloud)
-- Project: eco-school-oltinsoy (https://lfjrndnfmmuneglemscx.supabase.co)
-- ============================================================================

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null,
  email text unique not null,
  phone text not null default '',
  full_name text not null,
  age integer not null check (age >= 4 and age <= 120),
  role text not null default 'member' check (role in ('member', 'observer_adult', 'observer_junior')),
  class_name text not null default '',
  eco_points integer not null default 10,
  created_at timestamptz not null default now()
);

create index if not exists idx_profiles_username_lower on public.profiles (lower(username));

create table if not exists public.event_participants (
  id bigint generated always as identity primary key,
  event_id text not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  username text not null,
  full_name text not null,
  role text not null default 'member',
  created_at timestamptz not null default now(),
  unique (event_id, user_id)
);

create index if not exists idx_event_participants_user_id on public.event_participants (user_id);
create index if not exists idx_event_participants_event_id on public.event_participants (event_id);

create table if not exists public.site_visits (
  id bigint generated always as identity primary key,
  visitor_hash text not null,
  device_type text not null default 'desktop',
  page text not null default 'about',
  user_id uuid references auth.users(id) on delete set null,
  visited_date date not null default current_date,
  created_at timestamptz not null default now()
);

create index if not exists idx_site_visits_date on public.site_visits (visited_date);
create index if not exists idx_site_visits_user_id on public.site_visits (user_id);

create or replace function public.handle_new_eco_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_age int;
  v_role text;
  v_username text;
begin
  v_age := coalesce((new.raw_user_meta_data->>'age')::int, 16);
  if v_age >= 12 and v_age <= 18 then
    v_role := 'member';
  elsif v_age > 18 then
    v_role := 'observer_adult';
  else
    v_role := 'observer_junior';
  end if;

  v_username := lower(trim(coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1) || '_' || substr(new.id::text, 1, 4))));

  insert into public.profiles (id, username, email, phone, full_name, age, role, class_name, eco_points)
  values (
    new.id,
    v_username,
    new.email,
    coalesce(new.raw_user_meta_data->>'phone', ''),
    coalesce(new.raw_user_meta_data->>'full_name', v_username),
    v_age,
    v_role,
    case when v_role = 'member' then coalesce(new.raw_user_meta_data->>'class_name', '') else '' end,
    10
  )
  on conflict (id) do update set
    email = excluded.email,
    phone = case when excluded.phone <> '' then excluded.phone else public.profiles.phone end;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created_eco on auth.users;
create trigger on_auth_user_created_eco
  after insert on auth.users
  for each row execute procedure public.handle_new_eco_user();

revoke execute on function public.handle_new_eco_user() from public, anon, authenticated;

create or replace function public.get_email_by_username(p_username text)
returns text
language sql
security invoker
set search_path = ''
as $$
  select email
  from public.profiles
  where lower(username) = lower(trim(p_username))
  limit 1;
$$;

create or replace function public.is_username_taken(p_username text)
returns boolean
language sql
security invoker
set search_path = ''
as $$
  select exists(
    select 1
    from public.profiles
    where lower(username) = lower(trim(p_username))
  );
$$;

grant usage on schema public to anon, authenticated;
grant select, insert, update on public.profiles to anon, authenticated;
grant select, insert, delete on public.event_participants to anon, authenticated;
grant select, insert on public.site_visits to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
grant execute on function public.get_email_by_username(text) to anon, authenticated;
grant execute on function public.is_username_taken(text) to anon, authenticated;

alter table public.profiles enable row level security;
alter table public.event_participants enable row level security;
alter table public.site_visits enable row level security;

-- EVENT COMMENTS TABLE (Loyihalar, eko-darslar va tadbirlar izohlari)
create table if not exists public.event_comments (
  id bigint generated always as identity primary key,
  event_id text not null,
  user_id uuid references public.profiles(id) on delete set null,
  author_name text not null check (char_length(trim(author_name)) between 1 and 80),
  author_username text not null default '',
  author_role text not null default 'guest',
  author_class text not null default '',
  content text not null check (char_length(trim(content)) between 1 and 1000),
  created_at timestamptz not null default now()
);

create index if not exists idx_event_comments_event_id on public.event_comments (event_id, created_at desc);
create index if not exists idx_event_comments_user_id on public.event_comments (user_id);

grant select, insert, delete on public.event_comments to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;

alter table public.event_comments enable row level security;

drop policy if exists "Event comments viewable by everyone" on public.event_comments;
create policy "Event comments viewable by everyone"
  on public.event_comments for select
  to anon, authenticated
  using (true);

drop policy if exists "Anyone can post event comments" on public.event_comments;
create policy "Anyone can post event comments"
  on public.event_comments for insert
  to anon, authenticated
  with check (
    char_length(trim(content)) >= 1
    and ((user_id is null) or ((select auth.uid()) = user_id))
  );

drop policy if exists "Users can delete own event comments" on public.event_comments;
create policy "Users can delete own event comments"
  on public.event_comments for delete
  to authenticated
  using ((select auth.uid()) = user_id);
