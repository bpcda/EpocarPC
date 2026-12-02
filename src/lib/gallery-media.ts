export interface PublicGalleryImage { image_url: string; thumbnail_url?: string | null }
export function galleryPreview(image: PublicGalleryImage) {
  if (image.thumbnail_url) {
    try {
      const original = new URL(image.image_url), thumb = new URL(image.thumbnail_url);
      if (thumb.protocol === "https:" && thumb.origin === original.origin && !thumb.username && !thumb.password && !thumb.search && !thumb.hash && (thumb.pathname.startsWith("/storage/v1/object/public/gallery/") || (thumb.origin === "https://foto.epocarpc.com" && /^\/public\/[0-9a-f-]{36}\/full$/.test(original.pathname) && thumb.pathname === original.pathname.replace(/\/full$/, "/thumb")))) return thumb.href;
    } catch { /* legacy image */ }
  }
  return image.image_url;
}
export async function galleryThumbnail(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1,600 / Math.max(bitmap.width,bitmap.height));
    const canvas = document.createElement("canvas");canvas.width = Math.max(1,Math.round(bitmap.width*scale));canvas.height = Math.max(1,Math.round(bitmap.height*scale));
    const context = canvas.getContext("2d");if (!context) throw new Error("Anteprima non disponibile");
    context.drawImage(bitmap,0,0,canvas.width,canvas.height);
    return await new Promise<Blob>((resolve,reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Anteprima non disponibile")),"image/webp",0.78));
  } finally {bitmap.close();}
}
