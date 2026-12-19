/** Bound the UI wait even when a client ignores abort (e.g. waiting for an auth lock). */
export function chatDeadline<T>(
  start:(signal:AbortSignal)=>PromiseLike<T>, ms=15000, upstream?:AbortSignal,
):Promise<T>{
  return new Promise((resolve,reject)=>{
    const controller=new AbortController();
    const done=()=>{clearTimeout(timer);upstream?.removeEventListener('abort',cancel);};
    const stop=(reason:unknown)=>{done();controller.abort(reason);reject(reason);};
    const cancel=()=>stop(upstream?.reason??new DOMException('Запрос отменён','AbortError'));
    const timer=setTimeout(()=>stop(new DOMException('Сервер не ответил вовремя','TimeoutError')),ms);
    if(upstream?.aborted){cancel();return;}
    upstream?.addEventListener('abort',cancel,{once:true});
    Promise.resolve().then(()=>{if(controller.signal.aborted)throw controller.signal.reason;return start(controller.signal);})
      .then(value=>{done();resolve(value);},error=>{done();reject(error);});
  });
}

/** HTTP 400 alone is ambiguous: Storage can wrap a typed Object Not Found in it. */
export function missingPhotoThumbnail(bucket:string,path:string,error:unknown):boolean{
  if(bucket!=='connect-attachments'||!path.endsWith('__thumb.webp')||!error||typeof error!=='object')return false;
  const {status,statusCode,code}=error as {status?:number;statusCode?:string|number;code?:string};
  if(status!==400&&status!==404)return false;
  return status===404||['404','NoSuchKey','ObjectNotFound','not_found'].includes(String(statusCode??code));
}

/** One catalog refresh for a burst of new message references; never poll a removed sticker. */
export function takeUnknownChatStickers(
  bodies:Iterable<string>, known:ReadonlySet<string>, checked:Map<string,number>, now=Date.now(),
):string[]{
  for(const [id,until] of checked)if(until<=now)checked.delete(id);
  const missing:string[]=[];
  for(const body of bodies){
    const id=/^\[\[connect-custom-sticker:([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\]\]$/.exec(body)?.[1];
    if(!id||known.has(id)||checked.has(id)||checked.size>=512)continue;
    checked.set(id,now+60000);
    missing.push(id);
  }
  return missing;
}
