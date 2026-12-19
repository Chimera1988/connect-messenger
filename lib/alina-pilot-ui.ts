import type {SupabaseClient} from '@supabase/supabase-js';

export const ALINA_MAX_TEXT=2000;
export type AlinaEntry={id:string;body:string;created_at:string;reply:string|null;replied_at:string|null};
export type AlinaDraft={id:string;body:string};
export function alinaDraft(existing:AlinaDraft|null, raw:string, makeId:()=>string):AlinaDraft|null {
  if(existing)return existing;
  const body=raw.trim();
  return body&&body.length<=ALINA_MAX_TEXT?{id:makeId(),body}:null;
}
const time=(s:string)=>Number.isFinite(Date.parse(s))?Date.parse(s):0;
export function alinaEntries(data:unknown):AlinaEntry[]{
  if(!Array.isArray(data))return [];
  const rows=data.filter((row):row is AlinaEntry=>Boolean(row&&typeof row.id==='string'&&typeof row.body==='string'&&typeof row.created_at==='string'&&(row.reply===null||typeof row.reply==='string')&&(row.replied_at===null||typeof row.replied_at==='string')));
  return rows.sort((a,b)=>time(a.created_at)-time(b.created_at)||a.id.localeCompare(b.id)).slice(-30);
}
type Name='connect_alina_pilot_allowed'|'connect_alina_pilot_list'|'connect_alina_pilot_send';
type Result={kind:'ok';data:unknown}|{kind:'denied'|'failure'|'cancelled'};
export async function alinaPilotRpc(client:SupabaseClient,owner:string,signal:AbortSignal,name:Name,draft?:AlinaDraft):Promise<Result>{
  if(signal.aborted)return {kind:'cancelled'};
  const {data:session,error:sessionError}=await client.auth.getSession();
  if(signal.aborted)return {kind:'cancelled'};
  if(sessionError||session.session?.user.id!==owner)return {kind:'denied'};
  const {data,error}=await client.rpc(name,draft?{p_id:draft.id,p_body:draft.body}:undefined).abortSignal(signal);
  if(signal.aborted)return {kind:'cancelled'};
  if(error)return {kind:['42501','PGRST301','PGRST303'].includes(error.code)?'denied':'failure'};
  return {kind:'ok',data};
}
