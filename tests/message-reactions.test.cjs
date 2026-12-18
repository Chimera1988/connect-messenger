const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const {PGlite}=require('@electric-sql/pglite');
const root=path.join(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');

test('reaction pills count each person and highlight only my selection',()=>{
 const source=read('lib/message-reactions.ts');
 const mod={exports:{}};
 new Function('exports',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(mod.exports);
 const {reactionGroups,nextReaction}=mod.exports;
 const rows=[{message_id:'m',user_id:'b',emoji:'👍'},{message_id:'m',user_id:'a',emoji:'👍'},{message_id:'other',user_id:'a',emoji:'🔥'},{message_id:'m',user_id:'c',emoji:null}];
 assert.deepEqual(reactionGroups(rows,'a').get('m'),[{emoji:'👍',count:2,mine:true}]);
 assert.equal(nextReaction(reactionGroups(rows,'a').get('m'),'👍'),null);
 assert.equal(nextReaction(reactionGroups(rows,'a').get('m'),'🔥'),'🔥');
 assert.equal(nextReaction(reactionGroups(rows,'b').get('other'),'🔥'),'🔥');
});

test('Postgres permits one reaction per person, including replacement and removal, only in accessible chats',async()=>{
 const db=new PGlite();
 const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222',c='33333333-3333-4333-8333-333333333333';
 const chat='44444444-4444-4444-8444-444444444444', msg='55555555-5555-4555-8555-555555555555';
 const sql=read('sql/connect_message_reactions.sql');
 try{
  await db.exec(`create role authenticated; create role anon; create schema auth; grant usage on schema auth to authenticated;
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.uid',true),'')::uuid$$;
  create function public.connect_has_live_session() returns boolean language sql stable as $$select current_setting('app.live',true)='yes'$$;
  create table profiles(id uuid primary key,is_blocked boolean not null); insert into profiles values('${a}',false),('${b}',false),('${c}',false);
  create table messages(id uuid primary key, conversation_id uuid not null, deleted_at timestamptz);
  insert into messages values('${msg}','${chat}',null);
  grant select on messages,profiles to authenticated; alter table messages enable row level security;
  create policy participant on messages for select to authenticated using(auth.uid() in ('${a}','${b}'));
  create publication supabase_realtime;`);
  await db.exec(sql); await db.exec(sql);
  assert.equal((await db.query("select count(*)::int as n from pg_publication_tables where pubname='supabase_realtime' and tablename='connect_message_reactions'")).rows[0].n,1);
  const auth=uid=>db.query("select set_config('app.uid',$1,false),set_config('app.live','yes',false)",[uid]);
  const rows=async()=> (await db.query('select user_id,emoji from connect_message_reactions order by user_id')).rows;
  const put=(uid,emoji,channel=chat)=>db.query('insert into connect_message_reactions(message_id,conversation_id,user_id,emoji) values($1,$2,$3,$4) on conflict(message_id,user_id) do update set emoji=excluded.emoji',[msg,channel,uid,emoji]);
  await db.exec('set role authenticated');
  await auth(a);await put(a,'👍');await put(a,'🔥');
  assert.deepEqual(await rows(),[{user_id:a,emoji:'🔥'}]);
  await assert.rejects(put(a,'invalid'),/check constraint/);
  await assert.rejects(put(a,'👍',c),/row-level security/);
  await assert.rejects(put(b,'👍'),/row-level security/);
  await auth(b);await put(b,'🔥');
  assert.deepEqual(await rows(),[{user_id:a,emoji:'🔥'},{user_id:b,emoji:'🔥'}]);
  assert.equal((await db.query("update connect_message_reactions set emoji='👍' where user_id=$1 returning user_id",[a])).rows.length,0);
  await put(b,null); assert.deepEqual(await rows(),[{user_id:a,emoji:'🔥'},{user_id:b,emoji:null}]);
  await auth(c);assert.deepEqual(await rows(),[]);await assert.rejects(put(c,'👍'),/row-level security/);
  await auth(a);await db.exec("select set_config('app.live','no',false)");assert.deepEqual(await rows(),[]);await assert.rejects(put(a,'👍'),/row-level security/);
  await db.exec("reset role; update profiles set is_blocked=true where id='"+b+"'; set role authenticated;");
  await auth(b);await assert.rejects(put(b,'👍'),/row-level security/);
  await db.exec('reset role; update messages set deleted_at=now(); set role authenticated;');
  await auth(a);assert.deepEqual(await rows(),[]);await assert.rejects(put(a,'👍'),/row-level security/);
  await db.exec('reset role; delete from messages;');assert.deepEqual(await rows(),[]);
  await db.exec('set role anon');await assert.rejects(rows(),/permission denied/);
 }finally{await db.close();}
});

test('reaction picker fits on a narrow phone and leaves existing actions tappable',async()=>{
 const app=read('app/page.tsx');
 assert.match(app,/onTouchStart=\{e => touchStart\(e, m\)\}/);
 assert.match(app,/onContextMenu=\{e => \{ e.preventDefault\(\); if\(selectionMode\)selectOne\(m.id\);else openMenu/);
 assert.match(app,/canReact\(menuMessage\).*connect-reaction-picker/);
 assert.match(app,/!isNativeMediaRuntime\(\) \? activeChat : null/);
 const global=[...read('app/layout.tsx').matchAll(/import '\.\/(.+\.css)';/g)].map(([,name])=>read('app/'+name)).join('\n');
 const {chromium}=require('playwright-core');
 const browser=await chromium.launch({executablePath:process.env.CONNECT_CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 try{
  const page=await browser.newPage({viewport:{width:320,height:560},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
  await page.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1"><style>${global}</style>
    <main class="connect-app dark" style="--accent:#198f78;--menu:#223344;--text:#fff;--border:#8790a3">
    <div class="context-overlay"><div class="floating-menu menu-right" style="top:12px">
    <div class="connect-reaction-picker" role="group" aria-label="Выбрать реакцию">
    ${['👍','❤️','😂','🔥','😮','😢'].map(e=>`<button aria-label="Реакция ${e}" aria-pressed="${e==='👍'}">${e}</button>`).join('')}
    </div><button type="button">Ответить</button></div></div></main>`);
  const picker=page.getByRole('group',{name:'Выбрать реакцию'});
  const buttons=await picker.getByRole('button').evaluateAll(nodes=>nodes.map(el=>{
    const b=el.getBoundingClientRect();return {left:b.left,right:b.right,width:b.width,height:b.height};}));
  assert.equal(buttons.length,6);
  assert.ok(buttons.every(b=>b.left>=0 && b.right<=320 && b.width>=36 && b.height>=42),JSON.stringify(buttons));
  assert.ok(buttons.every((b,i)=>!i || b.left>=buttons[i-1].right));
  const reply=page.getByRole('button',{name:'Ответить'});
  assert.ok((await reply.boundingBox()).y>=(await picker.boundingBox()).y+42);
  await reply.tap();await picker.getByRole('button',{name:'Реакция 🔥'}).tap();
 }finally{await browser.close();}
});
