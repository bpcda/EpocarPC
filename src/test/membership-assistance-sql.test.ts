// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { expect,it } from "vitest";

it("keeps assisted submissions admin-only, revisioned, documented and compatible with self submission and Treasury",async()=>{
 const name="epocar-assistance-"+randomUUID().slice(0,8),admin=randomUUID(),owner=randomUUID(),other=randomUUID(),staff=randomUUID(),id=randomUUID();
 const docker=(args:string[],input?:string)=>execFileSync("docker",args,{input,encoding:"utf8",stdio:["pipe","pipe","pipe"]}).trim();
 const sql=(input:string)=>docker(["exec","-i",name,"psql","-U","postgres","-v","ON_ERROR_STOP=1","-qAt"],input);
 const as=(actor:string,query:string)=>sql(`set role authenticated;set test.uid='${actor}';set test.role='authenticated';${query}`);
 const lit=(value:unknown)=>"'"+JSON.stringify(value).replace(/'/g,"''")+"'::jsonb";
 const data={first_name:"Mario",last_name:"Rossi",birth_date:"1980-05-01",birth_place:"Piacenza",tax_code:"RSSMRA80E01G535X",email:"m@example.org",phone:"+39 3331234567",address:"Via Roma 1",postal_code:"29121",city:"Piacenza",province:"PC",requested_category:"Ordinario",motivation:"",applicant_notes:""};
 docker(["run","--rm","-d","--network","none","--name",name,"-e","POSTGRES_HOST_AUTH_METHOD=trust","postgres:17"]);
 try {
  let ready=false;for(let n=0;n<100&&!ready;n++){try{ready=sql("select split_part(pg_read_file('postmaster.pid'),chr(10),1)='1'")==="t";}catch{/* startup */}if(!ready)await delay(150);}expect(ready).toBe(true);
  sql(`create role anon;create role authenticated;create role service_role bypassrls;
   create schema auth;create schema storage;grant usage on schema auth,storage to anon,authenticated;
   create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
   create function auth.role() returns text language sql as $$select current_setting('test.role',true)$$;
   create table auth.users(id uuid primary key);
   insert into auth.users values('${admin}'),('${owner}'),('${other}'),('${staff}');
   create table user_roles(user_id uuid,role text);insert into user_roles values('${admin}','admin'),('${staff}','staff');
   create function has_role(uuid,text) returns boolean language sql stable security definer as $$select exists(select 1 from public.user_roles where user_id=$1 and role=$2)$$;
   create function can_manage_admissions(uuid) returns boolean language sql stable security definer as $$select public.has_role($1,'admin')$$;
   create table association_documents(kind text,path text);grant select on association_documents to authenticated;
   create table membership_applications(id uuid primary key default gen_random_uuid(),user_id uuid not null unique,full_name text not null check(char_length(btrim(full_name)) between 2 and 100),email text not null,
    status text not null default 'draft',file_path text,filename text,statute_path text,form_path text,acknowledged boolean default true,
    member_id uuid,decided_at timestamptz,requested_category text,submitted_at timestamptz,created_at timestamptz default now());
   alter table membership_applications enable row level security;grant select,insert,update on membership_applications to authenticated;
   create table association_member_events(application_id uuid,event_type text,category text,notes text);
   create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
   create table storage.objects(bucket_id text,name text);alter table storage.objects enable row level security;
   grant select,insert,update,delete on storage.objects to authenticated;grant select on storage.objects to anon;
   create policy unrelated_read on storage.objects for select using(true);
   create policy unrelated_insert on storage.objects for insert with check(true);
   create policy unrelated_update on storage.objects for update using(true) with check(true);
   create policy unrelated_delete on storage.objects for delete using(true);`);
  for(const path of ["setup/membership-sync-v6.sql","setup/membership-application-v7.sql","setup/membership-application-v9.sql","setup/membership-assistance-v1.sql","setup/membership-assistance-v1.sql"])sql(readFileSync(path,"utf8"));
  as(owner,`insert into membership_applications(id,user_id,full_name,email,application_kind,declarations_version)values('${id}','${owner}','Bozza','m@example.org','electronic','2026-10')`);
  expect(as(staff,"select count(*) from membership_applications")).toBe("0");
  expect(()=>as(staff,`select membership_assistance_detail('${id}')`)).toThrow();
  expect(()=>as(other,`select membership_assistance_history('${id}')`)).toThrow();
  expect(()=>as(owner,"select * from membership_assistance_events")).toThrow();
  const request=randomUUID();
  const save=(rev:number,payload:unknown=data,key=request)=>`select membership_assistance_save('${id}',${rev},${lit(payload)},'${key}')`;
  expect(()=>as(owner,save(0))).toThrow();expect(()=>as(staff,save(0))).toThrow();
  expect(()=>as(admin,save(0,{...data,approved_at:"2026-12-01"}))).toThrow();
  const first=JSON.parse(as(admin,save(0)));expect(first.assistance_revision).toBe(1);
  expect(JSON.parse(as(admin,save(0)))).toEqual(first);
  expect(sql("select count(*) from membership_assistance_events")).toBe("1");
  as(owner,`update membership_applications set motivation='Aggiornata dal richiedente' where id='${id}'`);
  expect(()=>as(admin,save(1,{...data,first_name:"Changed"},randomUUID()))).toThrow();
  const decl=["statute_accepted_at","regulation_accepted_at","admission_requested_at","rules_commitment_at","privacy_accepted_at"];
  const submitKey=randomUUID(),path=`${admin}/${id}/${randomUUID()}.pdf`;
  const submit=(rev=2,evidence:string|null=path,keys=decl,key=submitKey)=>`select membership_assistance_submit('${id}',${rev},'${key}','Richiesta scritta ricevuta',${evidence?"'"+evidence+"'":"null"},'richiesta.pdf',array[${keys.map(k=>"'"+k+"'").join(",")}]::text[])`;
  expect(()=>as(admin,submit(2,null))).toThrow();
  expect(()=>as(owner,`insert into storage.objects values('membership-assistance','${path}')`)).toThrow();
  as(admin,`insert into storage.objects values('membership-assistance','${path}')`);
  expect(as(staff,"select count(*) from storage.objects where bucket_id='membership-assistance'")).toBe("0");
  expect(()=>as(admin,submit(2,path,decl.slice(1)))).toThrow();
  expect(()=>as(admin,submit(2,path,[...decl,"communications_consent_at"]))).toThrow();
  const result=JSON.parse(as(admin,submit()));expect(result).toMatchObject({status:"submitted",submission_method:"assisted",assistance_revision:3});
  expect(result.statute_accepted_at).toBeNull();expect(result.communications_consent_at).toBeNull();expect(result.submitted_at).toBeTruthy();
  expect(JSON.parse(as(admin,submit())).status).toBe("submitted");
  expect(sql("select count(*) from membership_assistance_events where action='submitted'")).toBe("1");
  expect(as(owner,"select count(*) from storage.objects where bucket_id='membership-assistance'")).toBe("1");
  expect(as(other,"select count(*) from storage.objects where bucket_id='membership-assistance'")).toBe("0");
  expect(as(admin,`with x as (delete from storage.objects where name='${path}' returning *) select count(*) from x`)).toBe("0");
  expect(as(admin,`with x as (update storage.objects set name='overwrite' where name='${path}' returning *) select count(*) from x`)).toBe("0");
  expect(JSON.parse(as(owner,`select membership_assistance_history('${id}')`)).length).toBe(2);
  expect(()=>as(admin,save(3, data,randomUUID()))).toThrow();
  as(owner,`update membership_applications set first_name='After submission' where id='${id}'`);
  expect(sql(`select first_name from membership_applications where id='${id}'`)).toBe("Mario");
  expect(()=>sql("update membership_assistance_events set reason='Overwrite'")).toThrow();
  expect(()=>as(admin,`select membership_assistance_pending(array['${id}']::uuid[])`)).toThrow();
  const pending=JSON.parse(sql(`set role service_role;select membership_assistance_pending(array['${id}']::uuid[])`));
  expect(pending[0].evidence_path).toBe(path);
  // Existing Treasury pending signature still sees exactly one ordinary submitted application.
  expect(sql("set role service_role;select count(*) from treasury_sync_pending()")).toBe("1");
  // Existing self-service path: same required declarations, no documentary substitution.
  const second=randomUUID();
  as(other,`insert into membership_applications(id,user_id,full_name,email,application_kind,declarations_version)values('${second}','${other}','Bozza','x@example.org','electronic','2026-10')`);
  const partial=JSON.parse(as(admin,`select membership_assistance_save('${second}',0,'{"first_name":"M"}'::jsonb,'${randomUUID()}')`));
  expect(partial.full_name).toBe("Bozza");
  const patch=Object.entries(data).map(([k,v])=>k+"='"+v.replace(/'/g,"''")+"'").join(",");
  as(other,`update membership_applications set ${patch},full_name=repeat('A',60)||' '||repeat('B',60) where id='${second}'`);
  expect(sql(`select char_length(full_name) from membership_applications where id='${second}'`)).toBe("121");
  expect(()=>as(other,`update membership_applications set status='submitted' where id='${second}'`)).toThrow();
  as(other,`update membership_applications set ${decl.map(k=>k+"=now()").join(",")},status='submitted' where id='${second}'`);
  expect(sql(`select submission_method from membership_applications where id='${second}'`)).toBe("self");
  expect(sql(`select char_length(full_name) from membership_applications where id='${second}'`)).toBe("121");

  // Reproduce the live drift: INSERT works, but v6 grants cannot UPDATE electronic drafts.
  const resumed = randomUUID(),applicant = randomUUID();
  sql(`insert into auth.users values('${applicant}')`);
  const electronicColumns = 'first_name,last_name,birth_date,birth_place,tax_code,phone,address,postal_code,city,province,motivation,applicant_notes,statute_accepted_at,regulation_accepted_at,admission_requested_at,rules_commitment_at,privacy_accepted_at,communications_consent_at,declarations_version,application_kind';
  sql(`revoke update (${electronicColumns}) on membership_applications from authenticated`);
  as(applicant,`insert into membership_applications(id,user_id,full_name,email,application_kind,declarations_version)values('${resumed}','${applicant}','Bozza','resume@example.invalid','electronic','2026-10')`);
  expect(()=>as(applicant,`update membership_applications set ${patch} where id='${resumed}'`)).toThrow(/permission denied/);
  const grantsRepair=readFileSync('setup/membership-application-grants-v2.sql','utf8');
  sql(grantsRepair); sql(grantsRepair);
  expect(as(other,`with changed as(update membership_applications set first_name='Other account' where id='${resumed}' returning id) select count(*) from changed`)).toBe('0');
  as(applicant,`update membership_applications set ${patch},${decl.map(k=>k+"=now()").join(',')},status='submitted' where id='${resumed}'`);
  expect(sql(`select status from membership_applications where id='${resumed}'`)).toBe('submitted');
  expect(sql("select has_table_privilege('authenticated','public.membership_applications','UPDATE')")).toBe('f');
  expect(()=>as(applicant,`update membership_applications set approved_at=now() where id='${resumed}'`)).toThrow();
  expect(as(other,`with changed as(update membership_applications set address='Other account' where id='${resumed}' returning id) select count(*) from changed`)).toBe('0');
 }finally{docker(["rm","-f",name]);}
},120000);
