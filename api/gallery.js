import { createHash } from "node:crypto";
export default async function handler(req,res) {
  if (!["GET","HEAD"].includes(req.method)) {res.setHeader("Allow","GET, HEAD");return res.status(405).end();}
  const from = Number(req.query.from ?? 0), to = Number(req.query.to ?? from + 19);
  if (!Number.isSafeInteger(from) || from < 0 || !Number.isSafeInteger(to) || to < from || to-from > 199) return res.status(400).end("Intervallo non valido");
  try {
    const host = process.env.VITE_SUPABASE_URL, key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    if (!host || !key) throw new Error("not_configured");
    const url = new URL("/rest/v1/gallery_images",host);
    url.searchParams.set("select","id,image_url,thumbnail_url,alt_text,sort_order");url.searchParams.set("order","sort_order.asc,id.asc");
    url.searchParams.set("offset",String(from));url.searchParams.set("limit",String(to-from+1));
    const load = () => fetch(url,{headers:{apikey:key},signal:AbortSignal.timeout(8000)});
    let result = await load();
    if (!result.ok) {
      const error = await result.json().catch(()=>null);
      if (["42703","PGRST204"].includes(error?.code)) {url.searchParams.set("select","id,image_url,alt_text,sort_order");result = await load();}
    }
    if (!result.ok) throw new Error("unavailable");
    const data = await result.json();
    if (!Array.isArray(data)) throw new Error("invalid_data");
    const images = data.map(row => {
      if (!row || typeof row.id !== "string" || typeof row.image_url !== "string" || (row.alt_text != null && typeof row.alt_text !== "string") || (row.thumbnail_url != null && typeof row.thumbnail_url !== "string") || !Number.isFinite(row.sort_order)) throw new Error("invalid_data");
      let thumbnail_url=null;
      try {
        const thumb=new URL(row.thumbnail_url),original=new URL(row.image_url);
        if(thumb.protocol==="https:"&&thumb.origin===original.origin&&!thumb.username&&!thumb.password&&!thumb.search&&!thumb.hash&&(thumb.pathname.startsWith("/storage/v1/object/public/gallery/")||(thumb.origin==="https://foto.epocarpc.com"&&/^\/public\/[0-9a-f-]{36}\/full$/.test(original.pathname)&&thumb.pathname===original.pathname.replace(/\/full$/,"/thumb"))))thumbnail_url=thumb.href;
      }catch{/* legacy original */}
      return {id:row.id,image_url:row.image_url,thumbnail_url,alt_text:row.alt_text??null,sort_order:row.sort_order};
    });
    const body = JSON.stringify({images,from,to}), etag = '"' + createHash("sha256").update(body).digest("hex") + '"';
    res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","public, max-age=60, s-maxage=300");res.setHeader("ETag",etag);
    if (req.headers["if-none-match"] === etag) return res.status(304).end();
    return res.status(200).end(req.method === "HEAD" ? undefined : body);
  } catch {res.setHeader("Cache-Control","no-store");return res.status(503).end("Gallery temporaneamente non disponibile");}
}
