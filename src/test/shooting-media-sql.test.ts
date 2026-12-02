// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { expect,it } from "vitest";

it("enforces scoped photography, reservations, revisions, private deliveries and publication lifecycle",async()=>{
 const name="epocar-media-"+randomUUID().slice(0,8);
 const docker=(args:string[],input?:string)=>execFileSync("docker",args,{input,encoding:"utf8",stdio:["pipe","pipe","pipe"]}).trim();
 const sql=(input:string)=>docker(["exec","-i",name,"psql","-U","postgres","-v","ON_ERROR_STOP=1","-qAt"],input);
 const admin=randomUUID(),staff=randomUUID(),photographer=randomUUID(),member=randomUUID(),other=randomUUID(),slot=randomUUID(),otherSlot=randomUUID(),request=randomUUID(),request2=randomUUID(),manual=randomUUID();
 const asUser=(id:string,q:string)=>sql("set role authenticated;set test.uid='"+id+"';"+q);
 const service=(action:string,data:Record<string,unknown>={})=>sql("set role service_role;select shooting_media_service('"+action+"','"+JSON.stringify(data)+"'::jsonb)");
 docker(["run","--rm","-d","--network","none","--name",name,"-e","POSTGRES_HOST_AUTH_METHOD=trust","postgres:17"]);
 try {
  let ready=false;for(let i=0;i<100&&!ready;i++){try{ready=sql("select split_part(pg_read_file('postmaster.pid'),chr(10),1)='1'")==="t";}catch{await delay(100);}}expect(ready).toBe(true);
  sql("create schema auth;create role anon;create role authenticated;create role service_role bypassrls;create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;grant usage on schema auth to authenticated;"+
   "create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);create table profiles(user_id uuid,first_name text,last_name text);"+
   "create table roles(user_id uuid,role text);create function has_role(uuid,text) returns boolean language sql security definer as $$select exists(select 1 from public.roles where user_id=$1 and role=$2)$$;"+
   "create function shooting_require_admin() returns void language plpgsql security definer as $$begin if public.has_role(auth.uid(),'admin') is not true then raise exception 'admin_required';end if;end$$;"+
   "create table shooting_evenings(day date primary key);insert into shooting_evenings values('2026-12-03'),('2026-12-17');"+
   "create table shooting_slots(id uuid primary key,day date references shooting_evenings(day),starts time,duration_minutes integer);"+
   "create table shooting_requests(id uuid primary key,actor uuid,slot_id uuid,state text,brand text,model text,manual_first_name text,manual_last_name text,image_permission boolean,gallery_permission boolean);"+
   "create table gallery_images(id uuid primary key,image_url text,thumbnail_url text,alt_text text,uploaded_by uuid,sort_order integer default 0);");
  sql("insert into auth.users values "+[admin,staff,photographer,member,other].map((id,i)=>"('"+id+"','user"+i+"@example.invalid',now())").join(",")+";"+
   "insert into roles values('"+admin+"','admin'),('"+staff+"','staff');"+
   "insert into shooting_slots values('"+slot+"','2026-12-03','18:00',20),('"+otherSlot+"','2026-12-17','18:00',20);"+
   "insert into profiles values('"+member+"','Mario','Rossi'),('"+other+"','Anna','Verdi');"+
   "insert into shooting_requests values('"+request+"','"+member+"','"+slot+"','confirmed','Fiat','Panda',null,null,true,true),"+
   "('"+request2+"','"+other+"','"+slot+"','confirmed','Fiat','500',null,null,true,false),"+
   "('"+manual+"',null,'"+slot+"','confirmed','Fiat','Uno','Ospite','Manuale',false,false);");
  sql("alter table shooting_requests add column plate text;update shooting_requests set plate='TESTPLATE' where actor is not null");
  const migration=readFileSync("setup/shooting-media-v1.sql","utf8");sql(migration);sql(migration);
  const grant=(allow:boolean)=>asUser(admin,"select shooting_media_grant('"+photographer+"','2026-12-03',"+allow+")");
  const context=(actor:string)=>JSON.parse(asUser(actor,"select shooting_media_context()"));
  expect(context(photographer).days).toEqual([]);
  expect(context(staff).days).toHaveLength(2);
  expect(()=>asUser(staff,"select shooting_media_grant('"+photographer+"','2026-12-03',true)")).toThrow();
  grant(true);expect(context(photographer).days).toEqual(["2026-12-03"]);
  const workspace=(actor=photographer,day="2026-12-03")=>JSON.parse(asUser(actor,"select shooting_media_workspace('"+day+"')"));
  expect(workspace().recipients).toHaveLength(3);expect(workspace().recipients.find((r:{id:string})=>r.id===manual).manual).toBe(true);
  expect(workspace().recipients.find((r:{id:string})=>r.id===manual).name).toBe("Ospite Manuale");
  expect(JSON.stringify(workspace())).not.toContain("example.invalid");
  expect(()=>workspace(photographer,"2026-12-17")).toThrow();
  expect(asUser(photographer,"select shooting_media_plate('"+request+"')")).toBe("TESTPLATE");
  expect(()=>asUser(other,"select shooting_media_plate('"+request+"')")).toThrow();
  expect(JSON.stringify(workspace())).not.toContain("TESTPLATE");
  expect(()=>asUser(photographer,"select * from shooting_media_files")).toThrow();
  expect(()=>asUser(photographer,"select shooting_media_service('claim','{}')")).toThrow();
  const configured={enabled:true,quota_bytes:100000000,max_file_bytes:26214400,origin:"https://foto.epocarpc.com",verified_at:new Date().toISOString(),backup_verified_at:new Date().toISOString()};
  const data={actor:photographer,day:"2026-12-03",batch:randomUUID(),filename:"IMG_001.jpg",sha256:"a".repeat(64),bytes:1000,mime:"image/jpeg",free_bytes:2000000000,min_free_bytes:1000000};
  expect(()=>service("reserve",data)).toThrow();
  expect(()=>service("configure",{...configured,backup_verified_at:null})).toThrow();
  const waiver=readFileSync("setup/shooting-media-v2.sql","utf8");sql(waiver);sql(waiver);
  const scopedConfiguration=readFileSync("setup/shooting-media-v3.sql","utf8");sql(scopedConfiguration);sql(scopedConfiguration);
  const deletion=readFileSync("setup/shooting-media-v4.sql","utf8");sql(deletion);sql(deletion);
  service("configure",{...configured,backup_verified_at:null});
  const file=JSON.parse(service("reserve",data)),id=file.id;
  expect(JSON.parse(service("reserve",data)).id).toBe(id);
  expect(()=>service("reserve",{...data,actor:other,sha256:"b".repeat(64)})).toThrow();
  expect(()=>service("reserve",{...data,filename:"../private.jpg",sha256:"b".repeat(64)})).toThrow();
  expect(()=>service("reserve",{...data,bytes:50000000,sha256:"b".repeat(64)})).toThrow();
  service("session",{actor:photographer,id,upload_id:"first"});
  expect(JSON.parse(service("session",{actor:photographer,id,upload_id:"second"})).upload_id).toBe("first");
  expect(JSON.parse(service("session",{actor:photographer,id,upload_id:"second",previous_upload_id:"first"})).upload_id).toBe("second");
  service("uploaded",{actor:photographer,id});
  const claim=JSON.parse(service("claim"));expect(claim.id).toBe(id);expect(service("claim")).toBe("null");
  expect(()=>service("resize_reservation",{id,lease:randomUUID(),bytes:10000000})).toThrow();
  service("resize_reservation",{id,lease:claim.lease,bytes:10000000});
  expect(()=>service("resize_reservation",{id,lease:claim.lease,bytes:200000000})).toThrow();
  const outputs={full:{key:"private/"+id+"/full.jpg",bytes:100},preview:{key:"private/"+id+"/preview.webp",bytes:100},thumb:{key:"private/"+id+"/thumb.webp",bytes:100}};
  expect(()=>service("processed",{id,lease:randomUUID(),bytes:300,outputs,width:3000,height:2000})).toThrow();
  service("processed",{id,lease:claim.lease,bytes:300,outputs,width:3000,height:2000});
  const assign=(actor:string,ids:string[],revision=1,target=slot)=>asUser(actor,"select shooting_media_assign('"+id+"',"+revision+",'"+target+"',array["+ids.map(x=>"'"+x+"'::uuid").join(",")+"])");
  expect(()=>assign(photographer,[manual])).toThrow();
  expect(()=>assign(photographer,[request],0)).toThrow();
  expect(()=>assign(photographer,[request],1,otherSlot)).toThrow();
  assign(photographer,[request]);assign(photographer,[request]);
  const deliver=(actor:string,revision=2)=>asUser(actor,"select shooting_media_deliver('"+id+"',"+revision+")");
  expect(()=>deliver(other)).toThrow();
  deliver(photographer);deliver(photographer);
  const firstExpiry=sql("select expires_at from shooting_media_files");
  expect(()=>asUser(photographer,"select shooting_media_delete('"+id+"',3)")).toThrow();
  expect(()=>asUser(staff,"select shooting_media_delete('"+id+"',3)")).toThrow();
  const access=(actor:string)=>asUser(actor,"select shooting_media_access('"+id+"','full')");
  expect(access(member)).toContain("private/");expect(()=>access(other)).toThrow();
  expect(JSON.parse(asUser(member,"select my_shooting_media()"))).toHaveLength(1);
  expect(()=>assign(photographer,[request2],3)).toThrow();
  assign(admin,[request2],3);
  expect(()=>access(member)).toThrow();expect(access(other)).toContain("private/");
  expect(sql("select expires_at from shooting_media_files")).toBe(firstExpiry);
  const publish=(actor:string,verified=true)=>asUser(actor,"select shooting_media_publication_begin('"+id+"',"+verified+")");
  expect(()=>publish(staff)).toThrow();expect(()=>publish(admin)).toThrow();
  assign(admin,[request],4);
  expect(()=>publish(admin,false)).toThrow();
  const pub=publish(admin);expect(publish(admin)).toBe(pub);
  sql("update shooting_requests set gallery_permission=false where id='"+request+"'");
  expect(()=>service("publication",{id:pub})).toThrow();
  sql("update shooting_requests set gallery_permission=true where id='"+request+"'");
  service("publication",{id:pub});expect(sql("select count(*) from gallery_images")).toBe("1");
  expect(()=>asUser(admin,"select shooting_media_delete('"+id+"',6)")).toThrow();
  expect(service("public",{id:pub,variant:"thumb"})).toContain("public/");
  expect(()=>assign(admin,[request2],6)).toThrow();
  // Public delivery survives expiration; the private original and recipient access do not.
  sql("update shooting_media_files set expires_at=now()-interval '1 second'");
  expect(()=>access(member)).toThrow();
  const clean=JSON.parse(service("cleanup"));expect(clean.files).toHaveLength(1);
  service("purged",{id});expect(sql("select state from shooting_media_files")).toBe("archived");
  expect(service("public",{id:pub,variant:"full"})).toContain("public/");
  asUser(admin,"select shooting_media_withdraw('"+id+"')");
  expect(service("public",{id:pub,variant:"full"})).toBe("null");
  service("cleanup");service("publication_deleted",{id:pub});service("purged",{id});
  expect(sql("select reserved_bytes from shooting_media_files")).toBe("0");
  expect(()=>sql("delete from shooting_media_audit")).toThrow();
  grant(false);expect(()=>workspace()).toThrow();
  // Concurrency uses the singleton settings lock: a reserved upload consumes the remaining quota.
  service("configure",{...configured,quota_bytes:9000000});
  const removable=JSON.parse(service("reserve",{...data,actor:staff,sha256:"b".repeat(64)}));
  expect(()=>service("reserve",{...data,actor:staff,sha256:"c".repeat(64)})).toThrow();
  expect(()=>asUser(other,"select shooting_media_delete('"+removable.id+"',0)")).toThrow();
  expect(()=>asUser(staff,"select shooting_media_delete('"+removable.id+"',1)")).toThrow();
  asUser(staff,"select shooting_media_delete('"+removable.id+"',0)");
  asUser(staff,"select shooting_media_delete('"+removable.id+"',0)");
  expect(sql("select state='purging' and expires_at<=now() and lease_until>now() from shooting_media_files where id='"+removable.id+"'")).toBe("t");
  expect(workspace(staff).files.some((f:{id:string})=>f.id===removable.id)).toBe(false);
  expect(sql("select count(*) from shooting_media_audit where photo_id='"+removable.id+"' and action='delete'")).toBe("1");
  expect(JSON.parse(service("cleanup")).files.some((f:{id:string})=>f.id===removable.id)).toBe(false);
  sql("update shooting_media_files set lease_until=now()-interval '1 second' where id='"+removable.id+"'");
  expect(JSON.parse(service("cleanup")).files.some((f:{id:string})=>f.id===removable.id)).toBe(true);

 } finally {docker(["rm","-f",name]);}
},120000);
