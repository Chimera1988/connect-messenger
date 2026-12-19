'use client';

import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {chatDeadline} from '../lib/chat-recovery';
import {ALINA_MAX_TEXT,alinaDraft,alinaEntries,alinaPilotRpc,type AlinaDraft,type AlinaEntry} from '../lib/alina-pilot-ui';

const fmt=new Intl.DateTimeFormat('ru-RU',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
function stamp(iso:string|null){const at=iso?Date.parse(iso):NaN;return Number.isFinite(at)?fmt.format(at):'';}

export default function ConnectAlinaPilot({client,owner}:{client:SupabaseClient;owner:string}){
  const [allowed,setAllowed]=useState(false);
  const [open,setOpen]=useState(false);
  const [rows,setRows]=useState<AlinaEntry[]>([]);
  const [draft,setDraft]=useState('');
  const [awaiting,setAwaiting]=useState(false);
  const [sending,setSending]=useState(false);
  const [loading,setLoading]=useState(false);
  const [notice,setNotice]=useState('');
  const session=useRef<AbortController|null>(null);
  const reading=useRef<AbortController|null>(null);
  const pending=useRef<AlinaDraft|null>(null);
  const sendingRef=useRef(false);
  const dialog=useRef<HTMLDialogElement|null>(null);
  const listBottom=useRef<HTMLDivElement|null>(null);
  const refresh=useRef<()=>void>(()=>{});
  const deny=useCallback(()=>{
    session.current?.abort();reading.current?.abort();pending.current=null;
    setAllowed(false);setOpen(false);setRows([]);setDraft('');setAwaiting(false);setSending(false);setLoading(false);setNotice('');
  },[]);

  useEffect(()=>{
    const boundary=new AbortController();session.current=boundary;
    setAllowed(false);
    const {data:{subscription}}=client.auth.onAuthStateChange((_event,next)=>{
      if(!boundary.signal.aborted&&next?.user.id!==owner)deny();
    });
    void chatDeadline(signal=>alinaPilotRpc(client,owner,signal,'connect_alina_pilot_allowed'),10000,boundary.signal).then(result=>{
      if(!boundary.signal.aborted&&result.kind==='ok'&&result.data===true)setAllowed(true);
    }).catch(()=>{});
    return ()=>{boundary.abort();reading.current?.abort();subscription.unsubscribe();if(session.current===boundary)session.current=null;};
  },[client,owner,deny]);

  useEffect(()=>{
    if(!allowed||!open)return;
    const node=dialog.current;if(!node)return;
    if(!node.open)node.showModal();
    return ()=>{if(node.open)node.close();};
  },[allowed,open]);

  useEffect(()=>{
    const boundary=session.current;
    if(!allowed||!open||!boundary||boundary.signal.aborted)return;
    let live=true, queued=false;
    const read=async()=>{
      if(!live||reading.current||boundary.signal.aborted||document.visibilityState==='hidden')return;
      const task=new AbortController();reading.current=task;setLoading(true);
      try{
        const result=await chatDeadline(signal=>alinaPilotRpc(client,owner,signal,'connect_alina_pilot_list'),12000,task.signal);
        if(!live||task.signal.aborted||boundary.signal.aborted)return;
        if(result.kind==='denied'){deny();return;}
        if(result.kind!=='ok'){setNotice('Не удалось обновить чат. Можно повторить.');return;}
        const entries=alinaEntries(result.data);
        setRows(entries);
        if(!sendingRef.current&&pending.current&&entries.some(row=>row.id===pending.current?.id)){
          pending.current=null;setDraft('');setAwaiting(false);setNotice('Сообщение принято.');
        }
      }catch{if(live&&!task.signal.aborted&&!boundary.signal.aborted)setNotice('Не удалось обновить чат. Можно повторить.');}
      finally{
        if(reading.current===task)reading.current=null;
        if(live&&!boundary.signal.aborted){setLoading(false);if(queued){queued=false;void read();}}
      }
    };
    refresh.current=()=>{if(reading.current)queued=true;else void read();};void read();
    return ()=>{live=false;const task=reading.current;reading.current=null;task?.abort();refresh.current=()=>{};};
  },[allowed,open,client,owner,deny]);

  useEffect(()=>{if(open&&rows.length)listBottom.current?.scrollIntoView?.({block:'end'});},[open,rows]);

  async function send(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const boundary=session.current;
    if(!allowed||!open||!boundary||boundary.signal.aborted||sendingRef.current)return;
    const message=alinaDraft(pending.current,draft,()=>crypto.randomUUID());if(!message)return;
    pending.current=message;sendingRef.current=true;setSending(true);setAwaiting(true);setNotice('');
    try{
      const result=await chatDeadline(signal=>alinaPilotRpc(client,owner,signal,'connect_alina_pilot_send',message),12000,boundary.signal);
      if(boundary.signal.aborted)return;
      if(result.kind==='denied'){deny();return;}
      if(result.kind!=='ok'||result.data!==message.id){setNotice('Отправка не подтверждена. Нажми «Повторить», дубля не будет.');return;}
      pending.current=null;setDraft('');setAwaiting(false);setNotice('Отправлено. Чтобы увидеть ответ, нажми «Обновить».');
      refresh.current();
    }catch{if(!boundary.signal.aborted)setNotice('Отправка не подтверждена. Нажми «Повторить», дубля не будет.');}
    finally{sendingRef.current=false;if(!boundary.signal.aborted)setSending(false);}
  }

  if(!allowed)return null;
  return <>
    <button type="button" className="connect-alina-entry" onClick={()=>{setNotice('');setLoading(false);setOpen(true);}}>
      <span className="connect-alina-entry-mark" aria-hidden="true">А</span><span><strong>Алина</strong><small>Тестовый чат · только текст</small></span><span aria-hidden="true">›</span>
    </button>
    {open&&<dialog ref={dialog} className="connect-alina-dialog" aria-labelledby="connect-alina-title" onCancel={()=>setOpen(false)}>
      <div className="connect-alina-panel">
        <header><button type="button" onClick={()=>setOpen(false)} aria-label="Назад к чатам">‹</button><div><h2 id="connect-alina-title">Алина</h2><small>Тестовый чат · только текст</small></div><button type="button" onClick={()=>{setNotice('');refresh.current();}} disabled={loading}>Обновить</button></header>
        <div className="connect-alina-history" aria-label="Переписка" aria-busy={loading}>
          {rows.length===0&&<p className="connect-alina-hint">{loading?'Загрузка…':'Здесь пока нет сообщений.'}</p>}
          {rows.map(row=><div key={row.id} className="connect-alina-turn">
            <div className="connect-alina-bubble connect-alina-mine"><small>Вы · {stamp(row.created_at)}</small><p>{row.body}</p></div>
            {row.reply!==null?<div className="connect-alina-bubble"><small>Алина{stamp(row.replied_at)?' · '+stamp(row.replied_at):''}</small><p>{row.reply}</p></div>:<small className="connect-alina-reply-pending">Ожидает ответа</small>}
          </div>)}
          <div ref={listBottom}/>
        </div>
        {notice&&<p className="connect-alina-hint" role="status">{notice}</p>}
        <form onSubmit={send}>
          <textarea maxLength={ALINA_MAX_TEXT} rows={2} placeholder="Сообщение…" aria-label="Текст сообщения" value={draft} disabled={sending||awaiting} onChange={event=>setDraft(event.currentTarget.value)}/>
          <button type="submit" disabled={sending||(!awaiting&&!draft.trim())}>{sending?'Отправка…':awaiting?'Повторить':'Отправить'}</button>
        </form>
      </div>
    </dialog>}
  </>;
}
