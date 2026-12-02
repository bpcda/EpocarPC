import { expect,test } from "@playwright/test";
import { mkdir,readFile } from "node:fs/promises";
const ID="10000000-0000-4000-8000-000000000001",SLOT="20000000-0000-4000-8000-000000000001",R="30000000-0000-4000-8000-000000000001";
const ids=["40000000-0000-4000-8000-000000000001","40000000-0000-4000-8000-000000000002"];
function session(){const user={id:ID,email:"staff@example.invalid",aud:"authenticated",role:"authenticated",app_metadata:{},user_metadata:{}};const exp=Math.floor(Date.now()/1000)+3600;const enc=(value:object)=>Buffer.from(JSON.stringify(value)).toString("base64url");return {access_token:[enc({alg:"HS256"}),enc({sub:ID,exp,role:user.role}),"synthetic"].join("."),refresh_token:"synthetic",expires_at:exp,expires_in:3600,token_type:"bearer",user};}
function photo(id:string,index:number){return {id,batch_id:ID,filename:"IMG_00"+index+".jpg",input_bytes:1000,state:"ready",revision:1,created_at:new Date().toISOString(),uploaded_at:new Date().toISOString(),delivered_at:null as string|null,expires_at:new Date(Date.now()+30*86400000).toISOString(),slot_id:null as string|null,recipients:[] as string[],width:4000,height:3000,error_code:null,gallery_id:null as string|null};}
async function fixture(page:import("@playwright/test").Page,{admin=false,enabled=true,empty=false}={}){
 const login=session(),rows=empty?[]:ids.map(photo);const calls:string[]=[],images:string[]=[];let puts=0,failUpload=false;const uploads=new Map<string,{id:string;name:string}>();
 await page.addInitScript(value=>localStorage.setItem("sb-shooting-auth-token",JSON.stringify(value)),login);
 await page.route("https://shooting.invalid/**",async route=>{
  const request=route.request(),path=new URL(request.url()).pathname;let json:unknown=[];
  if(path==="/auth/v1/user")json=login.user;
  if(path.endsWith("/user_roles"))json=[{role:admin?"admin":"staff"}];
  if(path.endsWith("/shooting_media_context"))json={admin,days:["2026-12-03"],settings:{enabled,origin:"https://foto.epocarpc.com",quota_bytes:1e10,reserved_bytes:rows.length*1000,max_file_bytes:26214400}};
  if(path.endsWith("/shooting_media_workspace")){
   const args=request.postDataJSON();const filtered=rows.filter(r=>(!args.p_search||r.filename.includes(args.p_search))&&(!args.p_filter||args.p_filter==="assigned"&&r.slot_id||args.p_filter==="delivered"&&r.delivered_at||args.p_filter==="unassigned"&&!r.slot_id));
   json={total:rows.length,files:filtered,slots:[{id:SLOT,starts:"18:00:00",duration_minutes:20}],recipients:[{id:R,slot_id:SLOT,name:"Mario Rossi",brand:"Fiat",model:"Panda",manual:false,image_permission:true,gallery_permission:true}],grants:[]};
  }
  if(path.endsWith("/shooting_media_plate")){calls.push("plate");json="AB123";}
  if(path.endsWith("/shooting_media_assign")){
   calls.push("assign");const args=request.postDataJSON();const row=rows.find(p=>p.id===args.p_id)!;row.slot_id=args.p_slot;row.recipients=args.p_requests;row.revision++;
  }
  if(path.endsWith("/shooting_media_deliver")){calls.push("deliver");const row=rows.find(p=>p.id===request.postDataJSON().p_id)!;row.delivered_at=new Date().toISOString();row.revision++;}
  if(path.endsWith("/shooting_plate"))throw new Error("Unrequested private plate");
  if(path.endsWith("/my_shooting_media"))json=[];
  await route.fulfill({json});
 });
 await page.route("https://foto.epocarpc.com/**",async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path.startsWith("/public/"))return route.fulfill({path:"src/assets/hero-car.jpg",contentType:"image/jpeg"});
  const data=route.request().postDataJSON();calls.push(path);
  if(path==="/v1/access")return route.fulfill({json:{url:"https://s3-foto.epocarpc.com/"+data.id+"/"+data.variant+"?signed=synthetic",expires_in:60}});
  if(path==="/v1/upload/start"){
   if(!uploads.has(data.sha256))uploads.set(data.sha256,{id:uploads.size===0?ids[0]:"50000000-0000-4000-8000-"+uploads.size.toString(16).padStart(12,"0"),name:data.filename});
   const entry=uploads.get(data.sha256)!;return route.fulfill({json:{id:entry.id,state:rows.some(r=>r.id===entry.id)?"ready":"uploading",parts:[],part_size:8388608}});
  }
  if(path==="/v1/upload/part")return route.fulfill({json:{url:"https://s3-foto.epocarpc.com/upload?synthetic=1",content_type:"image/jpeg"}});
  if(path==="/v1/upload/finish"){if(!rows.some(r=>r.id===data.id)){const entry=[...uploads.values()].find(item=>item.id===data.id)!;rows.push({...photo(data.id,rows.length),filename:entry.name});}return route.fulfill({json:{id:data.id,state:"processing"}});}
  if(path==="/v1/publish"){rows.find(p=>p.id===data.id)!.gallery_id=ID;return route.fulfill({json:{id:ID}});}
  if(path==="/v1/withdraw"){rows.find(p=>p.id===data.id)!.gallery_id=null;return route.fulfill({json:{ok:true}});}
  return route.fulfill({status:404,json:{error:"not_found"}});
 });
 await page.route("https://s3-foto.epocarpc.com/**",async route=>{
  if(route.request().method()==="PUT"){puts++;return route.fulfill({status:failUpload?503:200,body:""});}
  images.push(route.request().url());await route.fulfill({path:"src/assets/hero-car.jpg",contentType:"image/jpeg"});
 });
 return {rows,calls,images,get puts(){return puts;},fail(value:boolean){failUpload=value;}};
}
for(const width of [390,768,1440])test("photographer batch assignment and delivery · "+width+"px",async({page})=>{
 await page.setViewportSize({width,height:950});const errors:string[]=[];page.on("pageerror",error=>errors.push(error.message));
 const f=await fixture(page);await page.goto("/shooting/foto");
 await expect(page.getByRole("heading",{name:"Foto dello shooting"})).toBeVisible();
 await expect(page.getByLabel("Seleziona IMG_000.jpg")).toBeVisible();
 await expect.poll(()=>f.images.length).toBe(2);expect(f.images.every(url=>url.includes("/thumb?"))).toBe(true);
 await page.getByLabel("Seleziona IMG_000.jpg").check();await page.getByLabel("Seleziona IMG_001.jpg").check();
 await expect(page.getByRole("button",{name:"Assegna le foto selezionate"})).toBeInViewport();
 await page.getByRole("button",{name:"Assegna le foto selezionate"}).click();
 const dialog=page.getByRole("dialog");await dialog.getByRole("combobox",{name:"Slot",exact:true}).selectOption(SLOT);
 expect(f.calls).not.toContain("plate");await dialog.getByRole("button",{name:"Mostra targa"}).click();await expect(dialog.getByText("Targa: AB123")).toBeVisible();
 await dialog.getByLabel(/Mario Rossi/).check();await expect(dialog).toContainText("2 foto · 1 destinatari");
 expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 await dialog.getByRole("button",{name:"Salva assegnazione"}).click();await expect(dialog).toBeHidden();
 await page.getByLabel("Seleziona IMG_000.jpg").check();await page.getByLabel("Seleziona IMG_001.jpg").check();
 page.once("dialog",dialog=>dialog.accept());await page.getByRole("button",{name:"Consegna",exact:true}).click();
 await expect(page.getByRole("status").filter({hasText:"2 foto consegnate"})).toBeVisible();
 expect(f.calls.filter(c=>c==="assign")).toHaveLength(2);expect(f.calls.filter(c=>c==="deliver")).toHaveLength(2);
 await expect(page.getByRole("button",{name:"Pubblica in Gallery"})).toHaveCount(0);
 await page.reload();await expect(page.locator("article").getByText("Consegnata",{exact:true})).toHaveCount(2);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await mkdir("work/shooting-media/screens",{recursive:true});await page.screenshot({path:"work/shooting-media/screens/manager-"+width+".png",fullPage:true});
 expect(errors).toEqual([]);
});
test("multiple uploads retain successful files and permit retry after interruption",async({page})=>{
 const f=await fixture(page,{empty:true});f.fail(true);await page.goto("/shooting/foto");
 await page.getByLabel("Scegli le foto della serata",{exact:true}).setInputFiles([{name:"photo.jpg",mimeType:"image/jpeg",buffer:await readFile("src/assets/hero-car.jpg")}]);
 await expect(page.getByText("Caricamento interrotto. Riseleziona il file per riprendere.")).toBeVisible();
 f.fail(false);await page.getByLabel("Scegli le foto della serata",{exact:true}).setInputFiles([{name:"photo.jpg",mimeType:"image/jpeg",buffer:await readFile("src/assets/hero-car.jpg")}]);
 await expect(page.getByRole("status").filter({hasText:"1 di 1 file caricati"})).toBeVisible();
 await expect(page.getByLabel("Seleziona photo.jpg")).toBeVisible();expect(f.rows).toHaveLength(1);expect(f.puts).toBe(2);
});
test("admin must inspect and verify each photo before publishing; withdrawal remains available",async({page})=>{
 const f=await fixture(page,{admin:true});f.rows[0].delivered_at=new Date().toISOString();f.rows[0].slot_id=SLOT;f.rows[0].recipients=[R];
 await page.goto("/shooting/foto");await page.getByRole("button",{name:"Apri foto",exact:true}).first().click();
 const dialog=page.getByRole("dialog");const publish=dialog.getByRole("button",{name:"Pubblica in Gallery"});
 await expect(publish).toBeDisabled();await dialog.getByLabel(/Ho verificato questo scatto/).check();await publish.click();
 await expect(dialog).toBeHidden();expect(f.calls).toContain("/v1/publish");
 await page.getByRole("button",{name:"Apri foto",exact:true}).first().click();await page.getByRole("button",{name:"Ritira dalla Gallery"}).click();
 await expect(page.getByRole("dialog")).toBeHidden();expect(f.calls).toContain("/v1/withdraw");
});
test("preflight gate disables file selection and keyboard can reach filters",async({page})=>{
 await fixture(page,{enabled:false});await page.goto("/shooting/foto");
 await expect(page.getByRole("button",{name:"Scegli le foto",exact:true})).toBeDisabled();
 await expect(page.getByText(/dopo la verifica dello spazio disponibile/)).toBeVisible();
 await page.getByLabel("Nome del file").focus();await page.keyboard.press("Tab");await expect(page.getByRole("combobox",{name:"Stato",exact:true})).toBeFocused();
});

