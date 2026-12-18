'use client';
import {isCachedMediaUrl,signedMediaUrlValid,mediaPlaybackUrl,mediaCacheOwner} from '../lib/media-cache';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as tus from 'tus-js-client';
import {createProfileThumbnail,profileThumbnailPath} from '../lib/profile-thumbnails';
import { ConnectMusicLibrary } from './ConnectMusicSystem';
import ConnectGalleryViewer from './ConnectGalleryViewer';
import ConnectInterfaceIcon from './ConnectInterfaceIcon';
import { readProfileLibrary, writeProfileLibrary, removeProfileLibraryItem, type ProfileLibraryRow } from '../lib/profile-media-index';
import { resolveCachedProfileFile, prefetchProfileFile, prefetchCachedMedia, cacheUploadedProfileFile, retireCachedProfileFile } from '../lib/media-cache';
// CONNECT_PROFILE_MEDIA_INSTANT_CACHE_V3_20261111

export type ProfileMediaKind = 'photos' | 'videos' | 'music';

type MediaItem = { path: string; name: string; mime: string; url: string; createdAt: string; previewUrl?: string };
type Props = {
  client: SupabaseClient;
  userId: string;
  viewerId: string;
  kind: ProfileMediaKind;
  onBack: () => void;
  onAvatar: (file: File) => void;
  isOwner: boolean;
};

const BUCKET = 'connect-profile-media';
const TITLES: Record<ProfileMediaKind, string> = { photos: 'Мои фото', videos: 'Мои видео', music: 'Моя музыка' };
const ACCEPT: Record<ProfileMediaKind, string> = {
  photos: 'image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp,.gif',
  videos: 'video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm',
  music: 'audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,audio/wav,audio/x-wav,audio/ogg,audio/webm,audio/flac,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac',
};
const EXTENSIONS: Record<ProfileMediaKind, string[]> = {
  photos: ['jpg', 'jpeg', 'png', 'webp', 'gif'],
  videos: ['mp4', 'mov', 'webm'],
  music: ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'opus', 'flac', 'webm'],
};
const MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav',
  ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac',
};
const MAX_SIZE = 100 * 1024 * 1024;

// Keep signed audio/video/image requests on the working same-origin proxy
// when Connect is opened through its alternate DuckDNS domain.
function playbackUrl(url:string){return mediaPlaybackUrl(url);}

function extension(name: string) { return name.split('.').pop()?.toLowerCase() || ''; }
function validFile(file: File, kind: ProfileMediaKind) {
  return EXTENSIONS[kind].includes(extension(file.name)) && file.size > 0 && file.size <= MAX_SIZE;
}
function encodeName(name: string) {
  const ext = extension(name);
  const suffix = '.' + ext;
  const chars = Array.from(name.slice(0, -suffix.length));
  const encoder = new TextEncoder();
  while (chars.length && encoder.encode(chars.join('') + suffix).length > 88) chars.pop();
  const bytes = encoder.encode(chars.join('') + suffix);
  let raw = '';
  for (const byte of bytes) raw += String.fromCharCode(byte);
  return btoa(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
function decodeName(name: string) {
  const suffix = name.split('__').slice(1).join('__');
  const encoded = suffix.replace(/\.[^.]*$/, '');
  if (!encoded) return name;
  try {
    const raw = atob(encoded.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - encoded.length % 4) % 4));
    return new TextDecoder().decode(Uint8Array.from(raw, char => char.charCodeAt(0)));
  } catch { return name; }
}
function bytesLabel(size: number) { return `${(size / 1024 / 1024).toFixed(1)} МБ`; }

