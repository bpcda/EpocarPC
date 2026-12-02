import { useEffect,useRef,useState } from "react";
import { useInfiniteQuery,useQuery,useQueryClient } from "@tanstack/react-query";
import { ImagePlus,RefreshCw,UploadCloud } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Dialog,DialogContent,DialogDescription,DialogTitle } from "@/components/ui/dialog";
import { fileSize,mediaApi,mediaCommand,mediaContext,mediaError,mediaState,mediaUrl,mediaWorkspace,uploadMedia,mediaRpc,
 type MediaFile,type MediaRecipient,type MediaFilters } from "@/lib/shooting-media";
import { z } from "zod";

const control="block w-full min-w-0 border border-input bg-background p-2";
const date=(value:string)=>new Date(value).toLocaleDateString("it-IT");
type QueueItem={file:File;progress:number;status:"waiting"|"uploading"|"done"|"error";error?:string};
function Thumbnail({photo,origin}:{photo:MediaFile;origin:string}) {
 const ref=useRef<HTMLDivElement>(null);
 const [visible,setVisible]=useState(false);
 const [failed,setFailed]=useState(false);
 useEffect(()=>{
  if(!ref.current)return;
  if(!("IntersectionObserver" in window)){setVisible(true);return;}
  const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){setVisible(true);observer.disconnect();}},{rootMargin:"200px"});
  observer.observe(ref.current);return ()=>observer.disconnect();
 },[]);
 const available=photo.state==="ready"&&Date.parse(photo.expires_at)>Date.now();
 const image=useQuery({queryKey:["shooting-thumb",photo.id,photo.revision],enabled:visible&&available,queryFn:()=>mediaUrl(origin,photo.id,"thumb"),retry:false,staleTime:45_000,gcTime:0});
 return <div ref={ref} className="flex aspect-[4/3] items-center justify-center overflow-hidden bg-muted">
  {photo.gallery_id&&!available?<img src={origin+"/public/"+photo.gallery_id+"/thumb"} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-contain"/>:
   image.data&&!failed?<img src={image.data} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-contain" onError={()=>setFailed(true)}/>:
   <div className="p-3 text-center text-sm text-muted-foreground"><ImagePlus className="mx-auto mb-2 h-7 w-7" aria-hidden="true"/>
    {image.isError||failed?<button className="underline" onClick={()=>{setFailed(false);void image.refetch();}}>Riprova anteprima</button>:available?"Anteprima":"In attesa della foto"}
   </div>}
 </div>;
}
function PhotoDetails({photo,origin,admin,recipients,onClose,onRefresh}:{photo:MediaFile;origin:string;admin:boolean;recipients:MediaRecipient[];onClose:()=>void;onRefresh:()=>Promise<unknown>}) {
 const [loaded,setLoaded]=useState(false),[verified,setVerified]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const active=Date.parse(photo.expires_at)>Date.now()&&photo.state==="ready";
 const preview=useQuery({queryKey:["shooting-preview",photo.id,photo.revision],queryFn:()=>mediaUrl(origin,photo.id,"preview"),enabled:active,retry:false,gcTime:0});
 const eligible=photo.recipients.length>0&&photo.recipients.every(id=>recipients.some(r=>r.id===id&&r.gallery_permission));
 async function action(publish:boolean) {
  setBusy(true);setMessage("");
  try{
   await mediaApi(origin,publish?"/v1/publish":"/v1/withdraw",{id:photo.id,...(publish?{verified:true}:{})});
   await onRefresh();onClose();
  }catch(error){setMessage(error instanceof Error?error.message:mediaError(error));}finally{setBusy(false);}
 }
 async function download(){
  setBusy(true);
  try{const href=await mediaUrl(origin,photo.id,"full");const a=document.createElement("a");a.href=href;a.rel="noreferrer";a.click();}
  catch(error){setMessage(error instanceof Error?error.message:mediaError(error));}finally{setBusy(false);}
 }
 return <Dialog open onOpenChange={open=>{if(!open&&!busy)onClose();}}><DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-3xl overflow-y-auto">
  <DialogTitle className="break-all pr-7">{photo.filename}</DialogTitle>
  <DialogDescription>{mediaState(photo)} · {photo.width} × {photo.height} pixel</DialogDescription>
  {preview.data?<img src={preview.data} alt="Scatto selezionato" className="max-h-[50dvh] w-full object-contain" referrerPolicy="no-referrer" onLoad={()=>setLoaded(true)} onError={()=>{setLoaded(false);setMessage("Anteprima non disponibile. Riprova.");}}/>:
   photo.gallery_id?<img src={origin+"/public/"+photo.gallery_id+"/full"} alt="Scatto pubblicato" className="max-h-[50dvh] w-full object-contain" referrerPolicy="no-referrer"/>:
   <p>{preview.isError?"Anteprima non disponibile.":"Foto non ancora disponibile."}</p>}
  {preview.isError&&<Button variant="outline" onClick={()=>void preview.refetch()}>Riprova anteprima</Button>}
  <ul className="space-y-1 text-sm">{photo.recipients.map(id=>{const r=recipients.find(x=>x.id===id);return <li key={id}>{r?r.name+" · "+r.brand+" "+r.model:"Partecipante"} · {r?.gallery_permission?"Gallery consentita":"Solo privato"}</li>;})}</ul>
  <p className="text-sm">{photo.delivered_at?"Download privato fino al ":"Da consegnare entro il "}{date(photo.expires_at)}</p>
  {active&&<Button variant="outline" disabled={busy} onClick={download}>Scarica JPEG a piena risoluzione</Button>}
  {admin&&photo.gallery_id?<Button variant="destructive" disabled={busy} onClick={()=>void action(false)}>Ritira dalla Gallery</Button>:
   admin&&active&&photo.delivered_at&&eligible?<div className="space-y-3 border-t pt-3">
    <label className="flex items-start gap-2"><input type="checkbox" className="mt-1 h-4 w-4 shrink-0" disabled={!loaded||busy} checked={verified} onChange={e=>setVerified(e.target.checked)}/>
    <span>Ho verificato questo scatto: autorizzazioni di tutte le persone riconoscibili, responsabili dei minori e targhe visibili.</span></label>
    <Button disabled={!loaded||!verified||busy} onClick={()=>void action(true)}>Pubblica in Gallery</Button>
   </div>:admin&&photo.delivered_at&&!eligible?<p className="text-sm">Solo consegna privata: mancano autorizzazioni per la Gallery.</p>:null}
  {message&&<p role="alert">{message}</p>}
 </DialogContent></Dialog>;
}
export default function ShootingPhotoManager({initialDay=""}:{initialDay?:string}) {
 const {user}=useAuth();
 const cache=useQueryClient();
 const context=useQuery({queryKey:["shooting-media-context",user?.id],queryFn:mediaContext,enabled:!!user,retry:false,gcTime:0});
 const ctx=context.data;
 const [day,setDay]=useState(initialDay),[search,setSearch]=useState(""),[querySearch,setQuerySearch]=useState("");
 const [filterOpen,setFilterOpen]=useState(false);
 const [state,setState]=useState(""),[slotFilter,setSlotFilter]=useState(""),[recipientFilter,setRecipientFilter]=useState("");
 const [selected,setSelected]=useState<string[]>([]),[assigning,setAssigning]=useState(false),[slot,setSlot]=useState(""),[recipients,setRecipients]=useState<string[]>([]);
 const [inspect,setInspect]=useState<string>(),[queue,setQueue]=useState<QueueItem[]>([]),[uploading,setUploading]=useState(false),[busy,setBusy]=useState(false);
 const [message,setMessage]=useState(""),[email,setEmail]=useState("");
 const [plates,setPlates]=useState<Record<string,string>>({});
 const abort=useRef<AbortController>();
 const input=useRef<HTMLInputElement>(null);
 useEffect(()=>()=>abort.current?.abort(),[]);
 useEffect(()=>{const timer=setTimeout(()=>setQuerySearch(search.trim()),300);return ()=>clearTimeout(timer);},[search]);
 useEffect(()=>{if(ctx&&!ctx.days.includes(day)){const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome"}).format(new Date());setDay(ctx.days.find(value=>value<=today)??ctx.days[ctx.days.length-1]??"");}},[ctx,day]);
 const filters:MediaFilters={search:querySearch,state,slot:slotFilter,recipient:recipientFilter};
 const query=useInfiniteQuery({queryKey:["shooting-media-workspace",user?.id,day,filters],initialPageParam:undefined as string|undefined,
  enabled:!!ctx&&ctx.days.includes(day),queryFn:({pageParam})=>mediaWorkspace(day,filters,pageParam),
  getNextPageParam:page=>page.files.length===100?page.files[page.files.length-1].id:undefined,retry:false,gcTime:0,
  refetchInterval:query=>query.state.data?.pages.some(page=>page.files.some(f=>f.state==="processing"))?30_000:false});
 const first=query.data?.pages[0],photos=query.data?.pages.flatMap(page=>page.files)??[];
 const allRecipients=first?.recipients??[],slots=first?.slots??[];
 const picked=photos.filter(photo=>selected.includes(photo.id));
 const detail=photos.find(photo=>photo.id===inspect);
 const ready=(photo:MediaFile)=>photo.state==="ready"&&Date.parse(photo.expires_at)>Date.now();
 const canSelect=(photo:MediaFile)=>photo.state!=="processing"&&(!photo.delivered_at||ctx?.admin===true);
 const refresh=async()=>{await Promise.all([query.refetch(),context.refetch()]);};
 function changeDay(value:string){if(uploading||busy)return;setDay(value);setPlates({});setSelected([]);setInspect(undefined);setSlotFilter("");setRecipientFilter("");setMessage("");}
 function resetSelection(){setSelected([]);}
 async function addFiles(files:FileList|File[]){
  if(!ctx?.settings.enabled||uploading||busy)return;
  const items=Array.from(files).map(file=>({file,progress:0,status:"waiting" as const}));
  if(!items.length)return;
  setQueue(items);setUploading(true);setMessage("");
  const controller=new AbortController();abort.current=controller;
  const batch=crypto.randomUUID(),uploadDay=day;let next=0;
  const update=(index:number,patch:Partial<QueueItem>)=>setQueue(current=>current.map((item,i)=>i===index?{...item,...patch}:item));
  const worker=async()=>{while(next<items.length&&!controller.signal.aborted){
   const index=next++;update(index,{status:"uploading"});
   try{await uploadMedia(ctx.settings.origin,uploadDay,batch,items[index].file,progress=>update(index,{progress}),controller.signal,ctx.settings.max_file_bytes);update(index,{status:"done"});}
   catch(error){update(index,{status:"error",error:controller.signal.aborted?"Interrotto: puoi riprendere riselezionando il file.":error instanceof Error?error.message:mediaError(error)});}
  }};
  try{await Promise.all([worker(),worker()]);}
  finally{if(controller.signal.aborted)setQueue(current=>current.map(item=>item.status==="waiting"?{...item,status:"error",error:"Non caricato: riseleziona il file per riprendere."}:item));setUploading(false);abort.current=undefined;if(input.current)input.current.value="";await refresh();}
 }
 async function batchAction(kind:"assign"|"deliver"|"delete"){
  if(!picked.length||busy)return;
  if(kind==="delete"&&!window.confirm("Eliminare definitivamente "+picked.length+" foto? I destinatari perderanno l’accesso. L’operazione non può essere annullata."))return;
  if(kind==="deliver"&&!window.confirm("Consegnare "+picked.length+" foto ai destinatari indicati? Da ora avranno 30 giorni per scaricarle."))return;
  setBusy(true);setMessage("");let success=0;const failures:string[]=[];
  for(const photo of picked){
   try{await mediaCommand(kind==="assign"?"shooting_media_assign":kind==="delete"?"shooting_media_delete":"shooting_media_deliver",
    kind==="assign"?{p_id:photo.id,p_revision:photo.revision,p_slot:slot,p_requests:recipients}:{p_id:photo.id,p_revision:photo.revision});success++;}
   catch(error){failures.push(photo.filename+": "+(error instanceof Error?error.message:mediaError(error)));}
  }
  setMessage(success+" foto "+(kind==="assign"?"assegnate":kind==="delete"?"eliminate. Lo spazio sarà liberato dopo la pulizia automatica":"consegnate")+(failures.length?". "+failures.join(" · "):"."));
  if(!failures.length){setSelected([]);setAssigning(false);}
  await refresh();setBusy(false);
 }
 async function plate(request:string){
  try{const value=await mediaRpc("shooting_media_plate",{p_request:request},z.string().nullable());setPlates(current=>({...current,[request]:value??"Non disponibile"}));}
  catch(error){setMessage(error instanceof Error?error.message:mediaError(error));}
 }
 async function grant(allow:boolean,id?:string){
  setBusy(true);setMessage("");
  try{
   const target=id??await mediaRpc("shooting_media_find_user",{p_email:email},z.string().uuid());
   await mediaCommand("shooting_media_grant",{p_user:target,p_day:day,p_allow:allow});
   setEmail("");setMessage(allow?"Fotografo abilitato alla serata.":"Accesso del fotografo revocato.");await refresh();
  }catch(error){setMessage(error instanceof Error?error.message:mediaError(error));}finally{setBusy(false);}
 }
 if(context.isPending)return <p role="status">Apertura area fotografica…</p>;
 if(context.isError)return <div className="space-y-3 border p-5"><p role="alert">Area fotografica non disponibile. Verifica l’attivazione del nuovo archivio o riprova.</p><Button variant="outline" onClick={()=>void context.refetch()}>Riprova</Button></div>;
 if(!ctx?.days.length)return <p className="border p-5">Non hai serate fotografiche assegnate. Contatta un amministratore.</p>;
 const occupancy=ctx.settings.quota_bytes?Math.round(ctx.settings.reserved_bytes/ctx.settings.quota_bytes*100):0;
 return <section aria-label="Area fotografica shooting" className={"space-y-5 "+(selected.length?"pb-32":"")}>
  <div className="flex flex-wrap items-end justify-between gap-3">
   <div><h2 className="font-headline text-3xl">Foto dello shooting</h2><p className="text-sm text-muted-foreground">Carica, assegna e consegna le foto per gruppi.</p></div>
   <div className="flex flex-wrap items-end gap-2">
    <label className="text-sm">Serata<select className={control} disabled={uploading||busy} value={day} onChange={e=>changeDay(e.target.value)}>{ctx.days.map(value=><option key={value} value={value}>{date(value+"T12:00:00")}</option>)}</select></label>
    <Button variant="outline" disabled={busy||uploading||query.isFetching} onClick={()=>void refresh()}><RefreshCw className="mr-2 h-4 w-4" aria-hidden="true"/>Aggiorna</Button>
   </div>
  </div>
  <div className="border bg-card p-4 text-sm">
   <p>{ctx.settings.quota_bytes?"Spazio impegnato: "+fileSize(ctx.settings.reserved_bytes)+" su "+fileSize(ctx.settings.quota_bytes)+" ("+occupancy+"%).":"Archivio in preparazione."}</p>
   {occupancy>=70&&<p role="status" className="mt-1 font-semibold">Spazio oltre la soglia di attenzione: verifica i prossimi caricamenti.</p>}
   {!ctx.settings.enabled&&<p className="mt-1">I nuovi caricamenti saranno abilitati dopo la verifica dello spazio disponibile. Le consegne esistenti restano disponibili.</p>}
  </div>
  <div className="border-2 border-dashed bg-card p-5 text-center" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();void addFiles(e.dataTransfer.files);}}>
   <UploadCloud className="mx-auto mb-2 h-8 w-8 text-primary" aria-hidden="true"/>
   <p className="font-semibold">Aggiungi tutte le foto della serata</p><p className="mb-3 text-sm text-muted-foreground">JPEG, PNG e WebP · massimo {fileSize(ctx.settings.max_file_bytes)} per file · RAW esclusi</p>
   <input ref={input} id="shooting-media-input" type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={!ctx.settings.enabled||uploading||busy||!day} className="sr-only" onChange={e=>{if(e.target.files)void addFiles(e.target.files);}} aria-label="Scegli le foto della serata"/>
   <Button disabled={!ctx.settings.enabled||uploading||busy||!day} onClick={()=>input.current?.click()}>Scegli le foto</Button>
   <p className="mt-2 text-xs">Puoi anche trascinarle qui. Riselezionando un file interrotto riprendi il caricamento senza duplicarlo.</p>
  </div>
  {queue.length>0&&<div className="space-y-2 border p-4" aria-label="Avanzamento caricamenti">
   <div className="flex flex-wrap items-center justify-between gap-2"><p role="status">{queue.filter(item=>item.status==="done").length} di {queue.length} file caricati</p>
    {uploading?<Button variant="outline" onClick={()=>abort.current?.abort()}>Interrompi caricamento</Button>:<Button variant="ghost" onClick={()=>setQueue([])}>Chiudi riepilogo</Button>}</div>
   <progress className="w-full" max={100} value={queue.reduce((sum,item)=>sum+item.progress,0)/queue.length} aria-label="Avanzamento complessivo"/>
   <ul className="max-h-48 space-y-2 overflow-y-auto text-sm">{queue.map((item,index)=><li className="break-all" key={index}><span className="font-medium">{item.file.name}</span> · {item.status==="done"?"Caricata":item.status==="error"?item.error:item.status==="uploading"?item.progress+"%":"In attesa"}</li>)}</ul>
  </div>}
  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
   <label className="text-sm">Nome del file<input className={control} type="search" value={search} onChange={e=>{setSearch(e.target.value);resetSelection();}}/></label>
   <Button className="sm:hidden" variant="outline" aria-expanded={filterOpen} onClick={()=>setFilterOpen(value=>!value)}>Filtri {state||slotFilter||recipientFilter?"attivi":""}</Button>
   <div className={filterOpen?"contents":"hidden sm:contents"}>
   <label className="text-sm">Stato<select className={control} value={state} onChange={e=>{setState(e.target.value);resetSelection();}}>
    <option value="">Tutti</option>{[["unassigned","Da assegnare"],["assigned","Assegnata"],["delivered","Consegnata"],["published","Pubblicata"],["processing","Caricamento / elaborazione"],["error","Errore"]].map(([value,label])=><option value={value} key={value}>{label}</option>)}
   </select></label>
   <label className="text-sm">Slot<select className={control} value={slotFilter} onChange={e=>{setSlotFilter(e.target.value);resetSelection();}}><option value="">Tutti gli slot</option>{slots.map(s=><option key={s.id} value={s.id}>{s.starts.slice(0,5)}</option>)}</select></label>
   <label className="text-sm">Partecipante o veicolo<select className={control} value={recipientFilter} onChange={e=>{setRecipientFilter(e.target.value);resetSelection();}}><option value="">Tutti</option>{allRecipients.map(r=><option key={r.id} value={r.id}>{r.name} · {r.brand} {r.model}</option>)}</select></label></div>
  </div>
  {query.isPending?<p role="status">Caricamento foto…</p>:query.isError?<p role="alert">Foto non disponibili. Usa “Aggiorna” per riprovare.</p>:<>
   <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><p>{first?.total??0} foto nella serata · {photos.length} mostrate con questi filtri</p>
    <Button variant="ghost" disabled={busy} onClick={()=>setSelected(selected.length?[]:photos.filter(canSelect).map(p=>p.id))}>{selected.length?"Deseleziona tutte":"Seleziona le foto mostrate"}</Button></div>
   {!photos.length&&<p className="border border-dashed p-8 text-center text-muted-foreground">Nessuna foto con questi filtri.</p>}
   <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">{photos.map(photo=><article key={photo.id} className={"min-w-0 overflow-hidden border bg-card "+(selected.includes(photo.id)?"ring-2 ring-primary":"")}>
    <Thumbnail photo={photo} origin={ctx.settings.origin}/>
    <div className="space-y-2 p-3">
     <label className="flex items-start gap-2"><input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={selected.includes(photo.id)} disabled={busy||!canSelect(photo)} aria-label={"Seleziona "+photo.filename}
      onChange={e=>setSelected(current=>e.target.checked?[...current,photo.id]:current.filter(id=>id!==photo.id))}/><span className="min-w-0 break-all text-sm font-semibold">{photo.filename}</span></label>
     <p className="text-xs font-semibold">{mediaState(photo)}</p>
     {photo.slot_id&&<p className="text-xs">Slot {slots.find(s=>s.id===photo.slot_id)?.starts.slice(0,5)}</p>}
     <p className="break-words text-xs">{photo.recipients.map(id=>{const r=allRecipients.find(r=>r.id===id);return r?r.name+" · "+r.brand+" "+r.model:"Partecipante";}).join("; ")}</p>
     <p className="text-xs text-muted-foreground">{photo.delivered_at?"Scaricabile fino al ":"Da consegnare entro il "}{date(photo.expires_at)}</p>
     {photo.state==="error"&&<p className="text-xs">{photo.error_code==="quota_exceeded"?"Risorse insufficienti: contatta un amministratore.":photo.error_code==="processing_failed"?"Elaborazione interrotta: riseleziona il file per riprovare.":"Verifica il file e riselezionalo per riprovare."}</p>}
     {(ready(photo)||photo.gallery_id)&&<Button size="sm" variant="outline" className="w-full" onClick={()=>setInspect(photo.id)}>Apri foto</Button>}
    </div>
   </article>)}</div>
   {query.hasNextPage&&<Button variant="outline" disabled={query.isFetchingNextPage} onClick={()=>void query.fetchNextPage()}>Carica altre foto</Button>}
  </>}
  {selected.length>0&&<div className="fixed bottom-2 left-1/2 z-40 flex w-[calc(100%-1rem)] max-w-6xl -translate-x-1/2 flex-wrap items-center gap-2 border bg-background p-3 shadow-lg" aria-label="Azioni sulle foto selezionate">
   <strong className="mr-auto text-sm">{selected.length} foto selezionate</strong>
   <Button variant="outline" disabled={busy||uploading||picked.some(p=>!ready(p))} onClick={()=>{setSlot(picked[0]?.slot_id??"");setRecipients([]);setPlates({});setMessage("");setAssigning(true);}}>Assegna le foto selezionate</Button>
   <Button disabled={busy||uploading||picked.some(p=>!ready(p)||!p.slot_id||!p.recipients.length||!!p.delivered_at)} onClick={()=>void batchAction("deliver")}>Consegna</Button>
   <Button variant="destructive" disabled={busy||uploading||picked.some(p=>!!p.gallery_id||(!ctx.admin&&!!p.delivered_at))} onClick={()=>void batchAction("delete")}>Elimina foto selezionate</Button>
   {picked.some(p=>!!p.gallery_id)&&<p className="w-full text-xs">Per eliminare foto pubblicate, ritirale prima dalla Gallery tramite “Apri foto”.</p>}
  </div>}
  {message&&<p className="whitespace-pre-wrap break-words border-l-4 border-primary bg-card p-3 text-sm" role="status">{message}</p>}
  {ctx.admin&&day&&<details className="space-y-3 border p-4"><summary className="cursor-pointer font-semibold">Accesso dei fotografi alla serata</summary>
   <p className="text-sm">Staff e amministratori hanno già accesso. Abilita un fotografo con un account del sito e un’email verificata.</p>
   <form className="flex flex-wrap items-end gap-2" onSubmit={e=>{e.preventDefault();void grant(true);}}><label className="min-w-0 flex-1 text-sm">Email del fotografo<input type="email" required maxLength={254} className={control} value={email} onChange={e=>setEmail(e.target.value)}/></label><Button disabled={busy||!email}>Abilita alla serata</Button></form>
   <p className="break-all text-sm">Pagina da comunicare al fotografo: <a className="underline" href="/shooting/foto">epocarpc.com/shooting/foto</a></p>
   <ul className="space-y-2 text-sm">{first?.grants.map(g=><li className="flex flex-wrap items-center justify-between gap-2" key={g.id}><span className="break-all">{g.email}</span><Button variant="outline" size="sm" disabled={busy} onClick={()=>void grant(false,g.id)}>Revoca accesso</Button></li>)}</ul>
  </details>}
  <Dialog open={assigning} onOpenChange={open=>{if(!busy)setAssigning(open);}}><DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] overflow-y-auto">
   <DialogTitle>Assegna {selected.length} foto</DialogTitle><DialogDescription>Le foto saranno consegnate soltanto dopo “Consegna”. Le correzioni di foto già consegnate revocano l’accesso ai precedenti destinatari.</DialogDescription>
   <label>Slot<select aria-label="Slot" className={control} value={slot} disabled={busy} onChange={e=>{setSlot(e.target.value);setRecipients([]);}}><option value="">Scegli uno slot</option>{slots.map(s=><option key={s.id} value={s.id}>{s.starts.slice(0,5)}</option>)}</select></label>
   <fieldset disabled={busy} className="space-y-2"><legend className="mb-2 font-semibold">Destinatari delle foto selezionate</legend>
    {allRecipients.filter(r=>r.slot_id===slot).map(r=><div key={r.id} className="space-y-2 border p-3"><label className="flex items-start gap-2"><input className="mt-1 h-4 w-4 shrink-0" type="checkbox" disabled={r.manual} checked={recipients.includes(r.id)} onChange={e=>setRecipients(current=>e.target.checked?[...current,r.id]:current.filter(id=>id!==r.id))}/>
     <span className="text-sm">{r.name} · {r.brand} {r.model}<small className="block">{r.manual?"Prenotazione manuale: consegna direttamente al partecipante.":r.gallery_permission?"Gallery consentita":"Solo consegna privata"}</small></span></label>{!r.manual&&(plates[r.id]?<p className="text-sm" role="status">Targa: {plates[r.id]}</p>:<Button type="button" size="sm" variant="outline" onClick={()=>void plate(r.id)}>Mostra targa</Button>)}</div>)}
   </fieldset>
   <p className="text-sm">{selected.length} foto · {recipients.length} destinatari</p>
   {message&&<p role="alert" className="break-words text-sm">{message}</p>}
   <Button disabled={busy||!slot||!recipients.length} onClick={()=>void batchAction("assign")}>{busy?"Salvataggio…":"Salva assegnazione"}</Button>
  </DialogContent></Dialog>
  {detail&&<PhotoDetails key={detail.id+":"+detail.revision} photo={detail} origin={ctx.settings.origin} admin={ctx.admin} recipients={allRecipients} onClose={()=>setInspect(undefined)} onRefresh={refresh}/>}
 </section>;
}
