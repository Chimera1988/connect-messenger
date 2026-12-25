-- Users retain independent Auth sessions. Metadata is keyed to a signed-in session,
-- never a hardware fingerprint or a push token. Only the server can call these RPCs.
BEGIN;
CREATE SCHEMA IF NOT EXISTS connect_device_private;
REVOKE ALL ON SCHEMA connect_device_private FROM PUBLIC, anon, authenticated;
CREATE TABLE IF NOT EXISTS connect_device_private.sessions (
 session_id uuid PRIMARY KEY REFERENCES auth.sessions(id) ON DELETE CASCADE,
 platform text NOT NULL CHECK (platform IN ('android','pwa')),
 model text CHECK (model IS NULL OR (length(model)<=64 AND model ~ '^[A-Za-z0-9 ._+()-]+$')),
 app_version text CHECK (app_version IS NULL OR app_version ~ '^[0-9]{1,6}(\.[0-9]{1,6}){2}([-+][0-9A-Za-z.-]{1,24})?$'),
 build text CHECK (build IS NULL OR build ~ '^[a-f0-9]{7,40}$'),
 ota text CHECK (ota IS NULL OR ota ~ '^([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}|embedded|dev)$'),
 seen_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE connect_device_private.sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON connect_device_private.sessions FROM PUBLIC, anon, authenticated;
ALTER TABLE public.push_devices ADD COLUMN IF NOT EXISTS session_id uuid REFERENCES auth.sessions(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS connect_push_devices_session_idx ON public.push_devices(session_id) WHERE session_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.connect_account_session_report(p_user_id uuid,p_session_id uuid,p_platform text,p_model text,p_app_version text,p_build text,p_ota text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM auth.sessions s WHERE s.user_id=p_user_id AND s.id=p_session_id AND (s.not_after IS NULL OR s.not_after>now()) FOR KEY SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO connect_device_private.sessions AS existing(session_id,platform,model,app_version,build,ota,seen_at)
 VALUES(p_session_id,p_platform,p_model,p_app_version,p_build,p_ota,now())
 ON CONFLICT(session_id) DO UPDATE SET platform=excluded.platform,model=coalesce(excluded.model,existing.model),
 app_version=excluded.app_version,build=excluded.build,ota=excluded.ota,seen_at=excluded.seen_at
 WHERE existing.platform IS DISTINCT FROM excluded.platform OR existing.model IS DISTINCT FROM coalesce(excluded.model,existing.model)
 OR existing.app_version IS DISTINCT FROM excluded.app_version OR existing.build IS DISTINCT FROM excluded.build
 OR existing.ota IS DISTINCT FROM excluded.ota OR existing.seen_at < now()-interval '10 minutes';
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.connect_account_sessions(p_user_id uuid,p_session_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id=p_user_id AND s.id=p_session_id AND (s.not_after IS NULL OR s.not_after>now())) THEN RETURN NULL; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',s.id,'platform',m.platform,'model',m.model,'appVersion',m.app_version,
 'build',m.build,'ota',m.ota,'createdAt',s.created_at,'lastSeen',greatest(s.created_at,s.updated_at,s.refreshed_at AT TIME ZONE 'UTC',m.seen_at),
 'current',s.id=p_session_id,'agent',left(s.user_agent,512)) ORDER BY (s.id=p_session_id) DESC,greatest(s.created_at,s.updated_at,s.refreshed_at AT TIME ZONE 'UTC',m.seen_at) DESC),'[]'::jsonb)
 INTO result FROM auth.sessions s LEFT JOIN connect_device_private.sessions m ON m.session_id=s.id
 WHERE s.user_id=p_user_id AND (s.not_after IS NULL OR s.not_after>now());
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.connect_account_revoke_session(p_user_id uuid,p_session_id uuid,p_target_session_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_target_session_id IS NULL OR p_target_session_id=p_session_id THEN RETURN false; END IF;
 PERFORM 1 FROM auth.sessions s WHERE s.user_id=p_user_id AND s.id=p_session_id AND (s.not_after IS NULL OR s.not_after>now()) FOR KEY SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 DELETE FROM auth.sessions s WHERE s.user_id=p_user_id AND s.id=p_target_session_id;
 IF NOT FOUND THEN RETURN false; END IF;
 -- Cascade removes bound push subscriptions and refresh tokens. Legacy subscriptions
 -- cannot safely be attributed to an individual session: retire only unbound ones
 -- on this same account after explicit remote logout; other sessions remain intact.
 DELETE FROM public.push_devices p WHERE p.user_id=p_user_id AND p.session_id IS NULL;
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.connect_account_register_push(p_user_id uuid,p_session_id uuid,p_platform text,p_endpoint text,p_subscription jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM auth.sessions s WHERE s.user_id=p_user_id AND s.id=p_session_id AND (s.not_after IS NULL OR s.not_after>now()) FOR KEY SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO public.push_devices(user_id,platform,endpoint,subscription,updated_at,session_id)
 VALUES(p_user_id,p_platform,p_endpoint,p_subscription,now(),p_session_id)
 ON CONFLICT(user_id,endpoint) DO UPDATE SET platform=excluded.platform,subscription=excluded.subscription,updated_at=excluded.updated_at,session_id=excluded.session_id;
 RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.connect_account_session_report(uuid,uuid,text,text,text,text,text),public.connect_account_sessions(uuid,uuid),public.connect_account_revoke_session(uuid,uuid,uuid),public.connect_account_register_push(uuid,uuid,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.connect_account_session_report(uuid,uuid,text,text,text,text,text),public.connect_account_sessions(uuid,uuid),public.connect_account_revoke_session(uuid,uuid,uuid),public.connect_account_register_push(uuid,uuid,text,text,jsonb) TO service_role;

-- Tests run with only temporary fixtures, never real users, sessions or endpoints.
DO $test$
DECLARE ua uuid:=gen_random_uuid(); ub uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); x uuid:=gen_random_uuid(); old_at timestamptz; result jsonb; definition text; sig text; fn text;
BEGIN
 CREATE TEMP TABLE test_device_auth (id uuid PRIMARY KEY,user_id uuid NOT NULL,not_after timestamptz,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),refreshed_at timestamp,user_agent text) ON COMMIT DROP;
 CREATE TEMP TABLE test_device_metadata (session_id uuid PRIMARY KEY REFERENCES test_device_auth(id) ON DELETE CASCADE,platform text,model text,app_version text,build text,ota text,seen_at timestamptz) ON COMMIT DROP;
 CREATE TEMP TABLE test_device_push (user_id uuid,platform text,endpoint text,subscription jsonb,updated_at timestamptz,session_id uuid REFERENCES test_device_auth(id) ON DELETE CASCADE,UNIQUE(user_id,endpoint)) ON COMMIT DROP;
 FOREACH sig IN ARRAY ARRAY['connect_account_session_report(uuid,uuid,text,text,text,text,text)','connect_account_sessions(uuid,uuid)','connect_account_revoke_session(uuid,uuid,uuid)','connect_account_register_push(uuid,uuid,text,text,jsonb)'] LOOP
  fn:=split_part(sig,'(',1); definition:=pg_get_functiondef(('public.'||sig)::regprocedure);
  definition:=replace(definition,'public.'||fn||'(', 'pg_temp.'||fn||'(');
  definition:=replace(definition,'auth.sessions','pg_temp.test_device_auth');
  definition:=replace(definition,'connect_device_private.sessions','pg_temp.test_device_metadata');
  definition:=replace(definition,'public.push_devices','pg_temp.test_device_push');
  EXECUTE definition;
  ASSERT NOT has_function_privilege('authenticated',('public.'||sig)::regprocedure,'EXECUTE');
  ASSERT NOT has_function_privilege('anon',('public.'||sig)::regprocedure,'EXECUTE');
  ASSERT has_function_privilege('service_role',('public.'||sig)::regprocedure,'EXECUTE');
 END LOOP;
 INSERT INTO pg_temp.test_device_auth(id,user_id) VALUES(a,ua),(b,ua),(x,ub);
 ASSERT NOT pg_temp.connect_account_session_report(ub,b,'android','test','3.0.10',NULL,'embedded');
 ASSERT pg_temp.connect_account_session_report(ua,b,'android','RMP2106','3.0.10',NULL,'embedded');
 UPDATE pg_temp.test_device_metadata SET seen_at=now()-interval '2 minutes' WHERE session_id=b RETURNING seen_at INTO old_at;
 ASSERT pg_temp.connect_account_session_report(ua,b,'android','RMP2106','3.0.10',NULL,'embedded');
 ASSERT (SELECT seen_at=old_at FROM pg_temp.test_device_metadata WHERE session_id=b),'unchanged verification wrote metadata';
 ASSERT pg_temp.connect_account_session_report(ua,b,'android','RMP2106','3.0.11',NULL,'embedded');
 ASSERT (SELECT app_version='3.0.11' FROM pg_temp.test_device_metadata WHERE session_id=b);
 result:=pg_temp.connect_account_sessions(ua,a);
 ASSERT jsonb_array_length(result)=2 AND (result->0->>'id')::uuid=a AND (result->0->>'current')::boolean;
 ASSERT pg_temp.connect_account_sessions(ub,a) IS NULL;
 ASSERT pg_temp.connect_account_register_push(ua,a,'android','a',NULL);
 ASSERT pg_temp.connect_account_register_push(ua,b,'android','b',NULL);
 ASSERT NOT pg_temp.connect_account_register_push(ub,b,'android','wrong',NULL);
 INSERT INTO pg_temp.test_device_push(user_id,endpoint) VALUES(ua,'legacy'),(ub,'other');
 ASSERT NOT pg_temp.connect_account_revoke_session(ua,a,a);
 ASSERT NOT pg_temp.connect_account_revoke_session(ua,a,x);
 ASSERT pg_temp.connect_account_revoke_session(ua,a,b);
 ASSERT EXISTS(SELECT 1 FROM pg_temp.test_device_auth WHERE id=a);
 ASSERT EXISTS(SELECT 1 FROM pg_temp.test_device_auth WHERE id=x);
 ASSERT NOT EXISTS(SELECT 1 FROM pg_temp.test_device_auth WHERE id=b);
 ASSERT NOT EXISTS(SELECT 1 FROM pg_temp.test_device_metadata WHERE session_id=b);
 ASSERT (SELECT count(*) FROM pg_temp.test_device_push)=2 AND EXISTS(SELECT 1 FROM pg_temp.test_device_push WHERE endpoint='a');
 ASSERT NOT pg_temp.connect_account_register_push(ua,b,'android','b',NULL);
 ASSERT pg_temp.connect_account_sessions(ua,b) IS NULL;
END $test$;
NOTIFY pgrst,'reload schema';
COMMIT;
