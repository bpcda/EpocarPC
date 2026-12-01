import { readFileSync,mkdirSync,writeFileSync } from "node:fs";
import JSZip from "jszip";
import { afterEach,beforeEach,expect,it,vi } from "vitest";
import { loadShootingExport,shootingExportRows,type ShootingExportScope } from "@/lib/shooting-export";
import { buildShootingWorkbook } from "@/lib/shooting-export-excel";
import { buildShootingPdf } from "@/lib/shooting-export-pdf";

const api=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({supabase:api}));
const slot="10000000-0000-4000-8000-000000000001";
const request=(n:number,extra={})=>({id:"20000000-0000-4000-8000-"+String(n).padStart(12,"0"),day:"2026-12-03",assigned_day:"2026-12-17",slot_id:slot,first_name:"Mario",last_name:"Rossi",kind:"auto",brand:"Fiat",model:"500",state:"confirmed",...extra});
const agenda=(requests=[request(1)])=>({slots:[{id:slot,day:"2026-12-17",starts:"19:30:00",duration_minutes:20}],requests});
const all:ShootingExportScope={day:null,state:""};
beforeEach(()=>vi.clearAllMocks());
afterEach(()=>vi.unstubAllGlobals());
it("uses the assigned day and slot, includes manual bookings and missing names, and sorts by day/time",()=>{
 const rows=shootingExportRows(agenda([request(1),request(2,{manual:true,slot_id:null,assigned_day:null,state:"pending",first_name:null,last_name:null}),request(3,{state:"cancelled",slot_id:null})]),all);
 expect(rows.map(r=>r.id)).toEqual([request(2).id,request(1).id,request(3).id]);
 expect(rows[0].values).toContain("Manuale");expect(rows[0].values).toContain("Non indicato");
 expect(rows[1].values.slice(0,2)).toEqual(["17/12/2026","19:30–19:50"]);
 expect(shootingExportRows(agenda([request(1),request(2,{state:"pending"})]),{day:"2026-12-17",state:"confirmed"})).toHaveLength(1);
 expect(shootingExportRows({slots:null,requests:null},all)).toEqual([]);
});
it("reads fresh data and uses the existing audited plate RPC for every exported row",async()=>{
 api.rpc.mockImplementation(async(name:string,args?:{p_id:string})=>name==="shooting_agenda"?{data:agenda([request(1),request(2,{manual:true})]),error:null}:{data:args?.p_id===request(1).id?"AB123CD":null,error:null});
 const progress=vi.fn();const rows=await loadShootingExport(all,progress);
 expect(api.rpc).toHaveBeenCalledWith("shooting_plate",{p_id:request(1).id});
 expect(api.rpc).toHaveBeenCalledWith("shooting_plate",{p_id:request(2).id});
 expect(rows.map(r=>r.values[7])).toEqual(["AB123CD","Non indicata"]);
 expect(progress).toHaveBeenLastCalledWith(2,2);
});
it("fails the whole export if any protected plate read fails and skips reads for empty selections",async()=>{
 api.rpc.mockImplementation(async(name:string)=>name==="shooting_agenda"?{data:agenda(),error:null}:{data:null,error:{message:"private detail"}});
 await expect(loadShootingExport(all)).rejects.toThrow(/Nessun file generato/);
 expect(api.rpc).toHaveBeenCalledTimes(2);
 api.rpc.mockClear();api.rpc.mockResolvedValue({data:{slots:[],requests:[]},error:null});
 await expect(loadShootingExport(all)).rejects.toThrow(/Nessuna prenotazione/);expect(api.rpc).toHaveBeenCalledTimes(1);
});
it("exports every Excel row as text, escapes XML/formulas, and preserves plate zeros",async()=>{
 const rows=shootingExportRows(agenda(Array.from({length:1205},(_,i)=>request(i+1))),all);
 rows[0].values[2]='=HYPERLINK("bad") <&>\u0001';rows[0].values[7]="001234";
 const bytes=await buildShootingWorkbook(rows,all),zip=await JSZip.loadAsync(bytes);
 const sheet=await zip.file("xl/worksheets/sheet1.xml")!.async("string");
 const dom=new DOMParser().parseFromString(sheet,"application/xml");
 expect(dom.querySelector("parsererror")).toBeNull();
 expect(dom.querySelectorAll("sheetData row")).toHaveLength(1208);
 expect(dom.querySelector("autoFilter")?.getAttribute("ref")).toBe("A4:J1209");
 expect(dom.querySelectorAll("f")).toHaveLength(0);
 expect(dom.querySelector('c[r="C5"] t')?.textContent).toBe('=HYPERLINK("bad") <&>');
 expect(dom.querySelector('c[r="H5"]')?.getAttribute("t")).toBe("inlineStr");
 expect(dom.querySelector('c[r="H5"] t')?.textContent).toBe("001234");
 mkdirSync("work/shooting-export-preview",{recursive:true});writeFileSync("work/shooting-export-preview/prenotazioni.xlsx",bytes);
});
it("creates a branded multipage PDF with all operational columns",async()=>{
 vi.stubGlobal("fetch",vi.fn(async(url:string)=>{const bytes=readFileSync(String(url).split("?")[0].replace(/^\//,""));return {ok:true,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};}));
 const rows=shootingExportRows(agenda(Array.from({length:90},(_,i)=>request(i+1,{first_name:i===0?"Èlia":"Mario",model:i===1?"Modello con una descrizione piuttosto lunga da riportare interamente":"500"}))),all);
 for(const row of rows)row.values[7]="AB123CD";
 const pdf=await buildShootingPdf(rows,all,new Date("2026-12-02T10:00:00Z"));
 expect(pdf.getNumberOfPages()).toBeGreaterThan(1);
 mkdirSync("work/shooting-export-preview",{recursive:true});writeFileSync("work/shooting-export-preview/prenotazioni.pdf",new Uint8Array(pdf.output("arraybuffer")));
});
