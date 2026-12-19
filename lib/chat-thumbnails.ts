/** Small chat previews generated before sending. Originals stay private. */
// Legacy storage key shared by existing Android/PWA readers and cleanup.
// The response Content-Type, not this key suffix, declares the image format.
export const photoPreviewPath=(path:string)=>path+'__thumb.webp';
export function supportsPhotoPreview(path:string):boolean{
  return /__img_\d{1,5}x\d{1,5}$/.test(path);
}
export async function makePhotoPreview(file:File):Promise<Blob|null>{
  if(!file.type.startsWith('image/')||file.type==='image/gif'||file.size>100*1024*1024)return null;
  const src=URL.createObjectURL(file);
  try{
    const image=await new Promise<HTMLImageElement>((resolve,reject)=>{
      const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(new Error('Cannot decode image'));
      img.src=src;
    });
    const width=image.naturalWidth,height=image.naturalHeight;
    if(!width||!height||width>100000||height>100000)return null;
    const scale=Math.min(1,480/width,480/height);
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
    const context=canvas.getContext('2d');if(!context)return null;
    context.drawImage(image,0,0,canvas.width,canvas.height);
    const encode=(format:string)=>new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,format,.78)).catch(()=>null);
    const valid=(blob:Blob|null,mime:string):blob is Blob=>!!blob&&blob.size>0&&blob.type===mime;
    const webp=await encode('image/webp');
    if(valid(webp,'image/webp'))return webp;
    // Some browsers can decode WebP but export PNG instead of encoding WebP.
    // JPEG stays light for photos; PNG preserves transparency for other sources.
    if(file.type==='image/jpeg'){
      const jpeg=await encode('image/jpeg');
      if(valid(jpeg,'image/jpeg')||valid(jpeg,'image/png'))return jpeg;
    }
    if(valid(webp,'image/png'))return webp;
    const png=await encode('image/png');
    return valid(png,'image/png')?png:null;
  }catch{return null;}finally{URL.revokeObjectURL(src);}
}
