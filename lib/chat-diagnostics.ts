const operations = ['history','sync','send','auth','media-link','media-read','media-upload','thumbnail'] as const;
type Operation = typeof operations[number];
const issues = ['timeout','network','http'] as const;
type Issue = typeof issues[number];
type Entry = {at:number;operation:Operation;issue:Issue;ms:number;status?:number};
const key = 'connect-diagnostics-v1';
const maxAge = 24 * 60 * 60 * 1000;
const maxEntries = 40;
const httpStatus = (v:unknown): v is number => typeof v==='number' && Number.isInteger(v) && v>=400 && v<=599;

export function createDiagnostics(storage:()=>Pick<Storage,'getItem'|'setItem'|'removeItem'>, now=Date.now) {
  function read():Entry[] {
    try {
      const parsed:unknown=JSON.parse(storage().getItem(key)??'[]');
      if(!Array.isArray(parsed))return [];
      const current=now();
      return parsed.filter(e=>e && Number.isFinite(e.at) && e.at>=current-maxAge && e.at<=current
        && operations.includes(e.operation) && issues.includes(e.issue)
        && Number.isFinite(e.ms) && e.ms>=0 && e.ms<=600000).slice(0,maxEntries)
        .map(({at,operation,issue,ms,status})=>({at,operation,issue,ms,...(httpStatus(status)?{status}:{})}));
    } catch {return [];}
  }
  function write(operation:Operation,issue:Issue,ms:number,status?:number){
    if(!operations.includes(operation)||!issues.includes(issue))return;
    try {
      const at=now();
      const entry:Entry={at,operation,issue,ms:Math.min(600000,Math.max(0,Math.round(ms))),...(httpStatus(status)?{status}:{})};
      const items=read();
      if(items[0] && at-items[0].at<1000 && operation===items[0].operation && issue===items[0].issue && status===items[0].status)return;
      storage().setItem(key,JSON.stringify([entry,...items].slice(0,maxEntries)));
    } catch { /* Safari may restrict storage; diagnostics must never affect chat. */ }
  }
  function clear(){try{storage().removeItem(key);return true;}catch{return false;}}
  return {read,write,clear};
}
export const localDiagnostics=createDiagnostics(()=>window.localStorage);

export function requestOperation(path:string,method:string):Operation|null {
  if(path.startsWith('/auth/v1/'))return 'auth';
  if(path==='/rest/v1/messages')return /^(POST|PATCH|DELETE)$/i.test(method)?'send':'history';
  if(path==='/rest/v1/conversation_user_state')return 'sync';
  if(path.startsWith('/storage/v1/object/sign/'))return 'media-link';
  if(path.startsWith('/storage/v1/object/')){
    if(path.endsWith('__thumb.webp'))return 'thumbnail';
    return /^(GET|HEAD)$/i.test(method)?'media-read':'media-upload';
  }
  return null;
}

type Writer = ReturnType<typeof createDiagnostics>['write'];
export async function traceDiagnostic<T>(operation:Operation,start:()=>PromiseLike<T>,write:Writer=localDiagnostics.write):Promise<T>{
  const at=Date.now();
  function observe(value:unknown){
    if(!value||typeof value!=='object')return;
    const {name,status,message}=value as {name?:unknown;status?:unknown;message?:unknown};
    if(name==='TimeoutError'||(typeof message==='string' && /^TimeoutError:/.test(message)))write(operation,'timeout',Date.now()-at);
    else if(name==='TypeError'||name==='StorageUnknownError'||(typeof message==='string' && /^TypeError:/.test(message)))write(operation,'network',Date.now()-at);
    else if(httpStatus(status) && (status>=500||status===408||status===429))write(operation,'http',Date.now()-at,status);
  }
  try{
    const result=await start();
    if(result&&typeof result==='object'){
      const {error,status}=result as {error?:unknown;status?:unknown};
      if(error)observe(error);
      if(httpStatus(status))observe({status});
    }
    return result;
  }catch(error){observe(error);throw error;}
}
