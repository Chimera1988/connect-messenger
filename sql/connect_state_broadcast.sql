create policy connect_state_receive on realtime.messages for select to authenticated using (extension='broadcast' and topic=(select realtime.topic()) and topic='connect-state:'||(select auth.uid())::text);
create policy connect_state_topic_read_guard on realtime.messages as restrictive for select to anon,authenticated using ((topic not like 'connect-state:%' and coalesce((select realtime.topic()),'') not like 'connect-state:%') or (extension='broadcast' and topic=(select realtime.topic()) and topic='connect-state:'||(select auth.uid())::text));
create policy connect_state_topic_send_guard on realtime.messages as restrictive for insert to anon,authenticated with check (topic not like 'connect-state:%' and coalesce((select realtime.topic()),'') not like 'connect-state:%');
create function private.connect_emit_conversation_state() returns trigger language plpgsql security definer set search_path='' as $$
declare a uuid; b uuid; recipient uuid; payload jsonb; own_receipt_changed boolean := true;
begin
  if tg_op='INSERT' then
    own_receipt_changed := new.last_read_at is distinct from timestamptz '1970-01-01 00:00:00+00' or new.last_delivered_at is not null;
    if not own_receipt_changed and new.typing_until is null and new.recording_until is null and new.activity_kind is null and new.activity_until is null then return new; end if;
  end if;
  if tg_op='UPDATE' then
    if new is not distinct from old then return new; end if;
    own_receipt_changed := new.last_read_at is distinct from old.last_read_at or new.last_delivered_at is distinct from old.last_delivered_at;
  end if;
  select c.user_a,c.user_b into a,b from public.conversations c
  where c.id=new.conversation_id and new.user_id in (c.user_a,c.user_b) and private.connect_can_reach(c.user_a,c.user_b);
  if not found then return new; end if;
  if exists(select 1 from public.profiles p where p.id in(a,b) and p.is_blocked) then return new; end if;
  payload:=jsonb_build_object('conversation_id',new.conversation_id,'user_id',new.user_id,'last_read_at',new.last_read_at,'last_delivered_at',new.last_delivered_at,'typing_until',new.typing_until,'recording_until',new.recording_until,'activity_kind',new.activity_kind,'activity_until',new.activity_until);
  foreach recipient in array array[a,b] loop
    if recipient<>new.user_id or own_receipt_changed then
      perform realtime.send(payload,'state','connect-state:'||recipient::text,true);
    end if;
  end loop;
  return new;
exception when others then raise warning 'connect state broadcast failed [%]',sqlstate; return new;
end $$;
revoke all on function private.connect_emit_conversation_state() from public,anon,authenticated;
create trigger connect_emit_conversation_state after insert or update on public.conversation_user_state for each row execute function private.connect_emit_conversation_state();
