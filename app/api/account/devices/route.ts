import {adminClient} from '../../../../lib/server/admin';
import {sessionIdFromAuthenticatedToken,sessionUuid,safeDeviceRow} from '../../../../lib/server/connect-device-info';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const json=(body:object,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff'}});
type AuthResult={response:Response}|{client:ReturnType<typeof adminClient>;userId:string;sessionId:string};
async function authorize(request:Request):Promise<AuthResult>{
  const token=/^Bearer ([^\s]+)$/.exec(request.headers.get('authorization')||'')?.[1];
  if(!token||token.length>8192)return {response:json({error:'Требуется вход'},401)} as const;
  const client=adminClient();
  const {data:{user},error}=await client.auth.getUser(token);
  if(error||!user)return {response:json({error:'Сессия недействительна'},error&&(!error.status||error.status>=500)?503:401)} as const;
  const sessionId=sessionIdFromAuthenticatedToken(token,user.id);
  if(!sessionId)return {response:json({error:'Сессия недействительна'},401)} as const;
  const {data:profile,error:profileError}=await client.from('profiles').select('is_blocked').eq('id',user.id).maybeSingle();
  if(profileError)return {response:json({error:'Ошибка проверки доступа'},503)} as const;
  if(!profile||profile.is_blocked)return {response:json({error:'Доступ закрыт'},403)} as const;
  return {client,userId:user.id,sessionId} as const;
}
export async function GET(request:Request){
  try{
    const auth=await authorize(request);if('response' in auth)return auth.response;
    const {data,error}=await auth.client.rpc('connect_account_sessions',{p_user_id:auth.userId,p_session_id:auth.sessionId});
    if(error)return json({error:'Не удалось загрузить сеансы'},503);
    if(data===null)return json({error:'Сессия завершена'},401);
    if(!Array.isArray(data))return json({error:'Не удалось загрузить сеансы'},503);
    return json({devices:data.map(safeDeviceRow).filter(Boolean)});
  }catch{return json({error:'Не удалось загрузить сеансы'},503);}
}
export async function DELETE(request:Request){
  try{
    const auth=await authorize(request);if('response' in auth)return auth.response;
    const body=await request.json().catch(()=>null);
    if(typeof body?.id!=='string'||!sessionUuid.test(body.id)||body.id===auth.sessionId)return json({error:'Выберите другой сеанс'},400);
    const {data,error}=await auth.client.rpc('connect_account_revoke_session',{p_user_id:auth.userId,p_session_id:auth.sessionId,p_target_session_id:body.id});
    if(error)return json({error:'Не удалось завершить сеанс'},503);
    if(data!==true)return json({error:'Сеанс уже завершён или недоступен'},409);
    return json({ok:true});
  }catch{return json({error:'Не удалось завершить сеанс'},503);}
}
