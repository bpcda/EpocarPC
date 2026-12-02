// Read-only inventory and local simulation. Never uploads, changes rows, or reads private buckets.
import { readFile } from "node:fs/promises";
import { resolve,sep,extname } from "node:path";
const args=process.argv.slice(2),option=name=>{const i=args.indexOf(name);return i<0?undefined:args[i+1];};
const host=process.env.VITE_SUPABASE_URL,key=process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const sample=option("--sample"),input=option("--input");
if(key){
 let publicKey=key.startsWith("sb_publishable_");
 try{publicKey ||= JSON.parse(Buffer.from(key.split(".")[1],"base64url").toString()).role === "anon";}catch{/* opaque key */}
 if(!publicKey)throw new Error("Only an anonymous/public key is accepted. Never use a service key.");
}
let rows=[];
if(sample){
 const file=resolve(sample),allowed=[resolve("src/assets")+sep,resolve("public")+sep];
 if(!allowed.some(root=>file.startsWith(root))||![".jpg",".jpeg",".png",".webp"].includes(extname(file).toLowerCase()))throw new Error("Use a public repository photo for --sample");
 rows=[{id:"local-public-sample",sample:file}];
}else if(input){rows=JSON.parse(await readFile(input,"utf8"));}
else{
 if(!host||new URL(host).hostname!=="cgbaunizlqqhctiiogok.supabase.co"||!key)throw new Error("Configure the external EPOCAR public URL/key or use --input/--sample. No service key needed.");
 for(let offset=0;;offset+=200){const url=new URL("/rest/v1/gallery_images",host);url.searchParams.set("select","id,image_url");url.searchParams.set("order","id.asc");url.searchParams.set("offset",String(offset));url.searchParams.set("limit","200");const response=await fetch(url,{headers:{apikey:key},signal:AbortSignal.timeout(8000)});if(!response.ok)throw new Error("Public metadata unavailable");const page=await response.json();if(!Array.isArray(page))throw new Error("Invalid metadata");rows.push(...page);if(page.length<200)break;}
}
if(!Array.isArray(rows))throw new Error("Expected a public gallery array");
const simulate=!!sample||args.includes("--simulate");let browser;
if(simulate){const {chromium}=await import("@playwright/test");browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});}
const report={mode:simulate?"local-simulation-no-writes":"inventory-no-writes",files:[],skipped:0,original_bytes_read:0,thumbnail_bytes_simulated:0};
try{
 for(const row of rows){
  const local=sample?row.sample:undefined;
  let source;
  if(!local){try{source=new URL(row.image_url);if(!host||source.origin!==new URL(host).origin||!source.pathname.startsWith("/storage/v1/object/public/gallery/")||source.search||source.hash||decodeURIComponent(source.pathname).split("/").includes("..")){report.skipped++;continue;}}catch{report.skipped++;continue;}}
  const item={id:row.id,source:local||source.href};
  if(simulate){
   let buffer;if(local)buffer=await readFile(local);else{const response=await fetch(source,{redirect:"error",signal:AbortSignal.timeout(15000)});if(!response.ok)throw new Error("Public image unavailable");buffer=Buffer.from(await response.arrayBuffer());}
   if(buffer.length>25*1024*1024)throw new Error("Public photo exceeds simulation size limit");
   report.original_bytes_read+=buffer.length;const page=await browser.newPage();
   try{const size=await page.evaluate(async base64=>{const response=await fetch("data:application/octet-stream;base64,"+base64);const bitmap=await createImageBitmap(await response.blob());const scale=Math.min(1,600/Math.max(bitmap.width,bitmap.height));const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));canvas.getContext("2d").drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/webp",0.78));return {width:canvas.width,height:canvas.height,bytes:blob.size};},buffer.toString("base64"));Object.assign(item,{original_bytes:buffer.length,thumbnail:size});report.thumbnail_bytes_simulated+=size.bytes;}finally{await page.close();}
  }
  report.files.push(item);
 }
 console.log(JSON.stringify(report,null,2));
}finally{await browser?.close();}
