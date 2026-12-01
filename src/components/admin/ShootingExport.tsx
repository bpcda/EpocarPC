import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { downloadShootingFile, loadShootingExport, shootingExportFilename, shootingExportStates } from "@/lib/shooting-export";

export default function ShootingExport({ day }: { day:string }) {
 const [scope,setScope]=useState("all"),[state,setState]=useState("");
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[progress,setProgress]=useState("");
 const active=useRef(false);
 async function exportFile(format:"pdf"|"xlsx") {
  if(active.current)return;active.current=true;setBusy(true);setMessage("");setProgress("Aggiornamento delle prenotazioni…");
  const selection={day:scope==="day" ? day : null,state};
  try {
   const rows=await loadShootingExport(selection,(done,total)=>setProgress(`Preparazione dati: ${done} di ${total}`));
   setProgress("Generazione "+(format==="pdf"?"PDF":"Excel")+"…");
   const filename=shootingExportFilename(selection)+"."+format;
   if(format==="pdf") {
    const {buildShootingPdf}=await import("@/lib/shooting-export-pdf");
    const doc=await buildShootingPdf(rows,selection);downloadShootingFile(doc.output("blob"),filename);
   } else {
    const {buildShootingWorkbook}=await import("@/lib/shooting-export-excel");
    const bytes=await buildShootingWorkbook(rows,selection);
    downloadShootingFile(new Blob([Uint8Array.from(bytes).buffer],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}),filename);
   }
   setMessage(`Prenotazioni esportate: ${rows.length} · ${format==="pdf"?"PDF":"Excel"}.`);
  }catch(e){
   const known=["Impossibile aggiornare le prenotazioni. Riprova.","Nessuna prenotazione da esportare con queste scelte.","Esportazione non completata: impossibile leggere una o più targhe. Nessun file generato. Riprova.","Risorse PDF non disponibili. Riprova."];
   setMessage(e instanceof Error && known.includes(e.message) ? e.message : "Esportazione non completata. Riprova; nessun file è stato generato.");
  }finally{active.current=false;setBusy(false);setProgress("");}
 }
 return <fieldset disabled={busy} className="min-w-0 border bg-card p-5 space-y-4" aria-label="Esporta prenotazioni shooting">
  <legend className="font-headline text-2xl px-1">Esporta prenotazioni</legend>
  <p className="text-sm text-muted-foreground">Nome, cognome, veicolo, targa, data, slot e stato. Include anche le prenotazioni manuali. La scelta qui sotto è indipendente dai filtri dell’elenco.</p>
  <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto]">
   <label className="min-w-0">Serate da esportare<select className="block w-full min-h-11 border border-input bg-background p-2" value={scope} onChange={e=>setScope(e.target.value)}><option value="all">Tutte le serate</option><option value="day">Serata selezionata · {day.split("-").reverse().join("/")}</option></select></label>
   <label className="min-w-0">Stato da esportare<select className="block w-full min-h-11 border border-input bg-background p-2" value={state} onChange={e=>setState(e.target.value)}><option value="">Tutti gli stati</option>{Object.entries(shootingExportStates).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
   <Button type="button" variant="outline" onClick={()=>exportFile("pdf")}>Esporta PDF</Button>
   <Button type="button" variant="outline" onClick={()=>exportFile("xlsx")}>Esporta Excel</Button>
  </div>
  {(progress||message) && <p role="status" className="text-sm">{progress||message}</p>}
 </fieldset>;
}
