const starters=new WeakMap<Element,()=>void>();
let sharedAudio:HTMLAudioElement|undefined;
let owner:Element|undefined;
let listeners:AbortController|undefined;
let onRelease:(()=>void)|undefined;

export function registerQueuedVoice(node:Element,start:()=>void) {
  starters.set(node,start);
  return ()=>{if(starters.get(node)===start)starters.delete(node);};
}

export function stopQueuedVoice() {
  listeners?.abort();
  listeners=undefined;
  owner=undefined;
  sharedAudio?.pause();
  const release=onRelease;
  onRelease=undefined;
  release?.();
}

export function releaseQueuedVoice(node:Element) {
  if(owner===node){
    stopQueuedVoice();
    sharedAudio?.removeAttribute('src');
    sharedAudio?.load();
  }
}

export function queuedVoiceAudio(node:Element|null) {
  return node&&owner===node?sharedAudio:undefined;
}

export function claimQueuedVoice(node:Element,events:Record<string,()=>void>,release?:()=>void) {
  stopQueuedVoice();
  // WebKit can grant playback permission per media element. Change its source
  // at the end of a clip instead of trying to autoplay a different element.
  if(!sharedAudio){
    sharedAudio=document.createElement('audio');
    sharedAudio.hidden=true;
    sharedAudio.preload='none';
    document.body.append(sharedAudio);
  }
  owner=node;
  listeners=new AbortController();
  onRelease=release;
  for(const [event,callback] of Object.entries(events))sharedAudio.addEventListener(event,callback,{signal:listeners.signal});
  return sharedAudio;
}

export function playNextQueuedVoice(node:Element) {
  if(owner!==node||!node.isConnected||document.visibilityState!=='visible')return;
  const next=node.closest('.message-day-group')?.nextElementSibling;
  if(!next?.matches('.message-day-group')||next.querySelector('.date-separator,.message-select-check'))return;
  const voice=next.querySelector('[data-connect-queued-voice]');
  if(voice)starters.get(voice)?.();
}
