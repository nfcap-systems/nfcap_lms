-- Minimal stand-ins for the Supabase-managed objects (`authenticated` role, `auth.users`,
-- `realtime.*`) that the realtime-broadcast migrations (prisma/migrations/202612*_add_*_realtime_broadcast)
-- assume exist on a real Supabase project. The CI/local test database is plain postgres:17-alpine
-- and has none of this, so `prisma migrate deploy` fails without it. Must run before migrate
-- deploy. realtime.send() is a no-op here — there's no real Realtime extension in the test DB to
-- publish to; these tests only need the migrations to apply cleanly, not to prove delivery.
do $$
begin
  if not exists (select from pg_roles where rolname = 'authenticated') then
    create role authenticated;
  end if;
end $$;

create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  raw_app_meta_data jsonb
);
create or replace function auth.uid() returns uuid
language sql stable
as $$ select null::uuid $$;

create schema if not exists realtime;
create table if not exists realtime.messages (
  id bigint generated always as identity primary key,
  topic text,
  payload jsonb,
  event text,
  private boolean,
  inserted_at timestamptz default now()
);
create or replace function realtime.topic() returns text
language sql stable
as $$ select ''::text $$;

create or replace function realtime.send(payload jsonb, event text, topic text, private boolean default true)
returns void
language plpgsql
as $$
begin
end;
$$;