export default function ConnectProfileMedia({ client, userId, viewerId, kind, onBack, onAvatar, isOwner }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const fetchGeneration=useRef(0);
  const hasDisplayed=useRef(false);
  const [items, setItems] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [preview, setPreview] = useState<MediaItem | null>(null);
  const swipeStart=useRef<{x:number;y:number}|null>(null);
  const previewSequence=useRef(0);
  const openPreview=useCallback(async(item:MediaItem)=>{
    const sequence=++previewSequence.current,generation=fetchGeneration.current;
    try{
      let url=await resolveCachedProfileFile(viewerId,item.path);
      if(!url&&!isCachedMediaUrl(item.url)&&signedMediaUrlValid(item.url))url=item.url;
      if(!url){const signed=await client.storage.from(BUCKET).createSignedUrl(item.path,3600);if(signed.error)throw signed.error;url=signed.data?.signedUrl?playbackUrl(signed.data.signedUrl):null;}
      if(sequence===previewSequence.current&&generation===fetchGeneration.current&&viewerId===mediaCacheOwner()&&url)setPreview({...item,url});
    }catch(error){if(generation===fetchGeneration.current)setError('Не удалось открыть файл: '+String(error));}
  },[client,viewerId]);
  const navigatePreview=useCallback((direction:1|-1)=>{
    if(!preview)return;const index=items.findIndex(x=>x.path===preview.path)+direction;
    if(items[index])void openPreview(items[index]);
  },[items,preview,openPreview]);
  useEffect(()=>{
    if(!preview)return;
    const onKey=(event:KeyboardEvent)=>{
      if(event.key==='ArrowLeft'){event.preventDefault();navigatePreview(-1);}
      else if(event.key==='ArrowRight'){event.preventDefault();navigatePreview(1);}
      else if(event.key==='Escape')setPreview(null);
    };
    window.addEventListener('keydown',onKey);
    return()=>window.removeEventListener('keydown',onKey);
  },[preview,navigatePreview]);
  const directory = `${userId}/${kind}`;
  const heading = isOwner ? TITLES[kind] : ({ photos: 'Фото', videos: 'Видео', music: 'Музыка' } as const)[kind];

  // Display metadata and any downloaded media from IndexedDB first, then
  // reconcile with Supabase. Never store signed URLs in the persistent index.
  const load = useCallback(async (forceServer=false) => {
    const generation=++fetchGeneration.current;
    setError('');
    const makeItem=(entry:ProfileLibraryRow,url:string,previewUrl=""):MediaItem=>{
      const filename=entry.path.split('/').pop()||'';
      const name=decodeName(filename);
      return {path:entry.path,name,mime:MIME[extension(name)]||'application/octet-stream',url,createdAt:entry.createdAt,previewUrl};
    };
    let previous:ProfileLibraryRow[]|null=null;
    if(!forceServer){
      previous=await readProfileLibrary(viewerId,userId,kind).catch(()=>null);
      if(generation!==fetchGeneration.current)return;
      if(previous){
        const cached=await Promise.all(previous.map(async entry=>makeItem(entry,await resolveCachedProfileFile(viewerId,entry.path,entry.version)||'',await resolveCachedProfileFile(viewerId,profileThumbnailPath(entry.path,kind)||entry.path,entry.version)||'')));
        if(generation!==fetchGeneration.current)return;
        setItems(cached);setLoading(false);hasDisplayed.current=true;
      }
    }
    try {
      const {data,error:listError}=await client.storage.from(BUCKET).list(`${userId}/${kind}`,{
        limit:300,sortBy:{column:'created_at',order:'desc'}
      });
      if(generation!==fetchGeneration.current)return;
      if(listError)throw listError;
      const rows:ProfileLibraryRow[]=(data||[]).filter(row=>row.id&&row.name&&!/__(?:thumb\.webp|poster\.jpg)$/.test(row.name)).slice(0,100).map(row=>({
        path:`${userId}/${kind}/${row.name}`,createdAt:row.created_at||'',version:row.updated_at||row.created_at||''
      }));
      // Sign only missing bytes; cached originals/sidecars never need a token.
      const cached=new Map<string,string>();
      for(const entry of rows){
        for(const candidate of [entry.path,profileThumbnailPath(entry.path,kind)].filter((x):x is string=>!!x)){
          const local=await resolveCachedProfileFile(viewerId,candidate,candidate===entry.path?entry.version:undefined);if(local)cached.set(candidate,local);
        }
      }
      if(generation!==fetchGeneration.current)return;
      const missing=rows.filter(entry=>!cached.has(entry.path));
      // One signed-URL batch instead of an individual request per file.
      const signed=new Map<string,string>();
      if(rows.length){
        const batch=missing.length?await client.storage.from(BUCKET).createSignedUrls(missing.map(x=>x.path),3600):{data:[],error:null};
        if(generation!==fetchGeneration.current)return;
        for(const entry of batch.data||[])if(entry.path&&entry.signedUrl)signed.set(entry.path,playbackUrl(entry.signedUrl));
        // Optional previews are signed separately so missing legacy sidecars cannot break originals.
        const previewPaths=rows.map(x=>profileThumbnailPath(x.path,kind)).filter((x):x is string=>!!x&&!cached.has(x));
        if(previewPaths.length)try{
          const previews=await client.storage.from(BUCKET).createSignedUrls(previewPaths,3600);
          for(const entry of previews.data||[])if(entry.path&&entry.signedUrl)signed.set(entry.path,playbackUrl(entry.signedUrl));
        }catch{/* Old media without preview stays usable. */}
        // Best-effort compatibility fallback for storage gateways without bulk signing.
        if(batch.error||signed.size===0){
          await Promise.all(missing.map(async entry=>{
            try{const {data}=await client.storage.from(BUCKET).createSignedUrl(entry.path,3600);
              if(data?.signedUrl)signed.set(entry.path,playbackUrl(data.signedUrl));
            }catch{/* Cached file is still available. */}
          }));
        }
      }
      if(generation!==fetchGeneration.current)return;
      const fresh=await Promise.all(rows.map(async entry=>makeItem(entry,cached.get(entry.path)||signed.get(entry.path)||'',cached.get(profileThumbnailPath(entry.path,kind)||entry.path)||signed.get(profileThumbnailPath(entry.path,kind)||'')||'')));
      if(generation!==fetchGeneration.current)return;
      setItems(fresh);setLoading(false);hasDisplayed.current=true;
      await writeProfileLibrary(viewerId,userId,kind,rows).catch(()=>{});
      // Do not treat the 100-item page limit as proof that older items were deleted.
      if(previous&&rows.length<100){
        const current=new Set(rows.map(x=>x.path));
        for(const deleted of previous.filter(x=>!current.has(x.path))){
          void retireCachedProfileFile(viewerId,deleted.path);
        }
      }
      // Limited background warmup, low priority. The global cache already has
      // a three-request worker pool and enforces the user's storage limit.
      const connection=(navigator as Navigator&{connection?:{saveData?:boolean;effectiveType?:string}}).connection;
      if(!connection?.saveData&&connection?.effectiveType!=='2g'){
        const count=kind==='photos'?12:kind==='music'?3:2;
        for(const entry of rows.slice(0,count)){
          const url=signed.get(entry.path);
          // Original bytes are requested only when the user opens/plays the file.
          const thumbnail=profileThumbnailPath(entry.path,kind);
          if(thumbnail&&signed.get(thumbnail))void prefetchCachedMedia(signed.get(thumbnail)!,viewerId);
        }
      }
    }catch(err){
      if(generation===fetchGeneration.current){
        setLoading(false);
        setError((hasDisplayed.current?'Не удалось обновить медиатеку, показана локальная копия: ':'Не удалось открыть медиатеку: ')+(err instanceof Error?err.message:String(err)));
      }
    }
  },[client,userId,viewerId,kind]);

  useEffect(()=>{
    void load();
    const visible=()=>{if(document.visibilityState==='visible')void load(true);};
    document.addEventListener('visibilitychange',visible);
    return()=>{fetchGeneration.current++;document.removeEventListener('visibilitychange',visible);};
  },[load]);

  async function upload(files: File[]) {
    if (!isOwner || busy || !files.length) return;
    if (files.length > 12) { setError('За один раз можно загрузить до 12 файлов.'); return; }
    setError(''); setNotice(''); setBusy(true);
    let completed = 0;
    try {
      for (const file of files) {
        if (!validFile(file, kind)) throw new Error(`Неподдерживаемый формат или размер: ${file.name}. Максимум ${bytesLabel(MAX_SIZE)}.`);
        const ext = extension(file.name);
        const path = `${directory}/${Date.now()}-${crypto.randomUUID()}__${encodeName(file.name)}.${ext}`;
        const contentType = kind === 'music' && ext === 'webm' ? 'audio/webm' : MIME[ext] || file.type || 'application/octet-stream';
        setUploadProgress(0);
        if (file.size <= 6 * 1024 * 1024) {
          const { error: uploadError } = await client.storage.from(BUCKET).upload(path, file, {
            contentType, upsert: false,
          });
          if (uploadError) throw uploadError;
        } else {
          const { data: { session } } = await client.auth.getSession();
          if (!session) throw new Error('Сессия завершена. Войдите снова.');
          const root = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
          const proxy = window.location.hostname === 'connect-chat.duckdns.org';
          const endpoint = proxy
            ? `${window.location.origin}/supabase-storage/storage/v1/upload/resumable`
            : `${root.replace('.supabase.co', '.storage.supabase.co')}/storage/v1/upload/resumable`;
          await new Promise<void>((resolve, reject) => {
            const request = new tus.Upload(file, {
              endpoint,
              retryDelays: [0, 3000, 5000, 10000, 20000],
              headers: { authorization: `Bearer ${session.access_token}`, 'x-upsert': 'false' },
              uploadDataDuringCreation: true,
              removeFingerprintOnSuccess: true,
              metadata: { bucketName: BUCKET, objectName: path, contentType },
              chunkSize: 6 * 1024 * 1024,
              onError: reject, onSuccess: () => resolve(),
              onProgress: (done, total) => setUploadProgress(Math.round(done / total * 100)),
            });
            request.start();
          });
        }
        await cacheUploadedProfileFile(viewerId,path,file);
        if(kind!=='music'){
          try{
            const thumbPath=profileThumbnailPath(path,kind);
            const blob=thumbPath?await createProfileThumbnail(file,kind):null;
            if(thumbPath&&blob){
              const type=kind==='photos'?'image/webp':'image/jpeg';
              const result=await client.storage.from(BUCKET).upload(thumbPath,blob,{contentType:type,upsert:false});
              if(!result.error){
                await cacheUploadedProfileFile(viewerId,thumbPath,new File([blob],thumbPath.split('/').pop()||'preview',{type}));
              }
            }
          }catch{/* A preview is optional: never roll back an uploaded original. */}
        }
        completed++;
      }
      setNotice(completed === 1 ? 'Файл добавлен.' : `Загружено файлов: ${completed}.`);
    } catch (e) {
      setError((e instanceof Error ? e.message : String(e)) + (completed ? ` · Успешно загружено: ${completed}` : ''));
    } finally {
      setBusy(false); setUploadProgress(null); await load(true);
    }
  }

  async function remove(item: MediaItem) {
    if (!isOwner || busy || !window.confirm(`Удалить «${item.name}» из своей медиатеки?`)) return;
    setBusy(true); setError('');
    try {
      const previewPath=profileThumbnailPath(item.path,kind);
      const bucket=client.storage.from(BUCKET);
      const { error: removeError } = await bucket.remove([item.path]);
      if(!removeError&&previewPath)void bucket.remove([previewPath]).catch(()=>{});
      if (removeError) throw removeError;
      if (preview?.path === item.path) setPreview(null);
      fetchGeneration.current++;
      setItems(prev=>prev.filter(row=>row.path!==item.path));
      await removeProfileLibraryItem(viewerId,userId,kind,item.path).catch(()=>{});
      await retireCachedProfileFile(viewerId,item.path);
       if(previewPath)await retireCachedProfileFile(viewerId,previewPath);
      setNotice('Файл удалён.');
    } catch (e) { setError('Не удалось удалить: ' + (e instanceof Error ? e.message : String(e))); }
    finally { setBusy(false); await load(true); }
  }

  async function makeAvatar(item: MediaItem) {
    if (!isOwner || busy || !['image/jpeg', 'image/png', 'image/webp'].includes(item.mime)) return;
    setBusy(true); setError('');
    try {
      const { data, error: downloadError } = await client.storage.from(BUCKET).download(item.path);
      if (downloadError || !data) throw downloadError || new Error('Не удалось прочитать фотографию');
      onAvatar(new File([data], item.name, { type: item.mime }));
    } catch (e) { setError('Не удалось открыть редактор аватара: ' + (e instanceof Error ? e.message : String(e))); }
    finally { setBusy(false); }
  }

  async function savePreview(item:MediaItem){
    try{
      const {data,error}=await client.storage.from(BUCKET).download(item.path);
      if(error||!data)throw error||new Error('Файл недоступен');
      const file=new File([data],item.name,{type:item.mime});
      if(navigator.share&&navigator.canShare?.({files:[file]})){
        try{await navigator.share({files:[file],title:item.name});return;}
        catch(e){if((e as Error).name==='AbortError')return;}
      }
      const url=URL.createObjectURL(file),link=document.createElement('a');
      link.href=url;link.download=item.name;document.body.appendChild(link);link.click();link.remove();
      window.setTimeout(()=>URL.revokeObjectURL(url),60_000);
    }catch(e){setError('Не удалось сохранить файл: '+(e instanceof Error?e.message:String(e)));}
  }

  return <>
    <header className="profile-top"><button type="button" className="icon-btn" onClick={onBack} aria-label="Вернуться в мой профиль"><ConnectInterfaceIcon name="back" size={25}/></button><strong>{heading}</strong></header>
    <div className="connect-profile-media-page">
      <div className="connect-profile-media-toolbar">
        <div><strong>{heading}</strong><small>{isOwner ? 'Медиатека профиля' : 'Медиа пользователя'} · {items.length} файлов</small></div>
        {isOwner && <><button type="button" disabled={busy} onClick={() => inputRef.current?.click()}>+ Добавить</button>
        <input ref={inputRef} type="file" accept={ACCEPT[kind]} multiple hidden onChange={e => {
          const files = Array.from(e.currentTarget.files || []);
          e.currentTarget.value = '';
          void upload(files);
        }}/></>}
      </div>
      {busy && <div className="connect-profile-media-info" role="status">Загрузка или обработка файла…{uploadProgress !== null ? ` ${uploadProgress}%` : ''}</div>}
      {error && <div className="connect-profile-media-error" role="alert">{error}</div>}
      {notice && <div className="connect-profile-media-info" role="status">{notice}</div>}
      {loading && items.length===0 ? <div className="connect-profile-media-empty">Загружаем медиатеку…</div> : items.length === 0 ? <div className="connect-profile-media-empty">{isOwner ? <>Здесь пока пусто. Нажми «Добавить», чтобы загрузить {kind === 'photos' ? 'фотографии' : kind === 'videos' ? 'видео' : 'музыку'}.</> : 'Пользователь ещё ничего не добавил.'}</div> : <>
        {kind === 'photos' && <div className="connect-profile-photo-grid">{items.map(item => <article key={item.path} className="connect-profile-media-item">
          <button type="button" className="connect-profile-photo-thumb" onClick={() => {void openPreview(item);}} aria-label={`Открыть ${item.name}`}>{item.url ? <img loading="lazy" src={item.previewUrl||item.url} alt={item.name} onError={e=>{if(item.url&&e.currentTarget.src!==item.url)e.currentTarget.src=item.url;}}/> : <span aria-hidden="true" style={{fontSize:26}}>▧</span>}</button>
          <div className="connect-profile-media-item-caption" title={item.name}>{item.name}</div>
          {isOwner && <div className="connect-profile-media-item-actions"><button type="button" disabled={busy || !['image/jpeg','image/png','image/webp'].includes(item.mime)} onClick={() => void makeAvatar(item)}>На аватар</button><button type="button" disabled={busy} onClick={() => void remove(item)}>Удалить</button></div>}
        </article>)}</div>}
        {kind === 'videos' && <div className="connect-profile-video-list">{items.map(item => <article key={item.path} className="connect-profile-media-item">
          <button type="button" className="connect-profile-video-thumb" onClick={()=>{void openPreview(item);}} aria-label={`Просмотреть ${item.name}`}>{item.previewUrl&&<img loading="lazy" src={item.previewUrl} alt="" onError={e=>{e.currentTarget.style.visibility="hidden";}}/>}<span aria-hidden="true">▶</span></button>
          <div className="connect-profile-media-item-info"><strong title={item.name}>{item.name}</strong>{isOwner && <button type="button" disabled={busy} onClick={() => void remove(item)}>Удалить</button>}</div>
        </article>)}</div>}
        {kind === 'music' && <ConnectMusicLibrary client={client} ownerId={userId} items={items} isOwner={isOwner} busy={busy} onRemove={song => { const item=items.find(x=>x.path===song.path); if(item) void remove(item); }}/>}
      </>}
      <p className="connect-profile-media-hint">{isOwner ? 'Медиа доступны другим участникам Connect при просмотре твоего профиля. Максимум 100 МБ на файл.' : 'Медиа этого пользователя доступны для просмотра и прослушивания только участникам Connect.'}</p>
    </div>
    {preview && <ConnectGalleryViewer
      items={items.map(item=>({path:item.path,name:item.name,url:item.url,kind:kind==='videos'?'video' as const:'image' as const}))}
      currentPath={preview.path}
      onClose={()=>setPreview(null)}
      onStep={navigatePreview}
      onSave={item=>{const original=items.find(row=>row.path===item.path);if(original)void savePreview(original);}}
      onFetch={async item=>{
        const {data,error}=await client.storage.from(BUCKET).download(item.path);
        if(error||!data)throw error||new Error('Файл недоступен');
        return data;
      }}
      onAvatar={isOwner&&kind==='photos'&&['image/jpeg','image/png','image/webp'].includes(preview.mime)?item=>{
        const original=items.find(row=>row.path===item.path);
        if(original){setPreview(null);void makeAvatar(original);}
      }:undefined}
    />}
  </>;
}