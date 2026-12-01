import { useRef, useState } from "react";
import { FileDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { loadItinerary } from "@/lib/itineraries";

export default function ItineraryPdfButton({ slug }: { slug: string }) {
 const active=useRef(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 async function download(){
  if(active.current)return;active.current=true;setBusy(true);setError("");
  try{
   const row=await loadItinerary(slug);
   if(!row?.published)throw new Error("Questo itinerario non è più disponibile.");
   const {downloadItineraryPdf}=await import("@/lib/itinerary-pdf");
   await downloadItineraryPdf(row);
  }catch(e){setError(e instanceof Error && e.message==="Questo itinerario non è più disponibile." ? e.message : "PDF non disponibile. Riprova tra poco.");}
  finally{active.current=false;setBusy(false);}
 }
 return <div><Button variant="outline" className="min-h-11 h-auto whitespace-normal" disabled={busy} onClick={download}><FileDown aria-hidden="true" />{busy?"Preparazione PDF…":"Scarica PDF"}</Button>{error && <p role="alert" className="mt-2 text-sm">{error}</p>}</div>;
}
