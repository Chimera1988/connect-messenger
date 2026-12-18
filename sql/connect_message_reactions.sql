begin;
-- Only the opaque row id is exposed in a Realtime DELETE record. For normal
-- removal we keep the row with emoji=NULL so the change is a filtered UPDATE.
create table if not exists public.connect_message_reactions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages(id) on delete cascade,
  conversation_id uuid not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text check (emoji in ('👍','❤️','😂','🔥','😮','😢')),
  unique (message_id, user_id)
);
create index if not exists connect_reaction_user_idx on public.connect_message_reactions(user_id);
alter table public.connect_message_reactions enable row level security;
revoke all on public.connect_message_reactions from public, anon, authenticated;
grant select on public.connect_message_reactions to authenticated;
grant insert (message_id, conversation_id, user_id, emoji), update (message_id, conversation_id, user_id, emoji)
  on public.connect_message_reactions to authenticated;

drop policy if exists connect_reaction_visible on public.connect_message_reactions;
create policy connect_reaction_visible on public.connect_message_reactions
  as restrictive for all to authenticated
  using ((select public.connect_has_live_session()) and exists (
    select 1 from public.messages m where m.id = message_id
      and m.conversation_id = connect_message_reactions.conversation_id and m.deleted_at is null
  ))
  with check ((select public.connect_has_live_session()) and exists (
    select 1 from public.messages m where m.id = message_id
      and m.conversation_id = connect_message_reactions.conversation_id and m.deleted_at is null
  ));

drop policy if exists connect_reaction_read on public.connect_message_reactions;
create policy connect_reaction_read on public.connect_message_reactions for select to authenticated using (true);
drop policy if exists connect_reaction_add on public.connect_message_reactions;
create policy connect_reaction_add on public.connect_message_reactions for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (
    select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_blocked = false
  ));
drop policy if exists connect_reaction_edit on public.connect_message_reactions;
create policy connect_reaction_edit on public.connect_message_reactions for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (
    select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_blocked = false
  ));

do $$ begin
  if exists (select 1 from pg_publication where pubname='supabase_realtime')
    and not exists (select 1 from pg_publication_tables where pubname='supabase_realtime'
      and schemaname='public' and tablename='connect_message_reactions') then
    alter publication supabase_realtime add table public.connect_message_reactions;
  end if;
end $$;
notify pgrst, 'reload schema';
commit;
