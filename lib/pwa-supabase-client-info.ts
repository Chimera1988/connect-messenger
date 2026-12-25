/** Tag existing SDK HTTP requests only. No account/device data or network traffic. */
const version=process.env.NEXT_PUBLIC_CONNECT_PWA_VERSION||'';
const revision=process.env.NEXT_PUBLIC_CONNECT_PWA_BUILD||'';
const release=/^[0-9]{1,6}(?:\.[0-9]{1,6}){2}(?:[-+][0-9A-Za-z.-]{1,24})?$/.test(version)?version:'unknown';
const build=/^[a-f0-9]{7,40}$/i.test(revision)?revision.toLowerCase():'unknown';
export const pwaClientInfo='connect-pwa/'+release+' build/'+build;
const suffix=' '+pwaClientInfo;

export function pwaSupabaseRequestInit(input:RequestInfo|URL,init:RequestInit|undefined,base:string):RequestInit|undefined{
  if(typeof window==='undefined'||window.ConnectAndroid||window.ConnectNative||!base)return init;
  const original=typeof input==='string'?input:input instanceof URL?input.href:input.url;
  if(!original.startsWith(base+'/'))return init;
  try{
    const headers=new Headers(init?.headers??(input instanceof Request?input.headers:undefined));
    const sdk=headers.get('x-client-info');
    // Keep using the existing SDK header, including the existing CORS contract.
    if(!sdk||sdk.includes(' connect-pwa/'))return init;
    headers.set('x-client-info',sdk+suffix);
    return {...init,headers};
  }catch{return init;}
}
