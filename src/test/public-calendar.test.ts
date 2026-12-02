// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import handler,{calendarText} from "../../api/events-calendar.js";
import gallery from "../../api/gallery.js";
const id=(n:number)=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const event=(n=1)=>({id:id(n),title:"Raduno EPOCAR",description:"<p>Incontro, motori; passione</p>",location:"Piacenza",starts:"2026-03-29T08:30:00Z",ends:null,changed_at:"2026-01-01T10:00:00Z",revision:2,cancelled:false});
function response(){return {code:200,headers:{} as Record<string,string>,body:"",status(code:number){this.code=code;return this;},setHeader(k:string,v:string){this.headers[k]=v;return this;},end(body?:string){this.body=body??"";return this;}};}
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
it("encodes a stable public calendar, folds UTF-8 lines and hides cancelled descriptions",()=>{
 const text=calendarText([event(),{...event(2),cancelled:true,title:"Private",description:"Private"},{...event(3),title:"à🚗".repeat(60)+"\nEND:VEVENT"}]);
 expect(text).toContain(`UID:${id(1)}@epocarpc.com`);expect(text).toContain("DTSTART:20260329T083000Z");expect(text).toContain("SEQUENCE:2");expect(text).not.toContain("DTEND");
 expect(text).toContain("STATUS:CANCELLED");expect(text).not.toContain("Private");expect(text).not.toContain("<p>");expect(text).toContain("Incontro\\, motori\\; passione");
 for(const line of text.split("\r\n"))expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
 expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(3);
});
it("loads all pages and advertises a 15 minute shared cache, with stable conditional responses",async()=>{
 vi.stubEnv("VITE_SUPABASE_URL","https://calendar.invalid");vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY","public-key");
 const fetcher=vi.fn().mockResolvedValueOnce({ok:true,json:async()=>Array.from({length:200},(_,i)=>event(i+1))}).mockResolvedValueOnce({ok:true,json:async()=>[event(201)]});vi.stubGlobal("fetch",fetcher);
 const res=response();await handler({method:"GET",headers:{}},res);
 expect(res.code).toBe(200);expect(res.headers["Cache-Control"]).toContain("s-maxage=900");expect(res.body.match(/BEGIN:VEVENT/g)).toHaveLength(201);expect(fetcher.mock.calls[1][0].searchParams.get("_after")).toBe(id(200));
 fetcher.mockResolvedValue({ok:true,json:async()=>[event()]});const first=response();await handler({method:"GET",headers:{}},first);
 const second=response();await handler({method:"GET",headers:{"if-none-match":first.headers.ETag}},second);expect(second.code).toBe(304);expect(second.body).toBe("");
});
it("does not publish an empty feed or cache an upstream failure",async()=>{
 vi.stubEnv("VITE_SUPABASE_URL","https://calendar.invalid");vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY","public-key");vi.stubGlobal("fetch",vi.fn().mockResolvedValue({ok:false}));
 const res=response();await handler({method:"GET",headers:{}},res);expect(res.code).toBe(503);expect(res.headers["Cache-Control"]).toBe("no-store");expect(res.body).not.toContain("VCALENDAR");
});
it("rejects malformed or unordered calendar pages",async()=>{
 vi.stubEnv("VITE_SUPABASE_URL","https://calendar.invalid");vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY","public-key");vi.stubGlobal("fetch",vi.fn().mockResolvedValue({ok:true,json:async()=>[event(2),event(1)]}));
 const res=response();await handler({method:"GET",headers:{}},res);expect(res.code).toBe(503);
 expect(()=>calendarText([{...event(),ends:"2020-01-01"}])).toThrow();
});
it("caches only public gallery metadata and validates the requested range",async()=>{
 vi.stubEnv("VITE_SUPABASE_URL","https://calendar.invalid");vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY","public-key");const fetcher=vi.fn().mockResolvedValue({ok:true,json:async()=>[{id:id(1),image_url:"https://calendar.invalid/original.jpg",thumbnail_url:null,alt_text:"Auto",sort_order:0,uploaded_by:"private-actor"}]});vi.stubGlobal("fetch",fetcher);
 const res=response();await gallery({method:"GET",headers:{},query:{from:"0",to:"19"}},res);expect(res.code).toBe(200);expect(res.body).not.toContain("private-actor");expect(res.headers["Cache-Control"]).toContain("s-maxage=300");expect(fetcher.mock.calls[0][0].searchParams.get("select")).not.toContain("uploaded_by");
 const bad=response();await gallery({method:"GET",headers:{},query:{from:"-1"}},bad);expect(bad.code).toBe(400);expect(fetcher).toHaveBeenCalledTimes(1);
});
