const assert=require('node:assert/strict');
const fs=require('node:fs');
const test=require('node:test');
const {PGlite}=require('@electric-sql/pglite');
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');

test('PWA pages of 30 retain the unread anchor and native keeps its current limits',()=>{
  const s=fs.readFileSync('app/page.tsx','utf8');
  assert.match(s,/const historyPageSize=isNativeMediaRuntime\(\)\?200:30/);
  assert.match(s,/const scrollPageSize=isNativeMediaRuntime\(\)\?120:30/);
  assert.match(s,/limit\(historyPageSize-unreadBeforeSize\)/);
  assert.match(s,/incoming\.length===historyPageSize/);
  assert.match(s,/limit\(scrollPageSize\)/);
  assert.match(s,/client\.rpc\('connect_pwa_inbox_summary'/);
});

test('one preview and an exact unread count per member chat, including quiet chats; excludes hidden/deleted and other users',async()=>{
  const db=new PGlite();
  const [me,peer,other,busy,quiet,forbidden]=[1,2,3,11,12,13].map(uuid);
  try{
    await db.exec(`create role anon; create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $q$
        select nullif(current_setting('app.actor',true),'')::uuid $q$;
      grant usage on schema auth to authenticated;
      create table public.conversations (id uuid primary key,user_a uuid,user_b uuid);
      create table public.messages (id uuid primary key,conversation_id uuid,sender_id uuid,body text,created_at timestamptz,edited_at timestamptz,deleted_at timestamptz,reply_to uuid,attachment_path text,attachment_name text,attachment_type text,attachment_size bigint,attachment_kind text,deleted_for_sender boolean);
      create table public.conversation_user_state (conversation_id uuid,user_id uuid,last_read_at timestamptz);
      grant select on public.messages,public.conversations,public.conversation_user_state to authenticated;
      alter table public.messages enable row level security;
      create policy fixture_select on public.messages for select to authenticated using (body <> 'blocked by rls');
      insert into public.conversations values ('${busy}','${me}','${peer}'),('${quiet}','${me}','${peer}'),('${forbidden}','${peer}','${other}');
      insert into public.messages(id,conversation_id,sender_id,body,created_at)
        select ('00000000-0000-4000-8000-'||lpad((1000+i)::text,12,'0'))::uuid,'${busy}','${peer}','busy',timestamptz '2026-01-02' + i * interval '1 minute' from generate_series(1,1050) i;
      insert into public.messages(id,conversation_id,sender_id,body,created_at,deleted_at) values
        ('${uuid(31)}','${quiet}','${peer}','quiet','2026-01-01',null),
        ('${uuid(32)}','${quiet}','${peer}','deleted','2026-01-04','2026-01-05'),
        ('${uuid(33)}','${busy}','${me}','my message','2026-01-04',null),
        ('${uuid(34)}','${busy}','${peer}','blocked by rls','2026-01-05',null),
        ('${uuid(35)}','${forbidden}','${peer}','private','2026-01-01',null);
      insert into public.conversation_user_state values ('${busy}','${me}','2026-01-02');`);
    await db.exec(fs.readFileSync('sql/connect_pwa_inbox_summary.sql','utf8'));
    await db.exec(`set role authenticated; set app.actor='${me}'`);
    const args=[JSON.stringify({}),JSON.stringify({}),[uuid(1001)]];
    let {rows}=await db.query('select * from public.connect_pwa_inbox_summary($1,$2,$3)',args);
    assert.equal(rows.length,2);
    const busyRow=rows.find(x=>x.chat_id===busy),quietRow=rows.find(x=>x.chat_id===quiet);
    assert.equal(busyRow.preview.body,'my message');
    assert.equal(busyRow.unread_count,1049);
    assert.equal(quietRow.preview.body,'quiet');
    assert.equal(quietRow.unread_count,1);
    assert.equal(new Date(busyRow.last_incoming_at).toISOString(),'2026-01-02T17:30:00.000Z');
    ({rows}=await db.query('select * from public.connect_pwa_inbox_summary($1,$2,$3)',[JSON.stringify({[quiet]:'2026-01-03T00:00:00Z'}),JSON.stringify({[busy]:'2026-01-02T17:30:00Z'}),[]]));
    assert.equal(rows.find(x=>x.chat_id===quiet).preview,null);
    assert.equal(rows.find(x=>x.chat_id===busy).unread_count,0);
    await db.exec('reset role; set role anon');
    await assert.rejects(db.query('select * from public.connect_pwa_inbox_summary()'),/permission denied/);
  }finally{await db.close();}
});
