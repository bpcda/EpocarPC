import { useEffect,useRef,useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { mediaContext,memberMedia,mediaUrl,type MemberMedia } from "@/lib/shooting-media";
const origin="https://foto.epocarpc.com";
function Photo({photo}:{photo:MemberMedia}) {
 const ref=useRef<HTMLElement>(null);
 const [visible,setVisible]=useState(false),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const [large,setLarge]=useState<string>();
 useEffect(()=>{
  if(!ref.current)return;
  if(!("IntersectionObserver" in window)){setVisible(true);return;}
  const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){setVisible(true);observer.disconnect();}},{rootMargin:"150px"});
  observer.observe(ref.current);return ()=>observer.disconnect();
 },[]);
 const thumb=useQuery({queryKey:["my-shooting-media-thumb",photo.id],queryFn:()=>mediaUrl(origin,photo.id,"thumb"),enabled:visible,retry:false,gcTime:0,staleTime:45_000});
 async function open(download:boolean) {
  setBusy(true);setError("");
  try {
   const url=await mediaUrl(origin,photo.id,download?"full":"preview");
   if(download){const a=document.createElement("a");a.href=url;a.rel="noreferrer";a.click();}
   else setLarge(url);
  }catch{setError("Foto non disponibile. Verifica la sessione e la scadenza, poi riprova.");}finally{setBusy(false);}
 }
 return <article ref={ref} className="min-w-0 space-y-3 border p-4">
  <h3 className="break-all font-semibold">{photo.filename}</h3>
  <p className="text-sm">Shooting del {new Date(photo.day+"T12:00:00").toLocaleDateString("it-IT")} · scaricabile fino al {new Date(photo.expires_at).toLocaleString("it-IT",{timeZone:"Europe/Rome"})}</p>
  {(large||thumb.data)&&<img src={large??thumb.data} alt="La tua foto dello shooting" referrerPolicy="no-referrer" className="max-h-80 w-full object-contain" onError={()=>setError("Anteprima scaduta o non disponibile. Premi Apri foto per riprovare.")}/>}
  <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy} onClick={()=>void open(false)}>Apri foto</Button><Button disabled={busy} onClick={()=>void open(true)}>Scarica JPEG a piena risoluzione</Button></div>
  {(error||thumb.isError)&&<p role="alert" className="text-sm">{error||"Anteprima non disponibile. Premi Apri foto per riprovare."}</p>}
 </article>;
}
export default function ShootingMemberMedia({owner}:{owner:string}) {
 const photos=useQuery({queryKey:["my-shooting-media",owner],queryFn:memberMedia,retry:false,gcTime:0});
 const permissions=useQuery({queryKey:["shooting-media-context",owner],queryFn:mediaContext,retry:false,gcTime:0});
 const [now,setNow]=useState(Date.now);
 useEffect(()=>{
  const next=Math.min(...(photos.data??[]).map(p=>Date.parse(p.expires_at)).filter(value=>value>now));
  if(!Number.isFinite(next))return;
  const timer=setTimeout(()=>setNow(Date.now()),Math.max(1,Math.min(2147483647,next-Date.now()+1)));
  return ()=>clearTimeout(timer);
 },[photos.data,now]);
 const visible=photos.data?.filter(p=>Date.parse(p.expires_at)>now)??[];
 if(!visible.length&&!photos.isError&&!permissions.data?.days.length)return null;
 return <section aria-label="Foto dal nuovo archivio" className="space-y-4">
  {permissions.data?.days.length>0&&<Link className="inline-block underline" to="/shooting/foto">Gestisci le foto degli shooting assegnati</Link>}
  {photos.isError&&<p role="alert">Nuove consegne non disponibili. <button className="underline" onClick={()=>void photos.refetch()}>Riprova</button></p>}
  {visible.length>0&&<><h2 className="font-headline text-3xl">Le tue foto a piena risoluzione</h2><div className="grid gap-4 sm:grid-cols-2">{visible.map(photo=><Photo key={photo.id} photo={photo}/>)}</div></>}
 </section>;
}
