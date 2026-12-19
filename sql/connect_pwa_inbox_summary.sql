-- Optional PWA inbox endpoint. Existing clients retain their current API.
create or replace function public.connect_pwa_inbox_summary(
  p_cleared jsonb default '{}'::jsonb,
  p_read jsonb default '{}'::jsonb,
  p_hidden uuid[] default '{}'::uuid[]
)
returns table(chat_id uuid, preview jsonb, unread_count integer, last_incoming_at timestamptz, read_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  with mine as materialized (
    select c.id, (select auth.uid()) as viewer,
           coalesce((p_cleared ->> c.id::text)::timestamptz, '-infinity'::timestamptz) as cleared_at,
           greatest(st.last_read_at, (p_read ->> c.id::text)::timestamptz) as read_at
    from public.conversations c
    left join public.conversation_user_state st on st.conversation_id=c.id and st.user_id=(select auth.uid())
    where c.user_a=(select auth.uid()) or c.user_b=(select auth.uid())
  )
  select c.id, to_jsonb(p), n.unread_count, last_incoming.created_at, c.read_at
  from mine c
  left join lateral (
    select m.id,m.conversation_id,m.sender_id,m.body,m.created_at,m.edited_at,m.deleted_at,m.reply_to,
           m.attachment_path,m.attachment_name,m.attachment_type,m.attachment_size,m.attachment_kind
    from public.messages m where m.conversation_id=c.id and m.deleted_at is null
      and m.created_at>c.cleared_at and m.id<>all(coalesce(p_hidden,'{}'::uuid[]))
    order by m.created_at desc,m.id desc limit 1
  ) p on true
  left join lateral (
    select m.created_at from public.messages m
    where m.conversation_id=c.id and m.sender_id<>c.viewer and m.deleted_at is null
      and m.created_at>c.cleared_at and m.id<>all(coalesce(p_hidden,'{}'::uuid[]))
    order by m.created_at desc,m.id desc limit 1
  ) last_incoming on true
  cross join lateral (
    select count(*)::integer as unread_count from public.messages m
    where m.conversation_id=c.id and m.sender_id<>c.viewer and m.deleted_at is null
      and m.created_at>greatest(c.cleared_at, c.read_at)
      and m.id<>all(coalesce(p_hidden,'{}'::uuid[]))
  ) n;
$$;
revoke all on function public.connect_pwa_inbox_summary(jsonb,jsonb,uuid[]) from public, anon;
grant execute on function public.connect_pwa_inbox_summary(jsonb,jsonb,uuid[]) to authenticated;
notify pgrst, 'reload schema';
