import {adminClient} from '../../../../lib/server/admin';
import {sessionIdFromAuthenticatedToken,deviceReport} from '../../../../lib/server/connect-device-info';

export const runtime='nodejs';
export const dynamic='force-dynamic';

const noStore={'Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff'};
const json=(body:object,status=200)=>Response.json(body,{status,headers:noStore});
export async function GET(request:Request):Promise<Response>{
  const auth=/^Bearer ([^\s]+)$/.exec(request.headers.get('authorization')||'');
  if(!auth||auth[1].length>8192)return json({ok:false,error:'Требуется авторизация'},401);
  try{
    const client=adminClient();
    const {data:{user},error:identityError}=await client.auth.getUser(auth[1]);
    if(identityError){
      // Failure to reach Auth is not proof that the session was revoked.
      return json({ok:false,error:'Ошибка проверки авторизации'},
        typeof identityError.status !== 'number' || identityError.status===0 || identityError.status>=500 ? 503 : 401);
    }
    if(!user)return json({ok:false,error:'Сессия недействительна'},401);
    const id=sessionIdFromAuthenticatedToken(auth[1],user.id);
    if(!id)return json({ok:false,error:'Сессия недействительна'},401);
    const {data:profile,error:profileError}=await client.from('profiles').select('is_blocked').eq('id',user.id).maybeSingle();
    if(profileError)return json({ok:false,error:'Ошибка проверки доступа'},503);
    if(!profile||profile.is_blocked)return json({ok:false,error:'Доступ закрыт'},403);
    const report=deviceReport(request.headers.get('x-connect-client-info'),request.headers.get('user-agent'));
    const {data:valid,error}=report?await client.rpc('connect_account_session_report',{p_user_id:user.id,p_session_id:id,...report}):await client.rpc('connect_auth_session_active',{
      p_user_id:user.id,p_session_id:id,
    });
    if(error){
      console.error('Connect auth session verification failed:',error.code||'RPC_ERROR');
      return json({ok:false,error:'Ошибка проверки сессии'},503);
    }
    if(valid!==true)return json({ok:false,error:'Сессия завершена'},401);
    return json({ok:true,userId:user.id,admin:!!process.env.CONNECT_ADMIN_USER_ID&&user.id===process.env.CONNECT_ADMIN_USER_ID});
  }catch{
    return json({ok:false,error:'Сервер авторизации недоступен'},503);
  }
}
