import { NextRequest, NextResponse } from 'next/server';
import { canReach } from '../../../../lib/server/visibility';
import { chatDeadline } from '../../../../lib/chat-recovery';
import { createClient } from '@supabase/supabase-js';
import webpush from 'web-push';
import { getApps, initializeApp, cert } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
export const runtime = 'nodejs';

const WEB_READ_GRACE_MS=1500;
const WEB_READ_LOOKUP_MS=700;
// The production webhook has a 5s HTTP timeout. Preserve time for delivery.
const WEB_READ_DECISION_BUDGET_MS=2250;
export async function POST(req:NextRequest) {
  const startedAt=Date.now();
  const expected=process.env.PUSH_WEBHOOK_SECRET;
  if (!expected || req.headers.get('x-connect-webhook-secret') !== expected) return NextResponse.json({error:'Forbidden'}, {status:403});
  const body=await req.json().catch(()=>null);
  const record=body?.record;
  if (body?.type !== 'INSERT' || body?.table !== 'messages' || !record?.id || !record?.conversation_id || !record?.sender_id) return NextResponse.json({ignored:true});
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL, secret=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url||!secret) return NextResponse.json({error:'Not configured'}, {status:503});
  const db=createClient(url,secret,{auth:{persistSession:false}});
  const {data:conv}=await db.from('conversations').select('user_a,user_b').eq('id',record.conversation_id).maybeSingle();
  if (!conv || ![conv.user_a,conv.user_b].includes(record.sender_id)) return NextResponse.json({ignored:true});
  const recipient=conv.user_a===record.sender_id?conv.user_b:conv.user_a;
  if(!await canReach(db,record.sender_id,recipient)) return NextResponse.json({ignored:true});
  const [{data:devices},{data:prefs},{data:sender}] = await Promise.all([
    db.from('push_devices').select('id,platform,endpoint,subscription').eq('user_id',recipient),
    db.from('notification_preferences').select('enabled').eq('user_id',recipient).maybeSingle(),
    db.from('profiles').select('display_name').eq('id',record.sender_id).maybeSingle()
  ]);
  if (prefs?.enabled===false || !devices?.length) return NextResponse.json({ok:true,sent:0});
  const title=sender?.display_name || 'Connect';
  // Avoid exposing private message text in server logs and push payload.
  // Web Push may arrive without a timestamp in a legacy webhook row. The
  // installed PWA still needs a dated, deduplicable event for its icon badge.
  const recordedAt=typeof record.created_at==='string'&&Number.isFinite(Date.parse(record.created_at))
    ?record.created_at:null;
  const createdAt=recordedAt??new Date().toISOString();
  const payload=JSON.stringify({kind:'message',title,body:'Новое сообщение',conversationId:record.conversation_id,messageId:record.id,createdAt,userId:recipient});

  // Give an already open chat a chance to persist its normal read receipt.
  // Don't discard a push in the worker: Safari requires visible Web Push.
  // Use Postgres' timestamp precision, not a millisecond comparison in JS.
  const web=devices.filter(d=>d.platform==='web'&&d.subscription);
  async function sendWeb(){
    if(!web.length||!process.env.VAPID_PUBLIC_KEY||!process.env.VAPID_PRIVATE_KEY||!process.env.VAPID_SUBJECT)return 0;
    const remaining=()=>WEB_READ_DECISION_BUDGET_MS-(Date.now()-startedAt);
    const grace=Math.min(WEB_READ_GRACE_MS,remaining()-WEB_READ_LOOKUP_MS);
    if(recordedAt&&grace>0){
      await new Promise<void>(resolve=>setTimeout(resolve,grace));
      const lookupMs=Math.min(WEB_READ_LOOKUP_MS,remaining());
      if(lookupMs>0)try{
        const {data,error}=await chatDeadline(signal=>db.from('conversation_user_state')
          .select('user_id').eq('conversation_id',record.conversation_id).eq('user_id',recipient)
          .gte('last_read_at',recordedAt).abortSignal(signal).maybeSingle(),lookupMs);
        if(!error&&data)return 0;
      }catch{ /* No timely proof of reading: keep delivering the notification. */ }
    }
    return sendDevices(web);
  }

  async function sendDevices(targets:NonNullable<typeof devices>){
    let delivered=0;
    for(const device of targets){
      try {
        if (device.platform==='web') {
          if (!process.env.VAPID_PUBLIC_KEY||!process.env.VAPID_PRIVATE_KEY||!process.env.VAPID_SUBJECT||!device.subscription) continue;
          webpush.setVapidDetails(process.env.VAPID_SUBJECT,process.env.VAPID_PUBLIC_KEY,process.env.VAPID_PRIVATE_KEY);
          await webpush.sendNotification(device.subscription,payload);
        } else {
          const credentials=process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
          if (!credentials) continue;
          if (!getApps().length) initializeApp({credential:cert(JSON.parse(credentials))});
          // The Android application displays data-only messages itself through Notifee.
          // High priority is necessary for timely delivery while a phone is idle / locked.
          await getMessaging().send({
            token:device.endpoint,
            data:{kind:'message',title,body:'Новое сообщение',
              conversationId:String(record.conversation_id),messageId:String(record.id),
              createdAt:String(record.created_at||'')},
            android:{priority:'high',ttl:86400000},
          });
        }
        delivered++;
      } catch(e:unknown) {
        const status=(e as {statusCode?:number,code?:string})?.statusCode;
        const code=(e as {code?:string})?.code;
        if (status===404||status===410||code==='messaging/registration-token-not-registered') await db.from('push_devices').delete().eq('id',device.id);
        else console.error('Push delivery failed',device.platform, status||code||'unknown');
      }
    }
    return delivered;
  }
  // The courtesy wait applies only to Web Push, never to FCM or calls.
  const [androidSent,webSent]=await Promise.all([
    sendDevices(devices.filter(d=>d.platform!=='web')),
    sendWeb(),
  ]);
  const sent=androidSent+webSent;
  return NextResponse.json({ok:true,sent});
}
