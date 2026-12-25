-- Get-Together RSVP — Supabase schema
-- Run this whole file once in Supabase: SQL Editor -> New query -> paste -> Run.
--
-- IMPORTANT — host PIN:
-- Near the bottom there is a line with CHANGE_ME_PIN. Before running,
-- replace CHANGE_ME_PIN with the real PIN *in the SQL editor only*.
-- Do NOT save/commit the version with the real PIN in it.
-- Only a bcrypt hash of the PIN is stored in the database.

create extension if not exists pgcrypto with schema extensions;

-- ---------- tables ----------

create table if not exists public.events (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (char_length(trim(title)) > 0),
  event_date date not null,
  event_time time,
  place      text not null default '',
  note       text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.rsvps (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null references public.events(id) on delete cascade,
  name       text not null check (char_length(trim(name)) > 0),
  -- one answer per person per get-together; answering again updates it
  name_key   text generated always as (lower(trim(name))) stored,
  status     text not null check (status in ('yes', 'maybe', 'no')),
  guests     int  not null default 0 check (guests between 0 and 20),
  bringing   text not null default '',
  updated_at timestamptz not null default now(),
  unique (event_id, name_key)
);

-- Private schema: not exposed by the Supabase API, no public access.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.host_config (
  id       int primary key check (id = 1),
  pin_hash text not null
);
revoke all on private.host_config from public, anon, authenticated;

-- ---------- row level security ----------

alter table public.events enable row level security;
alter table public.rsvps  enable row level security;

-- Everyone with the link can READ get-togethers and answers.
drop policy if exists "public read events" on public.events;
create policy "public read events" on public.events
  for select to anon, authenticated using (true);

drop policy if exists "public read rsvps" on public.rsvps;
create policy "public read rsvps" on public.rsvps
  for select to anon, authenticated using (true);

-- Friends can add / update their own answer (matched by name).
-- Note: answers are name-based with no accounts, so anyone who knows a
-- name could change that answer. Fine for friends; host can remove junk.
drop policy if exists "public insert rsvps" on public.rsvps;
create policy "public insert rsvps" on public.rsvps
  for insert to anon, authenticated with check (true);

drop policy if exists "public update rsvps" on public.rsvps;
create policy "public update rsvps" on public.rsvps
  for update to anon, authenticated using (true) with check (true);

-- No public write to events at all, and no public delete of answers.
-- Host writes go only through the PIN-checked functions below.
revoke insert, update, delete on public.events from anon, authenticated;
revoke delete on public.rsvps from anon, authenticated;
grant select on public.events, public.rsvps to anon, authenticated;
grant insert, update on public.rsvps to anon, authenticated;

-- ---------- host PIN check (server-side only) ----------

create or replace function private.pin_ok(p_pin text)
returns boolean
language plpgsql
security definer
set search_path = private, extensions, public
as $$
declare
  v_hash text;
begin
  select pin_hash into v_hash from private.host_config where id = 1;
  if v_hash is null or p_pin is null or p_pin = '' then
    return false;
  end if;
  return extensions.crypt(p_pin, v_hash) = v_hash;
end;
$$;
revoke all on function private.pin_ok(text) from public, anon, authenticated;

create or replace function public.verify_host_pin(p_pin text)
returns boolean
language plpgsql
security definer
set search_path = private, extensions, public
as $$
begin
  if private.pin_ok(p_pin) then
    return true;
  end if;
  perform pg_sleep(1);  -- slow down PIN guessing
  return false;
end;
$$;

-- ---------- host-only writes ----------

create or replace function public.create_event(
  p_pin text, p_title text, p_event_date date,
  p_event_time time default null, p_place text default '', p_note text default ''
)
returns public.events
language plpgsql
security definer
set search_path = private, extensions, public
as $$
declare
  v_row public.events;
begin
  if not private.pin_ok(p_pin) then
    perform pg_sleep(1);
    raise exception 'Wrong PIN';
  end if;
  insert into public.events (title, event_date, event_time, place, note)
  values (trim(p_title), p_event_date, p_event_time,
          coalesce(trim(p_place), ''), coalesce(trim(p_note), ''))
  returning * into v_row;
  return v_row;
end;
$$;

create or replace function public.update_event(
  p_pin text, p_id uuid, p_title text, p_event_date date,
  p_event_time time default null, p_place text default '', p_note text default ''
)
returns public.events
language plpgsql
security definer
set search_path = private, extensions, public
as $$
declare
  v_row public.events;
begin
  if not private.pin_ok(p_pin) then
    perform pg_sleep(1);
    raise exception 'Wrong PIN';
  end if;
  update public.events
     set title = trim(p_title), event_date = p_event_date,
         event_time = p_event_time,
         place = coalesce(trim(p_place), ''), note = coalesce(trim(p_note), '')
   where id = p_id
  returning * into v_row;
  if v_row.id is null then
    raise exception 'Get-together not found';
  end if;
  return v_row;
end;
$$;

create or replace function public.delete_event(p_pin text, p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = private, extensions, public
as $$
begin
  if not private.pin_ok(p_pin) then
    perform pg_sleep(1);
    raise exception 'Wrong PIN';
  end if;
  delete from public.events where id = p_id;  -- answers cascade-delete
  return true;
end;
$$;

create or replace function public.delete_rsvp(p_pin text, p_rsvp_id uuid)
returns boolean
language plpgsql
security definer
set search_path = private, extensions, public
as $$
begin
  if not private.pin_ok(p_pin) then
    perform pg_sleep(1);
    raise exception 'Wrong PIN';
  end if;
  delete from public.rsvps where id = p_rsvp_id;
  return true;
end;
$$;

grant execute on function public.verify_host_pin(text) to anon, authenticated;
grant execute on function public.create_event(text, text, date, time, text, text) to anon, authenticated;
grant execute on function public.update_event(text, uuid, text, date, time, text, text) to anon, authenticated;
grant execute on function public.delete_event(text, uuid) to anon, authenticated;
grant execute on function public.delete_rsvp(text, uuid) to anon, authenticated;

-- ---------- set the host PIN (hash only is stored) ----------
-- Replace CHANGE_ME_PIN with the real PIN in the SQL editor before running.
-- Never commit the real PIN. To change the PIN later, re-run just this
-- insert with the new PIN in place of the placeholder.

insert into private.host_config (id, pin_hash)
values (1, extensions.crypt('CHANGE_ME_PIN', extensions.gen_salt('bf')))
on conflict (id) do update set pin_hash = excluded.pin_hash;
