// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { expect,it } from "vitest";
it("preserves calendar identity and cancellation metadata behind a read-only public RPC",async()=>{
 const name="epocar-calendar-"+randomUUID().slice(0,8);
 const docker=(args:string[],input?:string)=>execFileSync("docker",args,{input,encoding:"utf8",stdio:["pipe","pipe","pipe"]}).trim();
 const sql=(input:string)=>docker(["exec","-i",name,"psql","-U","postgres","-v","ON_ERROR_STOP=1","-qAt"],input);
 docker(["run","--rm","-d","--network","none","--name",name,"-e","POSTGRES_HOST_AUTH_METHOD=trust","postgres:17"]);
 try{
  let ready=false;for(let i=0;i<80&&!ready;i++){try{ready=sql("select split_part(pg_read_file('postmaster.pid'),chr(10),1)='1'") === "t";}catch{await delay(100);}}expect(ready).toBe(true);
  sql("create role anon;create role authenticated;create table public.events(id uuid primary key,title text,description text,location text,date timestamptz,end_date timestamptz,published boolean,created_at timestamptz default now(),updated_at timestamptz default now());");
  sql("create table public.gallery_images(id uuid primary key,image_url text);insert into gallery_images values(gen_random_uuid(),'https://public.invalid/original.jpg');");
  const thumbnails=readFileSync("setup/gallery-thumbnails-v1.sql","utf8");sql(thumbnails);sql(thumbnails);
  expect(sql("select image_url,thumbnail_url is null from gallery_images")).toBe("https://public.invalid/original.jpg|t");
  expect(()=>sql("update gallery_images set thumbnail_url='https://private.invalid/storage/v1/object/sign/private/x?token=secret'")).toThrow();
  const migration=readFileSync("setup/events-calendar-v1.sql","utf8");sql(migration);sql(migration);
  const id=randomUUID(),draft=randomUUID();
  sql(`insert into events(id,title,description,location,date,published) values('${id}','Public title','Public text','Public place','2026-12-17T18:00Z',true),('${draft}','Private draft','Private text',null,'2026-12-17T18:00Z',false)`);
  const publicQuery="set role anon;select row_to_json(x) from public_events_calendar() x";
  expect(sql(publicQuery)).not.toContain("Private");expect(sql("select revision from event_calendar_entries")).toBe("0");
  sql(migration);expect(sql("select revision from event_calendar_entries")).toBe("0");
  sql(`update events set title='Moved title',date='2026-12-18T18:00Z' where id='${id}'`);expect(sql("select revision from event_calendar_entries")).toBe("1");
  sql(`update events set updated_at=now() where id='${id}'`);expect(sql("select revision from event_calendar_entries")).toBe("1");
  sql(`update events set published=false where id='${id}'`);const withdrawn=sql(publicQuery);expect(withdrawn).toContain('"cancelled":true');expect(withdrawn).not.toContain("Moved title");expect(withdrawn).not.toContain("Public text");
  sql(`update events set published=true where id='${id}'`);expect(sql(publicQuery)).toContain('"revision":3');
  sql(`delete from events where id='${id}'`);expect(sql(publicQuery)).toContain('"revision":4');expect(sql(publicQuery)).toContain(id);expect(sql(publicQuery)).not.toContain(draft);
  expect(()=>sql("set role anon;select * from event_calendar_entries")).toThrow();expect(()=>sql("set role authenticated;delete from event_calendar_entries")).toThrow();
  expect(sql("set role anon;select count(*) from public_events_calendar(null,1)")).toBe("1");
 }finally{docker(["rm","-f",name]);}
},120000);
