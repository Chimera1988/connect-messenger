-- Owner-only, text-only pilot. The binding is intentionally EMPTY on deployment.
-- Never use a client-supplied user id or email as an authorization decision.
create schema if not exists connect_alina_private;
revoke all on schema connect_alina_private from public, anon, authenticated;

create table if not exists connect_alina_private.owner_binding (
  singleton boolean primary key default true check (singleton),
  owner_id uuid not null unique references auth.users(id) on delete cascade
);

create table if not exists connect_alina_private.messages (
  owner_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  body text not null check (char_length(body) between 1 and 2000 and octet_length(body) <= 8000 and body ~ '[^[:space:]]'),
  created_at timestamptz not null default clock_timestamp(),
  reply text check (char_length(reply) between 1 and 2000 and octet_length(reply) <= 8000 and reply ~ '[^[:space:]]'),
  replied_at timestamptz,
  primary key (owner_id, id),
  constraint connect_alina_reply_pair check ((reply is null) = (replied_at is null) and (replied_at is null or replied_at >= created_at))
);
alter table connect_alina_private.owner_binding enable row level security;
alter table connect_alina_private.messages enable row level security;
revoke all on all tables in schema connect_alina_private from public, anon, authenticated;

create index if not exists connect_alina_messages_recent
  on connect_alina_private.messages(owner_id, created_at desc, id desc);
create index if not exists connect_alina_messages_pending
  on connect_alina_private.messages(owner_id, created_at, id) where reply is null;

-- Definer wrappers are required to keep all direct table access private. They
-- use a fixed path and gate every read/write on BOTH ownership and live session.
create or replace function public.connect_alina_pilot_allowed()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from connect_alina_private.owner_binding b
    join public.profiles p on p.id=b.owner_id and p.is_blocked is false
    where b.singleton and b.owner_id=(select auth.uid())
      and (select public.connect_has_live_session()) is true
  );
$$;

-- Latest 30, sorted oldest to newest; stable UUID tiebreaker.
create or replace function public.connect_alina_pilot_list()
returns table(id uuid, body text, created_at timestamptz, reply text, replied_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
declare
  viewer uuid := auth.uid();
begin
  if viewer is null or public.connect_alina_pilot_allowed() is not true then
    raise exception 'Pilot unavailable' using errcode='42501';
  end if;
  return query
    select recent.id, recent.body, recent.created_at, recent.reply, recent.replied_at
    from (
      select m.id, m.body, m.created_at, m.reply, m.replied_at
      from connect_alina_private.messages m
      where m.owner_id=viewer
      order by m.created_at desc, m.id desc
      limit 30
    ) recent
    order by recent.created_at, recent.id;
end;
$$;

create or replace function public.connect_alina_pilot_send(p_id uuid, p_body text)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  viewer uuid := auth.uid();
  bound_viewer uuid;
  existing_body text;
  ts timestamptz;
begin
  if viewer is null or public.connect_alina_pilot_allowed() is not true then
    raise exception 'Pilot unavailable' using errcode='42501';
  end if;
  if p_id is null or p_body is null or char_length(p_body) not between 1 and 2000
    or octet_length(p_body)>8000 or p_body !~ '[^[:space:]]' then
    raise exception 'Invalid pilot message' using errcode='22023';
  end if;

  -- Lock only after authorization; serialize retries and new sends for this
  -- owner so simultaneous requests cannot get past the rate/pending bounds.
  select b.owner_id into bound_viewer
  from connect_alina_private.owner_binding b
  where b.singleton and b.owner_id=viewer
  for update;
  if bound_viewer is null or public.connect_alina_pilot_allowed() is not true then
    raise exception 'Pilot unavailable' using errcode='42501';
  end if;

  select m.body into existing_body
  from connect_alina_private.messages m
  where m.owner_id=viewer and m.id=p_id;
  if found then
    if existing_body is distinct from p_body then
      raise exception 'Pilot message id conflict' using errcode='23505';
    end if;
    return p_id;
  end if;

  ts := clock_timestamp();
  if (select count(*) from (
    select 1 from connect_alina_private.messages m
    where m.owner_id=viewer and m.created_at>ts-interval '1 minute'
    limit 6
  ) recent) >= 6 then
    raise exception 'Pilot message limit reached; try again in a minute' using errcode='P0001';
  end if;
  if (select count(*) from (
    select 1 from connect_alina_private.messages m
    where m.owner_id=viewer and m.reply is null
    limit 30
  ) pending) >= 30 then
    raise exception 'Pilot queue is full; wait for replies' using errcode='P0001';
  end if;

  insert into connect_alina_private.messages(owner_id,id,body,created_at)
  values(viewer,p_id,p_body,ts);
  return p_id;
end;
$$;

revoke all on function public.connect_alina_pilot_allowed() from public, anon, authenticated;
revoke all on function public.connect_alina_pilot_list() from public, anon, authenticated;
revoke all on function public.connect_alina_pilot_send(uuid,text) from public, anon, authenticated;
grant execute on function public.connect_alina_pilot_allowed() to authenticated;
grant execute on function public.connect_alina_pilot_list() to authenticated;
grant execute on function public.connect_alina_pilot_send(uuid,text) to authenticated;

notify pgrst, 'reload schema';
