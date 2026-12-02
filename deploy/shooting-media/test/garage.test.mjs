import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp,writeFile,rm,mkdir,cp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes,randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { ObjectStore,CHUNK } from "../storage.mjs";

test("Garage enforces private buckets, signed byte limits, multipart resume, download headers and cleanup",{timeout:120000},async()=>{
 const name="epocar-media-test-"+randomUUID().slice(0,8),dir=await mkdtemp(join(tmpdir(),"epocar-media-garage-"));
 const strUser=String(process.getuid())+":"+String(process.getgid());
 const env={...process.env,GARAGE_DEFAULT_ACCESS_KEY:"GK"+randomBytes(16).toString("hex"),GARAGE_DEFAULT_SECRET_KEY:randomBytes(32).toString("hex"),GARAGE_DEFAULT_BUCKET:"epocar-shooting",GARAGE_RPC_SECRET:randomBytes(32).toString("hex")};
 const docker=(args)=>execFileSync("docker",args,{env,encoding:"utf8",stdio:["pipe","pipe","pipe"]}).trim();
 const config='metadata_dir="/storage/meta"\ndata_dir="/storage/data"\ndb_engine="sqlite"\nreplication_factor=1\nrpc_bind_addr="[::]:3901"\nrpc_public_addr="127.0.0.1:3901"\n[s3_api]\ns3_region="garage"\napi_bind_addr="[::]:3900"\n';
 await mkdir(join(dir,"live"));

 await writeFile(join(dir,"garage.toml"),config);
 let started=false,restored=false;
 try {
  docker(["run","--rm","-d","--user",strUser,"--name",name,"-p","127.0.0.1::3900","-v",join(dir,"garage.toml")+":/etc/garage.toml:ro",
   "-v",join(dir,"live")+":/storage","-e","GARAGE_RPC_SECRET","-e","GARAGE_DEFAULT_ACCESS_KEY","-e","GARAGE_DEFAULT_SECRET_KEY","-e","GARAGE_DEFAULT_BUCKET","dxflrs/garage:v2.6.0","/garage","server","--single-node","--default-bucket"]);started=true;
  const endpoint="http://"+docker(["port",name,"3900/tcp"]).split("\n")[0];
  const store=new ObjectStore({S3_INTERNAL_ENDPOINT:endpoint,S3_PUBLIC_ENDPOINT:endpoint,S3_ACCESS_KEY:env.GARAGE_DEFAULT_ACCESS_KEY,S3_SECRET_KEY:env.GARAGE_DEFAULT_SECRET_KEY});
  let ready=false;for(let i=0;i<80&&!ready;i++){try{await store.headBucket();ready=true;}catch{await delay(200);}}assert.ok(ready);
  await store.configure("https://epocarpc.com");
  const content=Buffer.from("photographer image");
  const signed=await store.signUpload("single",content.length,"image/jpeg",null,1);
  assert.ok(new URL(signed).searchParams.get("X-Amz-SignedHeaders").includes("content-length"));
  const tooLarge=await fetch(signed,{method:"PUT",body:Buffer.concat([content,Buffer.from("EXTRA")]),headers:{"Content-Type":"image/jpeg"}});
  assert.notEqual(tooLarge.status,200);
  assert.equal((await fetch(signed,{method:"PUT",body:content,headers:{"Content-Type":"image/jpeg"}})).status,200);
  assert.notEqual((await fetch(endpoint+"/epocar-shooting/incoming/single")).status,200);
  assert.equal((await store.read("incoming/single",100)).toString(),content.toString());
  const cors=await fetch(endpoint+"/epocar-shooting/incoming/single",{method:"OPTIONS",headers:{Origin:"https://epocarpc.com","Access-Control-Request-Method":"PUT","Access-Control-Request-Headers":"content-type"}});
  assert.equal(cors.headers.get("access-control-allow-origin"),"https://epocarpc.com");
  const id="multipart",total=CHUNK+100,upload=await store.begin(id,"image/jpeg");
  const first=await store.signUpload(id,total,"image/jpeg",upload,1);
  const uploadedFirst=await fetch(first,{method:"PUT",body:Buffer.alloc(CHUNK,7),headers:{"Content-Type":"application/octet-stream"}});
  const diagnostic=await uploadedFirst.text();
  assert.equal(uploadedFirst.status,200,diagnostic.match(/<Message>(.*?)<\/Message>/)?.[1]+" signed="+new URL(first).searchParams.get("X-Amz-SignedHeaders"));
  assert.equal((await store.parts(id,upload)).length,1);
  const second=await store.signUpload(id,total,"image/jpeg",upload,2);
  assert.equal((await fetch(second,{method:"PUT",body:Buffer.alloc(100,9),headers:{"Content-Type":"application/octet-stream"}})).status,200);
  const parts=await store.parts(id,upload);assert.equal(parts.length,2);
  await store.complete(id,upload,parts);
  assert.equal((await store.head("incoming/"+id)).ContentLength,total);
  const download=await store.signRead("incoming/single",30,"photo");
  const response=await fetch(download);assert.equal(response.status,200);
  assert.equal(response.headers.get("cache-control"),"private, no-store");
  assert.match(response.headers.get("content-disposition"),/attachment/);
  await store.put("public/keep/full.jpg",content,"image/jpeg");
  await store.removePrefix("incoming/");
  await assert.rejects(store.head("incoming/single"));
  assert.equal((await store.head("public/keep/full.jpg")).ContentLength,content.length);
  // Exercise an offline snapshot and recovery on another isolated container.
  docker(["stop",name]);
  await cp(join(dir,"live"),join(dir,"restored"),{recursive:true});
  docker(["run","--rm","-d","--user",strUser,"--name",name+"-restore","-p","127.0.0.1::3900",
   "-v",join(dir,"garage.toml")+":/etc/garage.toml:ro","-v",join(dir,"restored")+":/storage",
   "-e","GARAGE_RPC_SECRET","-e","GARAGE_DEFAULT_ACCESS_KEY","-e","GARAGE_DEFAULT_SECRET_KEY","-e","GARAGE_DEFAULT_BUCKET",
   "dxflrs/garage:v2.6.0","/garage","server","--single-node","--default-bucket"]);restored=true;
  const recoveredEndpoint="http://"+docker(["port",name+"-restore","3900/tcp"]).split("\\n")[0];
  const recovered=new ObjectStore({S3_INTERNAL_ENDPOINT:recoveredEndpoint,S3_PUBLIC_ENDPOINT:recoveredEndpoint,S3_ACCESS_KEY:env.GARAGE_DEFAULT_ACCESS_KEY,S3_SECRET_KEY:env.GARAGE_DEFAULT_SECRET_KEY});
  ready=false;for(let i=0;i<80&&!ready;i++){try{await recovered.headBucket();ready=true;}catch{await delay(200);}}assert.ok(ready);
  assert.deepEqual(await recovered.read("public/keep/full.jpg",100),content);

 }finally{
  if(restored)docker(["rm","-f",name+"-restore"]);
  if(started){try{docker(["rm","-f",name]);}catch{/* --rm removes the stopped original */}}
  assert.ok(dir.startsWith(join(tmpdir(),"epocar-media-garage-")));await rm(dir,{recursive:true,force:true});
 }
});
