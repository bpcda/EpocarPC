import { readFileSync,mkdirSync,writeFileSync } from "node:fs";
import { expect,it,vi,afterEach } from "vitest";
import { emptyItinerary,type Itinerary } from "@/lib/itineraries";
import { buildItineraryPdf,itineraryText } from "@/lib/itinerary-pdf";
vi.mock("@/integrations/supabase/client",()=>({supabase:{}}));
afterEach(()=>vi.unstubAllGlobals());
const row=():Itinerary=>({...emptyItinerary(),title:"Tra borghi e colline",slug:"borghi-colline",summary:"Un viaggio tra paesaggi, sapori e motori storici.",content:"<p>Un percorso per scoprire la Val Trebbia.</p><ul><li>Partenza con calma</li><li>Sosta nel borgo</li></ul>",area:"Piacenza e Val Trebbia",start:"Piacenza",finish:"Bobbio",vehicles:["auto","vespa"],distance_km:85,duration_minutes:120,map_url:"https://maps.google.com/?q=Bobbio",published:true,revision:1,created_at:"2026-12-01",updated_at:"2026-12-01",source:"community",author_name:"Guida dei colli",stops:[{name:"Borgo medievale",location:"Bobbio",description:"Passeggiata nel centro storico, con una sosta sul ponte.",map_url:"https://example.com/tappa"}],recommendations:[{category:"food",name:"Una sosta in trattoria",location:"Val Trebbia",description:"Un consiglio personale per un pranzo tranquillo.",map_url:"https://example.com/trattoria"},{category:"experience",name:"Visita al museo",location:"Bobbio",description:"Una visita per conoscere la storia della valle.",map_url:""}]});
it("exports paginated branded PDFs with maps, suggestions and Italian text",async()=>{
 vi.stubGlobal("fetch",vi.fn(async(url:string)=>{
  const path=String(url).split("?")[0].replace(/^\//,"");
  const data=readFileSync(path);
  return {ok:true,arrayBuffer:async()=>data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength)};
 }));
 mkdirSync("work/itinerary-pdf-preview",{recursive:true});
 const short=await buildItineraryPdf(row(),{cover:null,now:new Date("2026-12-01T12:00:00Z")});
 expect(short.getNumberOfPages()).toBeGreaterThan(0);
 writeFileSync("work/itinerary-pdf-preview/short.pdf",new Uint8Array(short.output("arraybuffer")));
 const longRow={...row(),title:"L’itinerario delle città: perché partire insieme",content:"<p>"+("Città, qualità, più libertà: un viaggio da condividere. ".repeat(120))+"</p>",stops:Array.from({length:50},(_,i)=>({name:"Tappa "+(i+1),location:"Un borgo da scoprire",description:"Un luogo speciale. ".repeat(25),map_url:"https://example.com/tappa/"+i}))};
 const long=await buildItineraryPdf(longRow,{cover:null});
 expect(long.getNumberOfPages()).toBeGreaterThan(5);
 writeFileSync("work/itinerary-pdf-preview/long.pdf",new Uint8Array(long.output("arraybuffer")));
 expect(itineraryText("<p>Città &amp; qualità</p><script>hidden</script><ul><li>Prima</li></ul>")).toEqual(["Città & qualità","• Prima"]);
 await expect(buildItineraryPdf({...row(),published:false},{cover:null})).rejects.toThrow(/pubblicati/);
});
