import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
const db: SupabaseClient = supabase;
const id=z.string().uuid();
const settings=z.object({enabled:z.boolean(),origin:z.string().url(),quota_bytes:z.number().nonnegative(),max_file_bytes:z.number().positive(),reserved_bytes:z.number().nonnegative()});
export const mediaContextSchema=z.object({admin:z.boolean(),settings,days:z.array(z.string())});
export type MediaContext=z.infer<typeof mediaContextSchema>;
export const mediaFileSchema=z.object({
 id,batch_id:id,filename:z.string(),input_bytes:z.number(),state:z.enum(["uploading","processing","ready","error","archived"]),revision:z.number().int(),
 created_at:z.string(),uploaded_at:z.string().nullable(),delivered_at:z.string().nullable(),expires_at:z.string(),slot_id:id.nullable(),recipients:z.array(id),
 width:z.number().nullable(),height:z.number().nullable(),error_code:z.string().nullable(),gallery_id:id.nullable(),
});
export type MediaFile=z.infer<typeof mediaFileSchema>;
const recipient=z.object({id,slot_id:id,name:z.string(),brand:z.string(),model:z.string(),manual:z.boolean(),image_permission:z.boolean(),gallery_permission:z.boolean()});
export type MediaRecipient=z.infer<typeof recipient>;
const workspaceSchema=z.object({total:z.number(),files:z.array(mediaFileSchema),slots:z.array(z.object({id,starts:z.string(),duration_minutes:z.number()})),
 recipients:z.array(recipient),grants:z.array(z.object({id,email:z.string()}))});
export type MediaWorkspace=z.infer<typeof workspaceSchema>;
export interface MediaFilters {search:string;state:string;slot:string;recipient:string}
const messages:Record<string,string>={
 authentication_required:"La sessione è scaduta. Accedi di nuovo: le foto già caricate sono conservate.",
 forbidden:"Non hai accesso a questa serata.",admin_required:"Questa operazione è riservata agli amministratori.",
 uploads_disabled:"L’archivio non è ancora abilitato ai nuovi caricamenti.",quota_exceeded:"Spazio insufficiente per questo caricamento. Contatta un amministratore.",
 revision_conflict:"Questa foto è stata modificata da un altro operatore. Aggiorna e riprova.",
 invalid_file:"File non valido o oltre i limiti dell’archivio.",invalid_request:"Controlla i dati inseriti.",
 publication_denied:"Pubblicazione non consentita. Controlla scadenza, destinatari e autorizzazioni.",
 invalid_recipients:"I destinatari non sono più confermati nello slot scelto. Aggiorna l’elenco.",
 withdraw_first:"Ritira prima la foto dalla gallery per correggerne i destinatari.",
 not_ready:"La foto non è pronta o è scaduta.",verified_user_required:"Non risulta un account con email verificata per questo indirizzo.",
 retry_later:"Attendi qualche istante e riprova.",incomplete_upload:"Caricamento incompleto. Riseleziona il file e riprova.",
};
export function mediaError(value:unknown) {
 const text=value instanceof Error?value.message:typeof value==="object"&&value!==null&&"message" in value?String(value.message):"";
 return messages[Object.keys(messages).find(code=>text.includes(code))??""]??"Operazione non riuscita. Il lavoro salvato è conservato: aggiorna e riprova.";
}
export async function mediaRpc<T>(name:string,args:Record<string,unknown>,schema:z.ZodType<T>):Promise<T> {
 const result=await db.rpc(name,args);
 if(result.error)throw new Error(mediaError(result.error));
 return schema.parse(result.data);
}
export const mediaContext=()=>mediaRpc("shooting_media_context",{},mediaContextSchema);
export const mediaWorkspace=(day:string,filters:MediaFilters,after?:string)=>mediaRpc("shooting_media_workspace",{
 p_day:day,p_after:after??null,p_limit:100,p_search:filters.search,p_filter:filters.state,p_slot:filters.slot||null,p_recipient:filters.recipient||null,
},workspaceSchema);
export async function mediaCommand(name:string,args:Record<string,unknown>) {
 const result=await db.rpc(name,args);
 if(result.error)throw new Error(mediaError(result.error));
}
export function mediaOrigin(origin:string) {
 const url=new URL(origin);
 if(url.origin!=="https://foto.epocarpc.com"||url.href!==url.origin+"/")throw new Error("Archivio non disponibile.");
 return url.origin;
}
export async function mediaApi(origin:string,path:string,body:Record<string,unknown>,signal?:AbortSignal) {
 const {data}=await supabase.auth.getSession();
 if(!data.session)throw new Error(messages.authentication_required);
 const response=await fetch(mediaOrigin(origin)+path,{method:"POST",headers:{Authorization:"Bearer "+data.session.access_token,"Content-Type":"application/json"},
  body:JSON.stringify(body),cache:"no-store",signal});
 const result=await response.json().catch(()=>null);
 if(!response.ok)throw new Error(mediaError(new Error(result?.error??"temporarily_unavailable")));
 return result;
}
export async function mediaUrl(origin:string,photo:string,variant:"full"|"preview"|"thumb") {
 const result=z.object({url:z.string().url(),expires_in:z.number().positive()}).parse(await mediaApi(origin,"/v1/access",{id:photo,variant}));
 const url=new URL(result.url);
 if(url.protocol!=="https:"||url.username||url.password||url.hash)throw new Error("Collegamento non disponibile.");
 return result.url;
}
export function mediaState(photo:MediaFile) {
 return photo.gallery_id?"Pubblicata":Date.parse(photo.expires_at)<=Date.now()?"Scaduta":photo.state==="error"?"Errore":
 photo.state==="uploading"?"Caricamento incompleto":photo.state==="processing"?"Elaborazione":photo.delivered_at?"Consegnata":photo.slot_id?"Assegnata":"Da assegnare";
}
export const fileSize=(bytes:number)=>new Intl.NumberFormat("it-IT",{maximumFractionDigits:1}).format(bytes/1024/1024)+" MB";

