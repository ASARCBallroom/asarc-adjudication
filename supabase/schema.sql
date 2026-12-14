-- ASARC adjudication: database setup for Supabase.
-- Paste this whole file into Supabase > SQL Editor and run it once (or apply it as a migration).
-- It is safe to run again: it only creates what is missing and replaces the functions.
--
-- Security model
--   * Anyone with the app link can READ the competition data (couples, heats, judge names)
--     and the live state (heat on the floor, published results). Nothing private lives there.
--   * Judges' raw marks are NOT readable by the public. They are copied into a heat's
--     published result only when the scrutineer publishes it.
--   * Every write goes through a function that checks a PIN. Judges can only submit
--     their own card; everything else needs the scrutineer PIN.
--   * PINs are stored hashed, and 5 wrong PINs for one name lock it for 10 minutes.

create extension if not exists pgcrypto with schema extensions;

create table if not exists comp_data (
  key text primary key,            -- 'comp', 'couples', 'heats', 'judges'
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists live (
  key text primary key,            -- 'onFloor', 'pub:<heat>', 'rn:<heat>', 'sub:<heat>:<judge>'
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists marks (
  heat_no text not null,
  judge_id text not null,
  payload jsonb not null,          -- {"marks": {dance: {bib: place}}, "crosses": {dance: {bib: true}}}
  submitted_at timestamptz not null default now(),
  primary key (heat_no, judge_id)
);

create table if not exists pins (
  who text primary key,            -- judge letter, or '__scrut' for the scrutineer
  pin text not null                -- bcrypt hash
);

create table if not exists pin_fails (
  who text primary key,
  n int not null default 0,
  last_at timestamptz not null default now()
);

-- Invigilator reports. Private: never readable by the public, only through the functions below.
create table if not exists reports (
  id text primary key,             -- made on the invigilator's tablet, so a re-send after a dropout is harmless
  heat_no text not null,
  bib int not null,
  dance text,
  kind text not null,              -- 'syllabus', 'lift', 'costume', 'eligibility', 'conduct', 'other'
  note text,
  action text not null check (action in ('warning', 'dq')),   -- what the invigilator called
  status text not null default 'open' check (status in ('open', 'warning', 'dq', 'dismissed')),
  by_name text,
  told_pro text,                   -- the professional the decision was passed to
  told_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table reports enable row level security;
revoke all on reports from anon, authenticated;

alter table comp_data enable row level security;
alter table live      enable row level security;
alter table marks     enable row level security;
alter table pins      enable row level security;
alter table pin_fails enable row level security;

drop policy if exists "public read comp_data" on comp_data;
create policy "public read comp_data" on comp_data for select using (true);
drop policy if exists "public read live" on live;
create policy "public read live" on live for select using (true);
-- marks, pins and pin_fails have no policies: only the functions below can touch them.
grant select on comp_data, live to anon, authenticated;
revoke insert, update, delete on comp_data, live from anon, authenticated;
revoke all on marks, pins, pin_fails from anon, authenticated;

-- Live updates for the screens
do $$ begin
  begin alter publication supabase_realtime add table comp_data; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table live; exception when duplicate_object then null; end;
end $$;

-- ---------- PIN checks ----------
create or replace function check_pin(p_who text, p_pin text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare ok boolean; f pin_fails;
begin
  select * into f from pin_fails where who = p_who;
  if found and f.n >= 5 and f.last_at > now() - interval '10 minutes' then
    raise exception 'Too many wrong PINs for %. Try again in 10 minutes.', p_who;
  end if;
  select exists(select 1 from pins where who = p_who and pin = crypt(coalesce(p_pin, ''), pin)) into ok;
  if ok then
    delete from pin_fails where who = p_who;
  else
    insert into pin_fails(who, n, last_at) values (p_who, 1, now())
      on conflict (who) do update set
        n = case when pin_fails.last_at < now() - interval '10 minutes' then 1 else pin_fails.n + 1 end,
        last_at = now();
  end if;
  return ok;
end $$;

create or replace function judge_login(p_judge text, p_pin text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
begin
  if p_judge like '\_\_%' then return false; end if;  -- '__scrut', '__invig' are not judges
  return check_pin(p_judge, p_pin);
end $$;

create or replace function scrut_login(p_pin text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
begin return check_pin('__scrut', p_pin); end $$;

-- ---------- Judges ----------
-- Submit one judge's card for one heat. Returns 'ok', 'already' if this card was already
-- received (so a tablet re-sending after a dropout is harmless), or 'bad_pin'.
-- Wrong PINs return a value instead of raising, so the lockout counter is kept.
create or replace function submit_marks(p_judge text, p_pin text, p_heat text, p_payload jsonb) returns text
language plpgsql security definer set search_path = public, extensions as $$
begin
  if p_judge like '\_\_%' or not check_pin(p_judge, p_pin) then return 'bad_pin'; end if;
  if exists(select 1 from live where key = 'pub:' || p_heat) then
    raise exception 'Heat % has already been published. Ask the scrutineer to unlock your card.', p_heat;
  end if;
  insert into marks(heat_no, judge_id, payload) values (p_heat, p_judge, p_payload)
    on conflict (heat_no, judge_id) do nothing;
  if not found then return 'already'; end if;
  insert into live(key, value) values ('sub:' || p_heat || ':' || p_judge, to_jsonb(floor(extract(epoch from now()) * 1000)))
    on conflict (key) do update set value = excluded.value, updated_at = now();
  return 'ok';
end $$;

-- ---------- Scrutineer ----------
create or replace function scrut_put(p_pin text, p_key text, p_value jsonb) returns text
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not check_pin('__scrut', p_pin) then return 'bad_pin'; end if;
  if p_key like 'sub:%' then raise exception 'Use scrut_unlock or scrut_fill for judge cards.'; end if;
  if p_value is null or p_value = 'null'::jsonb then
    delete from live where key = p_key;
  else
    insert into live(key, value) values (p_key, p_value)
      on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;
  return 'ok';
end $$;

create or replace function scrut_data(p_pin text, p_key text, p_value jsonb) returns text
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not check_pin('__scrut', p_pin) then return 'bad_pin'; end if;
  if p_key not in ('comp', 'couples', 'heats', 'judges') then raise exception 'Unknown data key %', p_key; end if;
  insert into comp_data(key, value) values (p_key, p_value)
    on conflict (key) do update set value = excluded.value, updated_at = now();
  return 'ok';
end $$;

create or replace function scrut_marks(p_pin text) returns setof marks
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not check_pin('__scrut', p_pin) then raise exception 'Wrong scrutineer PIN.'; end if;  -- read-only, so no lockout count is lost
  return query select * from marks;
end $$;

-- Enter a card on a judge's behalf (paper fallback, or demo marks).
create or replace function scrut_fill(p_pin text, p_heat text, p_judge text, p_payload jsonb) returns text
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not check_pin('__scrut', p_pin) then return 'bad_pin'; end if;
  insert into marks(heat_no, judge_id, payload) values (p_heat, p_judge, p_payload)
    on conflict (heat_no, judge_id) do update set payload = excluded.payload, submitted_at = now();
  insert into live(key, value) values ('sub:' || p_heat || ':' || p_judge, to_jsonb(floor(extract(epoch from now()) * 1000)))
    on conflict (key) do update set value = excluded.value, updated_at = now();
  return 'ok';
end $$;

-- Give a judge their card back to correct it. Also withdraws the heat's published result.
create or replace function scrut_unlock(p_pin text, p_heat text, p_judge text) returns text
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not check_pin('__scrut', p_pin) then return 'bad_pin'; end if;
  delete from marks where heat_no = p_heat and judge_id = p_judge;
  delete from live where key in ('sub:' || p_heat || ':' || p_judge, 'pub:' || p_heat);
  return 'ok';
end $$;

create or replace function scrut_set_pin(p_pin text, p_who text, p_new text) returns text
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not check_pin('__scrut', p_pin) then return 'bad_pin'; end if;
  if length(coalesce(p_new, '')) < 4 then raise exception 'PINs need at least 4 digits.'; end if;
  insert into pins(who, pin) values (p_who, crypt(p_new, gen_salt('bf')))
    on conflict (who) do update set pin = excluded.pin;
  delete from pin_fails where who = p_who;
  return 'ok';
end $$;

-- Clear every mark and result (keeps couples, heats and judges).
create or replace function scrut_reset(p_pin text) returns text
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not check_pin('__scrut', p_pin) then return 'bad_pin'; end if;
  delete from marks where true;
  delete from live where true;
  delete from reports where true;
  return 'ok';
end $$;

revoke all on function check_pin(text, text) from public, anon, authenticated;
grant execute on function judge_login(text, text), scrut_login(text), submit_marks(text, text, text, jsonb),
  scrut_put(text, text, jsonb), scrut_data(text, text, jsonb), scrut_marks(text), scrut_fill(text, text, text, jsonb),
  scrut_unlock(text, text, text), scrut_set_pin(text, text, text), scrut_reset(text) to anon, authenticated;

-- ---------- First-time scrutineer PIN ----------
-- The first person to open Scrutineer in the app chooses the scrutineer PIN. This only works
-- while no scrutineer PIN exists; after that it is changed from Setup (which needs the old PIN).
create or replace function scrut_init(p_new text) returns text
language plpgsql security definer set search_path = public, extensions as $$
begin
  if length(coalesce(p_new, '')) < 6 then return 'too_short'; end if;
  insert into pins(who, pin) values ('__scrut', crypt(p_new, gen_salt('bf'))) on conflict (who) do nothing;
  if not found then return 'exists'; end if;
  return 'ok';
end $$;
grant execute on function scrut_init(text) to anon, authenticated;

create or replace function scrut_exists() returns boolean
language sql security definer set search_path = public as $$ select exists(select 1 from pins where who = '__scrut') $$;
grant execute on function scrut_exists() to anon, authenticated;

-- ---------- Invigilator ----------
-- The invigilator signs in with the '__invig' PIN (set by the scrutineer in Setup).
-- A warning counts straight away; a DQ call waits for the scrutineer / competition owner to confirm it.
create or replace function invig_login(p_pin text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
begin return check_pin('__invig', p_pin); end $$;

create or replace function invig_report(p_pin text, p_report jsonb) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare a text := p_report->>'action';
begin
  if not check_pin('__invig', p_pin) then return 'bad_pin'; end if;
  if a not in ('warning', 'dq') then raise exception 'Unknown outcome %', a; end if;
  insert into reports(id, heat_no, bib, dance, kind, note, action, status, by_name)
  values (p_report->>'id', p_report->>'heat', (p_report->>'bib')::int, p_report->>'dance', coalesce(p_report->>'kind', 'other'),
          left(p_report->>'note', 1000), a, case when a = 'warning' then 'warning' else 'open' end, left(p_report->>'by', 80))
  on conflict (id) do nothing;
  insert into live(key, value) values ('rv', to_jsonb(floor(extract(epoch from now()) * 1000)))
    on conflict (key) do update set value = excluded.value, updated_at = now();   -- tells open screens to re-read reports (says nothing about them)
  return 'ok';
end $$;

create or replace function invig_list(p_pin text) returns setof reports
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not check_pin('__invig', p_pin) then raise exception 'Wrong invigilator PIN.'; end if;
  return query select * from reports order by created_at;
end $$;

create or replace function scrut_reports(p_pin text) returns setof reports
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not check_pin('__scrut', p_pin) then raise exception 'Wrong scrutineer PIN.'; end if;
  return query select * from reports order by created_at;
end $$;

-- Decide a report: status 'warning', 'dq' or 'dismissed', and/or record which professional was told.
create or replace function scrut_report_set(p_pin text, p_id text, p_status text, p_told text) returns text
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not check_pin('__scrut', p_pin) then return 'bad_pin'; end if;
  if p_status is not null and p_status not in ('open', 'warning', 'dq', 'dismissed') then raise exception 'Unknown status %', p_status; end if;
  update reports set
    status = coalesce(p_status, status),
    told_pro = case when p_told is null then told_pro when p_told = '' then null else left(p_told, 120) end,
    told_at = case when p_told is null then told_at when p_told = '' then null else now() end,
    updated_at = now()
  where id = p_id;
  insert into live(key, value) values ('rv', to_jsonb(floor(extract(epoch from now()) * 1000)))
    on conflict (key) do update set value = excluded.value, updated_at = now();   -- tells open screens to re-read reports (says nothing about them)
  return 'ok';
end $$;

grant execute on function invig_login(text), invig_report(text, jsonb), invig_list(text),
  scrut_reports(text), scrut_report_set(text, text, text, text) to anon, authenticated;

-- The invigilator records that a notice was handed to the couple's professional.
create or replace function invig_told(p_pin text, p_id text, p_told text) returns text
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not check_pin('__invig', p_pin) then return 'bad_pin'; end if;
  update reports set told_pro = nullif(left(p_told, 120), ''), told_at = case when coalesce(p_told, '') = '' then null else now() end, updated_at = now()
  where id = p_id and status in ('warning', 'dq');
  insert into live(key, value) values ('rv', to_jsonb(floor(extract(epoch from now()) * 1000)))
    on conflict (key) do update set value = excluded.value, updated_at = now();
  return 'ok';
end $$;
grant execute on function invig_told(text, text, text) to anon, authenticated;