test("member album loads only lightweight previews until a full-resolution download is requested",async({page})=>{
 await page.setViewportSize({width:390,height:950});
 const f=await fixture(page);
 await page.route("https://shooting.invalid/rest/v1/user_roles**",route=>route.fulfill({json:[{role:"ordinary"}]}));
 await page.route("https://shooting.invalid/rest/v1/rpc/shooting_media_context",route=>route.fulfill({json:{admin:false,days:[],settings:{enabled:true,origin:"https://foto.epocarpc.com",quota_bytes:1e10,reserved_bytes:1000,max_file_bytes:26214400}}}));
 await page.route("https://shooting.invalid/rest/v1/rpc/my_shooting_media",route=>route.fulfill({json:[{id:ids[0],day:"2026-12-03",filename:"Foto-socio.jpg",expires_at:new Date(Date.now()+86400000).toISOString()}]}));
 await page.route("https://s3-foto.epocarpc.com/**/full?*",route=>{f.images.push(route.request().url());return route.fulfill({path:"src/assets/hero-car.jpg",contentType:"image/jpeg",headers:{"Content-Disposition":'attachment; filename="epocar-full.jpg"'}});});
 await page.goto("/account?tab=foto");
 await expect(page.getByRole("heading",{name:"Le tue foto a piena risoluzione"})).toBeVisible();
 await expect.poll(()=>f.images.some(url=>url.includes("/thumb?"))).toBe(true);
 expect(f.images.some(url=>url.includes("/full?"))).toBe(false);
 await page.getByRole("button",{name:"Apri foto",exact:true}).click();
 await expect.poll(()=>f.images.some(url=>url.includes("/preview?"))).toBe(true);
 expect(f.images.some(url=>url.includes("/full?"))).toBe(false);
 const download=page.waitForEvent("download");
 await page.getByRole("button",{name:"Scarica JPEG a piena risoluzione"}).click();
 expect((await download).suggestedFilename()).toBe("epocar-full.jpg");
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test("an assigned photographer can use the dedicated area without a staff or admin role",async({page})=>{
 await fixture(page);
 await page.route("https://shooting.invalid/rest/v1/user_roles**",route=>route.fulfill({json:[{role:"ordinary"}]}));
 await page.goto("/shooting/foto");await expect(page.getByRole("heading",{name:"Foto dello shooting"})).toBeVisible();
 await expect(page).toHaveURL(/\/shooting\/foto$/);
 await expect(page.getByText("Accesso dei fotografi alla serata",{exact:true})).toHaveCount(0);
});

test("a whole batch is uploaded and remains available after reopening the workspace",async({page})=>{
 const f=await fixture(page,{empty:true});const source=await readFile("src/assets/hero-car.jpg");
 await page.goto("/shooting/foto");
 const files=Array.from({length:20},(_,i)=>({name:"Batch-"+String(i).padStart(2,"0")+".jpg",mimeType:"image/jpeg",buffer:Buffer.concat([source,Buffer.from([i])])}));
 await page.getByLabel("Scegli le foto della serata",{exact:true}).setInputFiles(files);
 await expect(page.getByRole("status").filter({hasText:"20 di 20 file caricati"})).toBeVisible();
 await expect(page.getByRole("checkbox",{name:/^Seleziona Batch-/})).toHaveCount(20);
 expect(f.rows).toHaveLength(20);expect(f.puts).toBe(20);
 await page.reload();await expect(page.getByRole("checkbox",{name:/^Seleziona Batch-/})).toHaveCount(20);
});