export async function uploadMedia(origin:string,day:string,batch:string,file:File,onProgress:(value:number)=>void,signal:AbortSignal,maxFileBytes:number) {
 if(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size===0||file.size>maxFileBytes)throw new Error(messages.invalid_file);
 const buffer=await file.arrayBuffer();
 if(signal.aborted)throw new DOMException("Aborted","AbortError");
 const digest=await crypto.subtle.digest("SHA-256",buffer);
 const sha256=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,"0")).join("");
 const start=z.object({id,state:z.string(),parts:z.array(z.number().int()),part_size:z.number().int().positive()}).parse(
  await mediaApi(origin,"/v1/upload/start",{day,batch,filename:file.name,bytes:file.size,mime:file.type,sha256},signal));
 if(start.state!=="uploading"){onProgress(100);return start.id;}
 const count=Math.ceil(file.size/start.part_size);
 for(let part=1;part<=count;part++) {
  if(!start.parts.includes(part)) {
   const signed=z.object({url:z.string().url(),content_type:z.enum(["image/jpeg","image/png","image/webp","application/octet-stream"])}).parse(await mediaApi(origin,"/v1/upload/part",{id:start.id,part},signal));
   const target=new URL(signed.url);
   if(target.protocol!=="https:"||target.username||target.password)throw new Error("Collegamento non disponibile.");
   const chunk=file.slice((part-1)*start.part_size,part*start.part_size,file.type);
   const response=await fetch(target,{method:"PUT",body:chunk,headers:{"Content-Type":signed.content_type},signal,referrerPolicy:"no-referrer"});
   if(!response.ok)throw new Error("Caricamento interrotto. Riseleziona il file per riprendere.");
  }
  onProgress(Math.round(part/count*95));
 }
 await mediaApi(origin,"/v1/upload/finish",{id:start.id},signal);
 onProgress(100);return start.id;
}
export const memberMediaSchema=z.array(z.object({id,day:z.string(),filename:z.string(),expires_at:z.string()}));
export type MemberMedia=z.infer<typeof memberMediaSchema>[number];
export async function memberMedia() {
 const all:MemberMedia[]=[];let after:string|undefined;
 for(;;){
  const result=await db.rpc("my_shooting_media",{p_after:after??null});
  if(result.error?.code==="PGRST202") return [];
  if(result.error)throw new Error(mediaError(result.error));
  const page=memberMediaSchema.parse(result.data);
  all.push(...page);if(page.length<100)break;after=page[page.length-1].id;
 }
 return all;
}
