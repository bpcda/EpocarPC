import http from "node:http";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { ObjectStore,CHUNK } from "./storage.mjs";
import { preflight } from "./preflight.mjs";
import { prepareImage,publicImage } from "./images.mjs";

const uuid=z.string().uuid();
const upload=z.object({day:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),batch:uuid,filename:z.string().min(1).max(200).regex(/^[^/\\\x00-\x1f]+$/),
 bytes:z.number().int().positive().max(104857600),sha256:z.string().regex(/^[a-f0-9]{64}$/),mime:z.enum(["image/jpeg","image/png","image/webp"])});
const identified=z.object({id:uuid});
const fail=code=>Object.assign(new Error(code),{safeCode:code});
export async function rpc(client,name,args) {
 const result=await client.rpc(name,args);
 if(result.error) {
  const codes=["forbidden","uploads_disabled","quota_exceeded","invalid_file","revision_conflict","publication_denied","not_ready","expired","admin_required"];
  throw fail(codes.find(code=>result.error.message?.includes(code))??"operation_failed");
 }
 return result.data;
}
async function body(req){
 let size=0;const chunks=[];
 for await(const part of req){size+=part.length;if(size>65536)throw fail("invalid_request");chunks.push(part);}
 try{return JSON.parse(Buffer.concat(chunks).toString());}catch{throw fail("invalid_request");}
}
export async function createMediaService(env,{store:providedStore,service:providedService,userClient:providedUserClient,check:providedCheck}={}) {
 if(!providedService&&env.SUPABASE_URL!=="https://cgbaunizlqqhctiiogok.supabase.co")throw fail("wrong_project");
 const store=providedStore??new ObjectStore(env);
 const request=(input,init={})=>fetch(input,{...init,signal:init.signal?AbortSignal.any([init.signal,AbortSignal.timeout(30000)]):AbortSignal.timeout(30000)});
 const service=providedService??createClient(env.SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:request}});
 const userClient=providedUserClient??(token=>createClient(env.SUPABASE_URL,env.SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:request,headers:{Authorization:"Bearer "+token}}}));
 const check=providedCheck??((reserved)=>preflight(env,reserved));
 const origin=env.SITE_ORIGIN??"https://epocarpc.com";
 const mediaOrigin=env.MEDIA_PUBLIC_ORIGIN??"https://foto.epocarpc.com";
 if(!/^https:\/\/[a-z0-9.-]+$/.test(mediaOrigin))throw fail("invalid_origin");
 const call=(action,data={})=>rpc(service,"shooting_media_service",{p_action:action,p_data:data});
 const usage=await call("usage");
 const capacity=await check(usage?.reserved_bytes??0);
 await store.headBucket();
 await call("configure",{enabled:capacity.enabled,quota_bytes:capacity.quota_bytes,max_file_bytes:Number(env.MEDIA_MAX_FILE_BYTES??26214400),
  origin:mediaOrigin,verified_at:capacity.capacity_verified?env.MEDIA_CAPACITY_VERIFIED_AT:null,backup_verified_at:capacity.backup_verified?env.MEDIA_BACKUP_VERIFIED_AT:null});
 let working=false,stopped=false,imagingBusy=false;
 const counters=new Map();
 async function room() {
  const current=await check();
  if(!capacity.enabled||!current.capacity_verified||current.disk_free_bytes<current.min_free_bytes)throw fail("uploads_disabled");
  return current;
 }
 async function authenticate(req){
  const token=req.headers.authorization?.match(/^Bearer ([A-Za-z0-9._-]{20,8192})$/)?.[1];
  if(!token)throw fail("authentication_required");
  const {data,error}=await service.auth.getUser(token);
  if(error||!data?.user)throw fail("authentication_required");
  return {actor:data.user.id,client:userClient(token)};
 }
 async function activeUpload(actor,id){
  return call("session",{actor,id});
 }
 async function start(actor,data){
  const current=await room();
  if(data.bytes*4+8388608>current.disk_free_bytes-current.min_free_bytes)throw fail("quota_exceeded");
  let f=await call("reserve",{...data,actor,free_bytes:current.disk_free_bytes,min_free_bytes:current.min_free_bytes});
  if(f.state!=="uploading")return {id:f.id,state:f.state,parts:[],part_size:CHUNK};
  let parts=[];
  if(f.input_bytes>CHUNK) {
   if(f.upload_id) {
    try{parts=await store.parts(f.id,f.upload_id);}catch(e){
     if(e.name!=="NoSuchUpload")throw e;
     const existing=await store.head("incoming/"+f.id).catch(()=>null);
     if(existing?.ContentLength===f.input_bytes){await call("uploaded",{actor,id:f.id});wake();return {id:f.id,state:"processing",parts:[],part_size:CHUNK};}
     const next=await store.begin(f.id,f.mime);
     const saved=await call("session",{actor,id:f.id,upload_id:next,previous_upload_id:f.upload_id});
     if(saved.upload_id!==next)await store.abort(f.id,next);
     f=saved;
    }
   } else {
    const next=await store.begin(f.id,f.mime);
    const saved=await call("session",{actor,id:f.id,upload_id:next});
    if(saved.upload_id!==next)await store.abort(f.id,next);
    f=saved;
   }
  }
  return {id:f.id,state:f.state,parts:parts.map(p=>p.PartNumber),part_size:CHUNK};
 }
 async function finish(actor,id) {
  const f=await activeUpload(actor,id);
  if(f.upload_id) {
   try {
    const parts=await store.parts(id,f.upload_id);
    const count=Math.ceil(f.input_bytes/CHUNK);
    if(parts.length!==count||parts.some((p,i)=>p.PartNumber!==i+1||p.Size!==Math.min(CHUNK,f.input_bytes-i*CHUNK)))throw fail("incomplete_upload");
    await store.complete(id,f.upload_id,parts);
   }catch(e){if(e.name!=="NoSuchUpload")throw e;}
  }
  const object=await store.head("incoming/"+id);
  if(object.ContentLength!==f.input_bytes)throw fail("invalid_file");
  await call("uploaded",{actor,id});wake();
  return {id,state:"processing"};
 }
 async function processOne(f) {
  const resources=await check();
  if(resources.memory_available_bytes<Number(env.MEDIA_MAX_PIXELS??40000000)*8+64*1024**2)throw fail("quota_exceeded");
  await store.removePrefix("private/"+f.id+"/");
  const input=await store.read("incoming/"+f.id,f.input_bytes);
  if(input.length!==f.input_bytes)throw fail("invalid_file");
  const image=await prepareImage(input,{sha256:f.sha256,mime:f.mime,maxPixels:Number(env.MEDIA_MAX_PIXELS??40000000)});
  const bytes=image.full.length+image.preview.length+image.thumb.length;
  // PNG/WebP may expand: reserve their measured output before writing it to storage.
  if(bytes+f.input_bytes+8388608>f.reserved_bytes)await call("resize_reservation",{id:f.id,lease:f.lease,bytes:bytes+f.input_bytes+8388608});
  const current=await check();
  if(current.disk_free_bytes<bytes+current.min_free_bytes||current.memory_available_bytes<128*1024**2)throw fail("quota_exceeded");
  const outputs={};
  // Separate immutable processing attempts: an expired worker can never overwrite the winning result.
  for(const name of ["full","preview","thumb"]) {
   const key="private/"+f.id+"/"+f.lease+"/"+name+(name==="full"?".jpg":".webp");
   await store.put(key,image[name],name==="full"?"image/jpeg":"image/webp");
   outputs[name]={key,bytes:image[name].length};
  }
  await call("processed",{id:f.id,lease:f.lease,outputs,bytes,width:image.width,height:image.height});
 }
 async function run(){
  if(working||stopped)return;
  working=true;
  try {
   for(;;){
    if(stopped||imagingBusy)break;
    imagingBusy=true;
    try {
     const f=await call("claim");if(!f)break;
     try{await processOne(f);}catch(error){
      const code=["quota_exceeded","hash_mismatch","invalid_image"].includes(error?.safeCode??error?.message)?error.safeCode??error.message:"processing_failed";
      await call("failed",{id:f.id,lease:f.lease,error_code:code}).catch(()=>{});
      console.error("photo_processing_failed");
     }
    }finally{imagingBusy=false;}
   }
  }catch{console.error("photo_queue_unavailable");}finally{working=false;}
 }
 function wake(){void run();}
 async function cleanup(){
  const batch=await call("cleanup");
  for(const source of batch.sources??[]) {
   await store.removePrefix("incoming/"+source.id);
   await call("source_purged",{id:source.id});
  }
  for(const item of batch.publications) {
   await store.removePrefix("public/"+item.id+"/");
   await call("publication_deleted",{id:item.id});
  }
  for(const item of batch.files){
   if(item.lease_until&&Date.parse(item.lease_until)>Date.now())continue;
   await store.abort(item.id,item.upload_id);
   await store.removePrefix("incoming/"+item.id);
   await store.removePrefix("private/"+item.id+"/");
   await call("purged",{id:item.id});
  }
 }
 async function publish(client,id,verified) {
  if(imagingBusy)throw fail("retry_later");
  imagingBusy=true;
  try {
  const pub=await rpc(client,"shooting_media_publication_begin",{p_id:id,p_verified:verified});
  const access=await rpc(client,"shooting_media_access",{p_id:id,p_variant:"full"});
  const full=await store.read(access.key,Number(env.MEDIA_MAX_FILE_BYTES??26214400)*4+8388608);
  const jpeg=await publicImage(full,Number(env.MEDIA_MAX_PIXELS??40000000));
  const thumb=await (await import("sharp")).default(full,{limitInputPixels:Number(env.MEDIA_MAX_PIXELS??40000000),failOn:"warning"}).timeout({seconds:120}).rotate().resize(600,600,{fit:"inside",withoutEnlargement:true}).webp({quality:76}).toBuffer();
  if(jpeg.length+thumb.length>8388608)throw fail("quota_exceeded");
  await store.put("public/"+pub+"/full.jpg",jpeg,"image/jpeg");
  await store.put("public/"+pub+"/thumb.webp",thumb,"image/webp");
  await call("publication",{id:pub});
  return {id:pub};
  }finally{imagingBusy=false;wake();}
 }
 const handler=async(req,res)=>{
  res.setHeader("X-Content-Type-Options","nosniff");
  res.setHeader("Referrer-Policy","no-referrer");
  res.setHeader("Cache-Control","private, no-store");
  if(req.headers.origin===origin){res.setHeader("Access-Control-Allow-Origin",origin);res.setHeader("Vary","Origin");}
  const send=(status,value)=>{res.statusCode=status;res.setHeader("Content-Type","application/json");res.end(JSON.stringify(value));};
  try {
   const url=new URL(req.url,"http://internal");
   if(url.pathname==="/"&&req.method==="GET"){res.statusCode=302;res.setHeader("Location",origin+"/shooting/foto");res.end();return;}
   if(req.method==="OPTIONS"){res.setHeader("Access-Control-Allow-Methods","GET, POST, OPTIONS");res.setHeader("Access-Control-Allow-Headers","authorization, content-type");res.statusCode=204;res.end();return;}
   if(url.pathname==="/health"&&req.method==="GET"){send(200,{ready:true,uploads_enabled:capacity.enabled});return;}
   const publicMatch=url.pathname.match(/^\/public\/([0-9a-f-]{36})\/(full|thumb)$/);
   if(publicMatch&&["GET","HEAD"].includes(req.method)) {
    const id=uuid.parse(publicMatch[1]),variant=publicMatch[2];
    const record=await call("public",{id,variant});
    if(!record){send(404,{error:"not_available"});return;}
    const image=await store.stream(record.key);
    res.setHeader("Content-Type",variant==="thumb"?"image/webp":"image/jpeg");
    res.setHeader("Cache-Control","public, max-age=60");
    if(image.ContentLength!=null)res.setHeader("Content-Length",image.ContentLength);
    if(req.method==="HEAD"){image.Body.destroy();res.end();return;}
    await pipeline(image.Body,res);return;
   }
   if(req.method!=="POST"){send(404,{error:"not_found"});return;}
   // Bound unauthenticated Auth calls and the map itself, even behind a shared reverse proxy.
   const ip=req.socket.remoteAddress??"unknown",now=Date.now();
   if(counters.size>4096)counters.clear();
   const counter=counters.get(ip);
   const count=counter&&counter.at>now-60000?counter.count+1:1;
   counters.set(ip,{at:counter&&counter.at>now-60000?counter.at:now,count});
   if(count>600){send(429,{error:"retry_later"});return;}
   if(req.headers.origin&&req.headers.origin!==origin)throw fail("forbidden");
   const auth=await authenticate(req);
   const data=await body(req);
   let result;
   switch(url.pathname) {
    case "/v1/upload/start": result=await start(auth.actor,upload.parse(data));break;
    case "/v1/upload/part": {
     await room();
     const {id,part}=identified.extend({part:z.number().int().min(1).max(10000)}).parse(data);
     const f=await activeUpload(auth.actor,id);
     if(part>Math.ceil(f.input_bytes/CHUNK))throw fail("invalid_request");
     result={url:await store.signUpload(id,f.input_bytes,f.mime,f.upload_id,part),content_type:f.upload_id?"application/octet-stream":f.mime};break;
    }
    case "/v1/upload/finish": {
     const {id}=identified.parse(data);
     // A lost completion response may already have advanced the row.
     const current=await call("upload_status",{actor:auth.actor,id});
     result=current.state==="uploading"?await finish(auth.actor,id):{id,state:current.state};break;
    }
    case "/v1/access": {
     const {id,variant}=identified.extend({variant:z.enum(["full","preview","thumb"])}).parse(data);
     const record=await rpc(auth.client,"shooting_media_access",{p_id:id,p_variant:variant});
     const seconds=Math.min(60,Math.floor((Date.parse(record.expires_at)-Date.now())/1000));
     if(seconds<1)throw fail("expired");
     result={url:await store.signRead(record.key,seconds,variant==="full"?id:undefined),expires_in:seconds};break;
    }
    case "/v1/publish": {
     const {id,verified}=identified.extend({verified:z.literal(true)}).parse(data);result=await publish(auth.client,id,verified);break;
    }
    case "/v1/withdraw": {
     const {id}=identified.parse(data);
     await rpc(auth.client,"shooting_media_withdraw",{p_id:id});
     // Database withdrawal blocks public access immediately; physical deletion is retried by maintenance.
     await cleanup().catch(()=>console.error("photo_cleanup_pending"));result={ok:true};break;
    }
    default:send(404,{error:"not_found"});return;
   }
   send(200,result);
  }catch(error){
   if(res.headersSent){res.destroy();return;}
   const code=error instanceof z.ZodError?"invalid_request":error?.safeCode??"temporarily_unavailable";
   send(code==="authentication_required"?401:["forbidden","admin_required"].includes(code)?403:code==="temporarily_unavailable"?503:409,{error:code});
  }
 };
 return {handler,run,cleanup,stop(){stopped=true;}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const app=await createMediaService(process.env);
  const server=http.createServer({maxHeaderSize:16384},app.handler);
  server.requestTimeout=30000;server.headersTimeout=15000;
  server.listen(Number(process.env.PORT??8080),"0.0.0.0");
  void app.run();
  const recovery=setInterval(()=>void app.run(),5*60*1000);
  const maintenance=setInterval(()=>void app.cleanup().catch(()=>console.error("photo_cleanup_failed")),60*60*1000);
  for(const signal of ["SIGTERM","SIGINT"])process.on(signal,()=>{clearInterval(recovery);clearInterval(maintenance);app.stop();server.close();});
 }catch{console.error("media_startup_failed");process.exitCode=1;}
}
