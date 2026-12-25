-- Connect: device-local failures must not finish account-wide ringing.
-- Preserve both existing RPC signatures, ownership and ACLs. No table changes.

CREATE OR REPLACE FUNCTION public.connect_finish_audio_call(p_call_id uuid, p_reason text DEFAULT 'hangup'::text)
 RETURNS public.connect_calls
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_call public.connect_calls; v_state text;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  select * into v_call from public.connect_calls where id=p_call_id for update;
  if not found or auth.uid() not in(v_call.caller_id,v_call.callee_id) then
    raise exception 'Call unavailable';
  end if;
  if v_call.status not in('ringing','active') then return v_call; end if;
  -- A local callee failure is never an account-wide rejection. Older callers
  -- keep their existing failure behavior; installed clients may still use
  -- legacy active hangup after verifying their own accepted answer locally.
  if auth.uid()=v_call.callee_id and (p_reason='failed' or
    (v_call.status='ringing' and coalesce(p_reason,'') not in ('decline','busy'))) then
    return v_call;
  end if;
  -- connect-call-response-owner-v1
  if p_reason in ('decline', 'busy') and v_call.status <> 'ringing' then return v_call; end if;
  v_state := case
    when v_call.status='ringing' and v_call.callee_id=auth.uid() and p_reason='decline' then 'declined'
    when v_call.status='ringing' and v_call.callee_id=auth.uid() and p_reason='busy' then 'busy'
    when v_call.status='ringing' and v_call.caller_id=auth.uid() and p_reason='missed'
      and v_call.created_at<now()-interval '40 seconds' then 'missed'
    when p_reason='failed' then 'failed'
    else 'ended' end;
  update public.connect_calls set status=v_state,ended_at=now() where id=p_call_id returning * into v_call;
  return v_call;
end;$function$;

CREATE OR REPLACE FUNCTION public.connect_finish_owned_audio_call(p_call_id uuid, p_reason text, p_answer_sha256 text DEFAULT NULL::text)
 RETURNS public.connect_calls
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_call public.connect_calls;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if p_reason not in ('failed','hangup') or p_reason is null then raise exception 'Invalid finish reason'; end if;
  select * into v_call from public.connect_calls where id=p_call_id for update;
  if not found or auth.uid() not in (v_call.caller_id,v_call.callee_id) then
    raise exception 'Call unavailable';
  end if;
  if v_call.status not in ('ringing','active') then return v_call; end if;
  if auth.uid()=v_call.callee_id then
    -- Ringing is account-wide. Only an explicit decline/busy uses the legacy
    -- RPC; failure/cancel on this device must not interfere with other devices.
    if v_call.status='ringing' then return v_call; end if;
    if p_answer_sha256 is null or v_call.answer->>'sdp' is null or
       p_answer_sha256 <> pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_call.answer->>'sdp','UTF8')),'hex') then
      return v_call;
    end if;
  end if;
  update public.connect_calls set status=case when p_reason='failed' then 'failed' else 'ended' end,ended_at=now() where id=p_call_id returning * into v_call;
  return v_call;
end $function$;
