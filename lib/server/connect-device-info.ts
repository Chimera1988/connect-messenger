export const sessionUuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// Only call after Auth validates the exact token and user.
export function sessionIdFromAuthenticatedToken(token:string,userId:string):string|null{
  try {
    const parts=token.split('.');if(parts.length!==3)return null;
    const payload=JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8'));
    return payload?.sub===userId&&typeof payload.session_id==='string'&&sessionUuid.test(payload.session_id)?payload.session_id:null;
  }catch{return null;}
}
const ver='([0-9]{1,6}(?:\\.[0-9]{1,6}){2}(?:[-+][0-9A-Za-z.-]{1,24})?|unknown)';
const pwa=new RegExp('^connect-pwa/'+ver+' build/([a-fA-F0-9]{7,40}|unknown)$');
const android=new RegExp('^connect-android/'+ver+' ota/([a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}|embedded|dev|unknown)$');
function known(s:string){return s==='unknown'?null:s;}
export function modelFromAgent(raw:unknown):string|null{
  if(typeof raw!=='string')return null;
  const ua=raw.slice(0,512);
  if(/iPhone/i.test(ua))return 'iPhone';
  if(/iPad/i.test(ua))return 'iPad';
  if(/Android/i.test(ua)){
    const model=/Android[^;)]*;\s*([^;)]+?)(?:\s+Build\/|[;)])/i.exec(ua)?.[1]?.trim();
    if(model&&model.length<=64&&model!=='K'&&model!=='wv'&&/^[A-Za-z0-9 ._+()-]+$/.test(model))return model;
    return 'Android';
  }
  if(/Windows/i.test(ua))return 'Windows';
  if(/Macintosh/i.test(ua))return 'Mac';
  if(/Linux/i.test(ua))return 'Linux';
  return null;
}
export function deviceReport(header:string|null,ua:string|null){
  if(!header||header.length>120||/[\r\n]/.test(header))return null;
  const p=pwa.exec(header),a=android.exec(header),m=p||a;
  if(!m)return null;
  return {p_platform:p?'pwa':'android',p_model:modelFromAgent(ua),p_app_version:known(m[1]),p_build:p?known(m[2].toLowerCase()):null,p_ota:a?known(m[2].toLowerCase()):null};
}
// Never echo a raw user agent, token, endpoint or auth record to the client.
export function safeDeviceRow(row:any){
  if(!row||typeof row.id!=='string'||!sessionUuid.test(row.id))return null;
  const model=typeof row.model==='string'&&row.model.length<=64&&/^[A-Za-z0-9 ._+()-]+$/.test(row.model)?row.model:modelFromAgent(row.agent);
  const platform=row.platform==='pwa'||row.platform==='android'?row.platform:'unknown';
  return {id:row.id,platform,model,appVersion:typeof row.appVersion==='string'?row.appVersion:null,
    build:typeof row.build==='string'?row.build:null,ota:typeof row.ota==='string'?row.ota:null,
    lastSeen:row.lastSeen,createdAt:row.createdAt,current:row.current===true};
}
