import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { Readable } from "node:stream";
import { createMediaService } from "../server.mjs";
import { preflight } from "../preflight.mjs";
import { tmpdir } from "node:os";
const ID="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
async function fixture(t,{enabled=true,claimPause=false}={}){
 const calls=[],signed=[];let release;
 const claimPromise=claimPause?new Promise(resolve=>{release=resolve;}):null;
 const store={headBucket:async()=>{},signUpload:async(...args)=>{signed.push(args);return "https://s3-foto.epocarpc.com/signed";},
  signRead:async(key,ttl)=>{signed.push([key,ttl]);return "https://s3-foto.epocarpc.com/download";},
  stream:async()=>({Body:Readable.from(Buffer.from("image")),ContentLength:5}),head:async()=>({ContentLength:100}),parts:async()=>[],
  abort:async()=>{},removePrefix:async()=>{}};
 const row={id:ID,day:"2026-12-03",state:"uploading",input_bytes:100,mime:"image/jpeg",upload_id:null};
 const client={rpc:async(name,args)=>{
  calls.push([name,args]);
  if(name==="shooting_media_access")return {data:{key:"private/full.jpg",expires_at:new Date(Date.now()+30000).toISOString()}};
  if(name==="shooting_media_withdraw")return {data:null};
  return {data:ID};
 }};
 const service={auth:{getUser:async token=>token.startsWith("valid")?{data:{user:{id:ID}}}:{error:{message:"secret"}}},rpc:async(name,args)=>{
  calls.push([name,args]);
  if(args.p_action==="public")return {data:args.p_data.id===ID?{key:"public/image.jpg"}:null};
  if(args.p_action==="cleanup")return {data:{files:[],publications:[]}};
  if(args.p_action==="claim")return {data:claimPause?await claimPromise:null};
  return {data:row};
 }};
 const app=await createMediaService({MEDIA_PUBLIC_ORIGIN:"https://foto.epocarpc.com",MEDIA_CAPACITY_VERIFIED_AT:new Date().toISOString(),MEDIA_BACKUP_VERIFIED_AT:new Date().toISOString()},
  {store,service,userClient:()=>client,check:async()=>({enabled,capacity_verified:true,backup_verified:true,quota_bytes:1e9,disk_free_bytes:2e9,min_free_bytes:1e6})});
 const server=http.createServer(app.handler);await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 t.after(()=>{app.stop();server.closeAllConnections();server.close();});
 const endpoint="http://127.0.0.1:"+server.address().port;
 const request=(path,body,token="valid"+"a".repeat(30),origin="https://epocarpc.com")=>fetch(endpoint+path,{method:"POST",headers:{authorization:"Bearer "+token,"Content-Type":"application/json",Origin:origin},body:JSON.stringify(body)});
 return {endpoint,request,calls,signed,row,run:app.run,release:()=>release?.(null)};
}
test("rejects missing sessions, foreign origins, invalid payloads without leaking service errors",async t=>{
 const f=await fixture(t);
 assert.equal((await f.request("/v1/access",{id:ID,variant:"full"},"bad")).status,401);
 const foreign=await f.request("/v1/access",{id:ID,variant:"full"},undefined,"https://other.invalid");assert.equal(foreign.status,403);
 assert.equal((await f.request("/v1/upload/part",{id:"bad",part:1})).status,409);
 assert.equal(f.signed.length,0);
});
test("download signatures never outlive the private delivery deadline",async t=>{
 const f=await fixture(t);const response=await f.request("/v1/access",{id:ID,variant:"full"});
 assert.equal(response.status,200);assert.ok(f.signed[0][1]<=30);assert.ok(f.signed[0][1]>0);
});
test("upload reservation is bound to the Auth user and cannot run before preflight",async t=>{
 const f=await fixture(t,{enabled:false});
 const result=await f.request("/v1/upload/start",{day:"2026-12-03",batch:ID,filename:"photo.jpg",bytes:100,sha256:"a".repeat(64),mime:"image/jpeg",actor:"forged"});
 assert.equal(result.status,409);assert.ok(!f.calls.some(([,args])=>args.p_action==="reserve"));
});
test("part signing bounds and completion are enforced on the server",async t=>{
 const f=await fixture(t);
 assert.equal((await f.request("/v1/upload/part",{id:ID,part:2})).status,409);
 assert.equal((await f.request("/v1/upload/part",{id:ID,part:1})).status,200);
 assert.equal(f.signed[0][1],100);
 assert.equal((await f.request("/v1/upload/finish",{id:ID})).status,200);
 assert.ok(f.calls.some(([,args])=>args.p_action==="uploaded"));
});
test("public images are resolved from a live gallery entry and unknown entries stay private",async t=>{
 const f=await fixture(t);
 const response=await fetch(f.endpoint+"/public/"+ID+"/thumb");
 assert.equal(response.status,200);assert.equal(await response.text(),"image");assert.equal(response.headers.get("cache-control"),"public, max-age=60");
 assert.equal((await fetch(f.endpoint+"/public/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/full")).status,404);
 assert.equal((await fetch(f.endpoint+"/private/"+ID+"/full")).status,404);
});
test("preflight leaves uploads disabled without capacity evidence",async()=>{
 const state=await preflight({MEDIA_DATA_DIR:tmpdir(),MEDIA_UPLOADS_ENABLED:"true",MEDIA_QUOTA_BYTES:"1000",MEDIA_MIN_FREE_BYTES:"0"});
 assert.equal(state.enabled,false);assert.equal(state.backup_verified,false);assert.equal(state.capacity_verified,false);
});

test("publication cannot start while the worker is claiming an image job",async t=>{
 const f=await fixture(t,{claimPause:true});
 t.after(f.release);
 const running=f.run();
 const response=await f.request("/v1/publish",{id:ID,verified:true});
 assert.equal(response.status,409);assert.equal((await response.json()).error,"retry_later");
 assert.ok(!f.calls.some(([name])=>name==="shooting_media_publication_begin"));
 f.release();await running;
});

test("explicit temporary-archive policy allows uploads without a backup attestation",async()=>{
 const state=await preflight({MEDIA_DATA_DIR:tmpdir(),MEDIA_UPLOADS_ENABLED:"true",MEDIA_QUOTA_BYTES:"1000",MEDIA_MIN_FREE_BYTES:"0",MEDIA_CAPACITY_VERIFIED_AT:new Date().toISOString()});
 assert.equal(state.enabled,true);assert.equal(state.backup_verified,false);
});
