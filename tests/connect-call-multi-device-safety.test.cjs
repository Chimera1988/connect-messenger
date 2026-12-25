const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { PGlite } = require('@electric-sql/pglite');

const caller='00000000-0000-4000-8000-000000000001';
const callee='00000000-0000-4000-8000-000000000002';
const stranger='00000000-0000-4000-8000-000000000003';
const id='10000000-0000-4000-8000-000000000001';
const first={type:'answer',sdp:'v=0 first answer - synthetic'};
const second={type:'answer',sdp:'v=0 second answer - synthetic'};

test('local callee failures never overwrite ringing or another answer; explicit decline and caller failure still work',async t=>{
  const db=new PGlite(); t.after(()=>db.close());
  await db.exec(`create role authenticated; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create table public.connect_calls(id uuid primary key,caller_id uuid not null,callee_id uuid not null,
      status text not null,answer jsonb,created_at timestamptz not null default now(),answered_at timestamptz,ended_at timestamptz);
  `);
  const baseline=fs.readFileSync(path.join(__dirname,'fixtures/connect-call-rpcs-baseline.sql'),'utf8');
  await db.exec(baseline);
  const functions=['connect_finish_audio_call(uuid,text)','connect_finish_owned_audio_call(uuid,text,text)'];
  for(const name of functions)await db.exec('revoke all on function public.'+name+' from public; grant execute on function public.'+name+' to authenticated;');
  const acl=async()=> (await db.query('select oid::regprocedure::text as name,proacl::text acl from pg_proc where oid = any($1::regprocedure[]) order by name',[functions])).rows;
  const before=await acl();
  if(!process.env.CONNECT_TEST_UNPATCHED)await db.exec(fs.readFileSync(path.join(__dirname,'../sql/connect_call_multi_device_safety.sql'),'utf8'));
  assert.deepEqual(await acl(),before);
  async function reset(){await db.exec('reset role');await db.query("delete from public.connect_calls where id = $1",[id]);await db.query("insert into public.connect_calls(id,caller_id,callee_id,status) values($1,$2,$3,'ringing')",[id,caller,callee]);}
  async function as(id){await db.exec('reset role; set role authenticated;'); await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);}
  const guard=async(reason,witness=null)=>(await db.query('select * from public.connect_finish_owned_audio_call($1,$2,$3)',[id,reason,witness])).rows[0];
  const finish=async(reason)=>(await db.query('select * from public.connect_finish_audio_call($1,$2)',[id,reason])).rows[0];
  const answer=async(payload)=>(await db.query('select * from public.connect_answer_audio_call($1,$2::jsonb)',[id,JSON.stringify(payload)])).rows[0];
  const sha=async(sdp)=>(await db.query("select encode(sha256(convert_to($1,'UTF8')),'hex') as h",[sdp])).rows[0].h;
  const firstSha=await sha(first.sdp),secondSha=await sha(second.sdp);
  await reset(); await as(callee);
  for(const [reason,witness] of [['failed',null],['failed',firstSha],['hangup',null]])
    assert.equal((await guard(reason,witness)).status,'ringing');
  for(const reason of ['failed','hangup','missed'])
    assert.equal((await finish(reason)).status,'ringing');
  assert.equal((await answer(first)).status,'active');
  await assert.rejects(()=>answer(second),/already answered/);
  for(const [reason,witness] of [['failed',null],['failed',secondSha],['hangup',secondSha]])
    assert.equal((await guard(reason,witness)).status,'active');
  for(const reason of ['failed','decline','busy'])
    assert.equal((await finish(reason)).status,'active');
  assert.equal((await guard('failed',firstSha)).status,'failed');
  assert.equal((await guard('hangup',null)).status,'failed');
  await reset();await as(callee);
  assert.equal((await finish('decline')).status,'declined');
  await reset();await as(callee);await answer(first);
  assert.equal((await finish('hangup')).status,'ended'); // compatibility with installed APK
  await reset();await as(caller);
  assert.equal((await finish('failed')).status,'failed');
  await reset();await as(callee);await answer(first);await as(caller);
  assert.equal((await guard('failed',null)).status,'failed');
  await reset();await as(stranger);
  await assert.rejects(()=>finish('failed'),/Call unavailable/);
  await assert.rejects(()=>guard('failed'),/Call unavailable/);
});
