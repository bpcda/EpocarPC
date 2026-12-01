// @vitest-environment node
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { expect,it,vi } from "vitest";
import { webcrypto } from "node:crypto";

it("adds private documentary metadata without changing legacy Treasury form downloads",async()=>{
 const source=readFileSync("setup/functions/treasury-sync/index.ts","utf8");
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText.replace(/^import .*supabase.*;$/m,"");
 let handler: (request: Request)=>Promise<Response>=()=>Promise.reject(new Error("not initialized"));
 const secret="a".repeat(40),id="10000000-0000-4000-8000-000000000001";
 const sign=vi.fn(async(path:string)=>({data:{signedUrl:"https://private.invalid/"+path}}));
 const db={
  from:()=>({select:()=>({gte:()=>({eq:async()=>({count:0})})}),insert:()=>Promise.resolve({})}),
  rpc:vi.fn(async(name:string)=>name==="treasury_sync_pending"?{data:[{application_id:id,user_id:"u",status:"submitted",full_name:"Mario Demo",email:"demo@example.invalid",file_path:null,filename:null}],error:null}:{data:[{application_id:id,submitted_at:"2026-12-01",reason:"Assistenza richiesta",evidence_path:"private/request.pdf",evidence_filename:"richiesta.pdf",documented_declarations:["privacy_accepted_at"]}],error:null}),
  storage:{from:vi.fn(()=>({createSignedUrl:sign}))},
 };
 vm.runInNewContext(code,{createClient:()=>db,Deno:{serve:(fn:typeof handler)=>{handler=fn;},env:{get:(k:string)=>k==="TREASURY_SYNC_SECRET"?secret:"synthetic"}},Request,Response,URL,crypto:webcrypto,TextEncoder,Uint8Array,Date,JSON,console,atob,btoa});
 const response=await handler(new Request("https://example.invalid/treasury-sync?action=pending",{headers:{Authorization:"Bearer "+secret,"X-Treasury-Timestamp":new Date().toISOString()}}));
 expect(response.status).toBe(200);
 const data=await response.json();expect(data.applications[0]).toMatchObject({submission_method:"assisted",form:{filename:"richiesta.pdf",file_url:"https://private.invalid/private/request.pdf",file_url_expires_in:600},assistance:{documented_declarations:["privacy_accepted_at"]}});
 expect(db.storage.from).toHaveBeenCalledWith("membership-assistance");expect(sign).toHaveBeenCalledWith("private/request.pdf",600);
});
