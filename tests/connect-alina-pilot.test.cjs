const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const { PGlite } = require('@electric-sql/pglite');

const path = require('node:path');
const migration = path.resolve(__dirname, '../sql/connect_alina_pilot.sql');
const owner = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const id = n => '10000000-0000-4000-8000-' + String(n).padStart(12, '0');
const executeAs = async (db, role, uid, live = true) => {
  await db.exec(`reset role; set role ${role};`);
  await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('test.session_live',$2,false)",[uid || '',String(live)]);
};
const unary = async (db, sql, args = []) => (await db.query(sql,args)).rows[0].result;
const allowed = db => unary(db,'select public.connect_alina_pilot_allowed() as result');
const list = async db => (await db.query('select * from public.connect_alina_pilot_list()')).rows;
const send = (db, key, body) => unary(db,'select public.connect_alina_pilot_send($1,$2) as result',[key,body]);
const rejects = (fn, code) => assert.rejects(fn, e => e.code === code);
const prepare = async db => {
  await db.exec(`create role anon; create role authenticated;
    create schema auth; create table auth.users(id uuid primary key);
    create table public.profiles(id uuid primary key references auth.users(id),is_blocked boolean);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid
    $$;
    create function public.connect_has_live_session() returns boolean language sql stable as $$
      select coalesce(current_setting('test.session_live', true) = 'true', false)
    $$;`);
  await db.query('insert into auth.users values($1),($2)',[owner,other]);
  await db.query('insert into public.profiles values($1,false),($2,false)',[owner,other]);
  const sql = fs.readFileSync(migration, 'utf8');
  await db.exec(sql);
  await db.exec(sql); // Reapplying never auto-enables the pilot.
};
const bind = async db => {
  await db.exec('reset role');
  await db.query('insert into connect_alina_private.owner_binding(owner_id) values($1)',[owner]);
};
test('fail-closed owner allowlist, active session, revoked profiles, and no direct table grants', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await prepare(db);
  await executeAs(db,'authenticated',owner);
  assert.equal(await allowed(db),false);
  await rejects(() => list(db),'42501');
  await rejects(() => send(db,id(1),'hello'),'42501');
  await bind(db);
  await executeAs(db,'anon',owner);
  for(const query of [() => allowed(db),() => list(db),() => send(db,id(1),'hello')])await rejects(query,'42501');
  for(const [actor,live] of [[other,true],[null,true],[owner,false]]){
    await executeAs(db,'authenticated',actor,live);
    assert.equal(await allowed(db),false);
    await rejects(() => list(db),'42501');
    await rejects(() => send(db,id(1),'hello'),'42501');
  }
  await executeAs(db,'authenticated',owner);
  assert.equal(await allowed(db),true);
  assert.deepEqual(await list(db),[]);
  assert.equal(await send(db,id(1),'hello'),id(1));
  for (const sql of ['select * from connect_alina_private.owner_binding','select * from connect_alina_private.messages',"update connect_alina_private.messages set reply='fake',replied_at=now()","select public.connect_alina_pilot_send($1,$2,p_reply:=$3)"]){
    if(sql.includes('$1'))await rejects(()=>db.query(sql,[id(2),'hello','fake']),'42883');
    else await rejects(()=>db.query(sql),'42501');
  }
  await executeAs(db,'authenticated',other);
  await rejects(() => send(db,id(1),'hello'),'42501');
  await rejects(() => send(db,id(2),'hello'),'42501');
  await rejects(() => list(db),'42501');
  await db.exec('reset role');
  await db.query('update public.profiles set is_blocked=true where id=$1',[owner]);
  await executeAs(db,'authenticated',owner);
  assert.equal(await allowed(db),false);
  await rejects(() => list(db),'42501');
  await rejects(() => send(db,id(1),'hello'),'42501');
});
test('bounded text, UUID/body retries, queued capacity, chronological latest 30 and admin reply', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await prepare(db);
  await bind(db);
  await executeAs(db,'authenticated',owner);
  for(const body of [null,'',' \r\n\t','a'.repeat(2001)])await rejects(()=>send(db,id(1),body),'22023');
  await rejects(()=>send(db,null,'hello'),'22023');
  const body = '  Привет '.concat('🙂'.repeat(500),'  ');
  assert.equal(await send(db,id(1),body),id(1));
  assert.equal(await send(db,id(1),body),id(1));
  await rejects(()=>send(db,id(1),'different'),'23505');
  assert.equal((await list(db)).length,1);
  assert.equal((await list(db))[0].body,body);
  for(let n=2;n<=6;n++)assert.equal(await send(db,id(n),'hello'),id(n));
  await rejects(()=>send(db,id(7),'hello'),'P0001');
  assert.equal(await send(db,id(6),'hello'),id(6)); // A retry is not a new message.
  await db.exec('reset role');
  await db.query("update connect_alina_private.messages set created_at=now()-interval '2 minutes' where owner_id=$1",[owner]);
  for(let n=7;n<=30;n++)await db.query("insert into connect_alina_private.messages(owner_id,id,body,created_at) values($1,$2,'older',now()-interval '2 minutes')",[owner,id(n)]);
  await executeAs(db,'authenticated',owner);
  await rejects(()=>send(db,id(31),'hello'),'P0001');
  await db.exec('reset role');
  await db.query("update connect_alina_private.messages set reply='Ответ Алины',replied_at=now() where owner_id=$1 and id=$2 and reply is null",[owner,id(30)]);
  await executeAs(db,'authenticated',owner);
  assert.equal(await send(db,id(31),'newest'),id(31));
  const rows = await list(db);
  assert.equal(rows.length,30);
  assert.equal(rows[29].id,id(31));
  assert.equal(rows[29].reply,null);
  assert.equal(rows[28].id,id(30));
  assert.equal(rows[28].reply,'Ответ Алины');
  assert.ok(rows[28].replied_at);
  assert.deepEqual(Object.keys(rows[29]),['id','body','created_at','reply','replied_at']);
});
