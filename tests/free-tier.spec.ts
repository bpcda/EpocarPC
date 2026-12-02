import {expect,test} from "@playwright/test";
import {mkdir,readFile,writeFile} from "node:fs/promises";
function session(){const user={id:"10000000-0000-4000-8000-000000000001",email:"test@example.invalid",aud:"authenticated",role:"authenticated",app_metadata:{},user_metadata:{}};const exp=Math.floor(Date.now()/1000)+3600;const encode=(value:object)=>Buffer.from(JSON.stringify(value)).toString("base64url");return {access_token:[encode({alg:"HS256"}),encode({sub:user.id,exp,role:user.role}),"synthetic"].join("."),refresh_token:"synthetic",expires_at:exp,expires_in:3600,token_type:"bearer",user};}
for(const width of [390,768,1440])test(`free tier · lazy routes, public calendar and dashboard · ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:950});const errors:string[]=[];page.on("pageerror",error=>errors.push(error.message));
 const loaded:string[]=[];page.on("request",request=>{if(request.url().endsWith(".js"))loaded.push(request.url());});
 const login=session();let logged=false;const tables:string[]=[];
 await page.addInitScript(value=>localStorage.setItem("sb-shooting-auth-token",JSON.stringify(value)),login);
 await page.route("https://shooting.invalid/**",async route=>{
  const path=new URL(route.request().url()).pathname;let json:unknown=[];
  if(path==="/auth/v1/user")json=login.user;
  if(path.endsWith("/user_roles"))json=[{role:"admin"}];
  if(path.startsWith("/rest/v1/"))tables.push(path);
  if(path.endsWith("/admin_list_users"))json=[{user_id:"20000000-0000-4000-8000-000000000002",email:"demo@example.invalid",first_name:"Mario",last_name:"Demo",roles:["ordinary"],created_at:"2026-01-01T10:00:00Z",total_count:1}];
  if(path.endsWith("/admin_list_role_audit"))json=[];
  await route.fulfill({json});
 });
 await page.goto("/");await expect(page.locator("main")).toBeVisible();
 expect(loaded.some(url=>/AdminDashboard-|Consiglio-|RichTextEditor-|ShootingAgenda-/.test(url))).toBe(false);
 await page.goto("/eventi");await page.getByRole("button",{name:"Segui il calendario EPOCAR"}).click();
 const dialog=page.getByRole("dialog");await expect(dialog).toContainText("non prenota un posto");await expect(dialog.getByRole("link",{name:"Aggiungi ad Apple Calendar"})).toHaveAttribute("href","webcal://epocarpc.com/calendario/eventi.ics");
 expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);await page.keyboard.press("Escape");
 tables.length=0;await page.goto("/admin?tab=users");await expect(page.getByText("Mario Demo")).toBeVisible();logged=true;
 expect(tables.some(path=>path.endsWith("/events")||path.endsWith("/articles"))).toBe(false);
 if(width<768)expect(await page.locator("td[data-label='Ruoli']").evaluate(el=>getComputedStyle(el).display)).toBe("block");
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await mkdir("work/cost-audit/screens",{recursive:true});await page.screenshot({path:`work/cost-audit/screens/users-${width}.png`,fullPage:true});
 expect(errors).toEqual([]);expect(logged).toBe(true);
 await writeFile(`work/cost-audit/network-${width}.json`,JSON.stringify({scripts:loaded,private_tables:tables},null,2));
});
test("gallery uses a pre-generated thumbnail and fetches the original only when opened",async({page})=>{
 const images:string[]=[];await page.route("https://shooting.invalid/**",route=>route.fulfill({json:[]}));
 const base="https://shooting.invalid/storage/v1/object/public/gallery/";
 await page.route("**/media/gallery.json?*",route=>route.fulfill({json:{images:[{id:"1",image_url:base+"original.jpg",thumbnail_url:base+"thumb.webp",alt_text:"Auto di prova",sort_order:0}]}}));
 await page.route(base+"**",route=>{images.push(route.request().url());return route.fulfill({path:"src/assets/hero-car.jpg",contentType:"image/jpeg"});});
 await page.goto("/gallery");await expect(page.getByRole("button",{name:"Auto di prova"})).toBeVisible();
 await expect.poll(()=>images).toEqual([base+"thumb.webp"]);expect(images.some(url=>url.includes("render/image"))).toBe(false);
 await page.getByRole("button",{name:"Auto di prova"}).click();await expect.poll(()=>images.includes(base+"original.jpg")).toBe(true);
});

test("sign-in keeps credentials after an unavailable service and allows retry",async({page})=>{
 let attempts=0;const login=session();
 await page.route("https://shooting.invalid/**",async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==="/auth/v1/token"){
   attempts++;if(attempts===1){await new Promise(resolve=>setTimeout(resolve,150));return route.fulfill({status:503,json:{message:"internal database private details"}});}return route.fulfill({json:login});
  }
  if(path==="/auth/v1/user")return route.fulfill({json:login.user});
  return route.fulfill({json:path.endsWith("/user_roles")?[{role:"ordinary"}]:[]});
 });
 await page.goto("/auth");await page.getByLabel("Email",{exact:true}).fill("test@example.invalid");await page.getByLabel("Password",{exact:true}).fill("password-sintetica");
 const send=page.locator('button[type="submit"]');await send.click();await expect(send).toBeDisabled();await expect(send).toBeEnabled();
 await expect(page.getByLabel("Email",{exact:true})).toHaveValue("test@example.invalid");await expect(page.locator("body")).not.toContainText("internal database private details");
 await send.click();await expect(page).toHaveURL(/account/);
});
test("ordinary accounts cannot open admin pages or enter a sign-in redirect loop",async({page})=>{
 const login=session();await page.addInitScript(value=>localStorage.setItem("sb-shooting-auth-token",JSON.stringify(value)),login);
 await page.route("https://shooting.invalid/**",route=>{const path=new URL(route.request().url()).pathname;return route.fulfill({json:path==="/auth/v1/user"?login.user:path.endsWith("/user_roles")?[{role:"ordinary"}]:[]});});
 await page.goto("/admin");await expect(page).toHaveURL(/account/);await expect(page.getByRole("heading",{name:"Gestione sito"})).toHaveCount(0);
});

test("gallery upload creates a thumbnail and reconciles an uncertain metadata write",async({page})=>{
 await page.setViewportSize({width:390,height:950});const login=session();await page.addInitScript(value=>localStorage.setItem("sb-shooting-auth-token",JSON.stringify(value)),login);
 const uploads:{path:string,bytes:number}[]=[];const rows:Record<string,unknown>[]=[];let writes=0;let failThumb=true;
 await page.route("https://shooting.invalid/**",async route=>{
  const request=route.request(),url=new URL(request.url()),path=url.pathname;let json:unknown=[];
  if(path==="/auth/v1/user")json=login.user;
  if(path.endsWith("/user_roles"))json=[{role:"admin"}];
  if(path.startsWith("/storage/v1/object/gallery/")){
   expect(request.method()).not.toBe("DELETE");
   expect(request.headers()["x-upsert"]).not.toBe("true");
   uploads.push({path,bytes:request.postDataBuffer()?.length??0});if(path.endsWith("thumb.webp")&&failThumb){failThumb=false;return route.fulfill({status:503,json:{message:"temporarily unavailable"}});}
   return route.fulfill({status:409,json:{statusCode:"409",error:"Duplicate",message:"The resource already exists"}});
  }
  if(path.endsWith("/gallery_images")){
   if(request.method()==="POST"){writes++;const row=request.postDataJSON();rows.push(row);return route.fulfill({status:503,json:{message:"temporarily unavailable"}});}
   if(request.method()==="HEAD")return route.fulfill({headers:{"content-range":`0-0/${rows.length}`},body:""});
   if(url.searchParams.get("select")==="sort_order")json=[];
   else if(url.searchParams.has("id"))json=rows.filter(row=>"eq."+row.id===url.searchParams.get("id"));
  }
  return route.fulfill({json});
 });
 await page.goto("/admin?tab=gallery");await page.getByRole("button",{name:"Aggiungi immagini"}).click();
 const choose=page.waitForEvent("filechooser");await page.getByRole("button",{name:"Seleziona immagini per la gallery"}).click();await (await choose).setFiles("src/assets/hero-car.jpg");
 await page.getByRole("button",{name:"Carica 1 immagine"}).click();await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();expect(writes).toBe(0);
 await page.getByRole("button",{name:"Carica 1 immagine"}).click();await expect(page.getByRole("dialog")).toBeHidden();
 await expect(page.getByRole("status").filter({hasText:"1 immagini caricate"})).toBeVisible();expect(writes).toBe(1);expect(uploads).toHaveLength(4);expect(uploads[0].path).toBe(uploads[2].path);expect(uploads[1].path).toBe(uploads[3].path);expect(uploads[0].path).toContain("original.jpg");expect(uploads[1].path).toContain("thumb.webp");expect(uploads[1].bytes).toBeLessThan((await readFile("src/assets/hero-car.jpg")).length);expect(rows[0].thumbnail_url).toBeTruthy();
});
