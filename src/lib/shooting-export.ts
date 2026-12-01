import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

const db: SupabaseClient = supabase;
const slotSchema = z.object({ id: z.string().uuid(), day: z.string(), starts: z.string(), duration_minutes: z.number().optional() });
const requestSchema = z.object({
 id: z.string().uuid(), day: z.string(), assigned_day: z.string().nullish(), slot_id: z.string().nullish(),
 first_name: z.string().nullish(), last_name: z.string().nullish(), kind: z.string(),
 brand: z.string(), model: z.string(), state: z.enum(["pending","confirmed","cancelled"]), manual: z.boolean().optional(),
});
const agendaSchema = z.object({
 slots: z.array(slotSchema).nullish().transform(value => value ?? []),
 requests: z.array(requestSchema).nullish().transform(value => value ?? []),
});
export const shootingExportStates = { pending: "In attesa", confirmed: "Confermata", cancelled: "Annullata" } as const;
export type ShootingExportScope = { day: string | null; state: string };
export const shootingExportHeaders = ["Data", "Slot", "Nome", "Cognome", "Tipo veicolo", "Marca", "Modello", "Targa", "Stato", "Origine"];
export type ShootingExportRow = { id: string; day: string; starts: string; values: string[] };
export function shootingExportRows(input: unknown, scope: ShootingExportScope): ShootingExportRow[] {
 const data = agendaSchema.parse(input);
 const slots = new Map(data.slots.map(slot => [slot.id,slot]));
 return data.requests.map(request => {
  const slot = request.slot_id ? slots.get(request.slot_id) : undefined;
  const day = slot?.day ?? request.assigned_day ?? request.day;
  const starts = slot?.starts.slice(0,5) ?? "";
  let time = request.state === "pending" ? "Da assegnare" : "Non assegnato";
  if(slot) {
   const [hours,minutes] = slot.starts.split(":").map(Number);
   const end = hours * 60 + minutes + (slot.duration_minutes ?? 15);
   time = starts + "–" + [Math.floor(end / 60) % 24,end % 60].map(value => String(value).padStart(2,"0")).join(":");
  }
  return { id: request.id, day, starts, state: request.state, values: [
   day.split("-").reverse().join("/"),time,request.first_name || "Non indicato",request.last_name || "Non indicato",
   ({ auto:"Auto",moto:"Moto",vespa:"Vespa" } as Record<string,string>)[request.kind] ?? request.kind,
   request.brand,request.model,"",shootingExportStates[request.state],request.manual ? "Manuale" : "Sito",
  ] };
 }).filter(row => (!scope.day || row.day === scope.day) && (!scope.state || row.state === scope.state))
 .sort((a,b) => a.day.localeCompare(b.day) || (a.starts || "99:99").localeCompare(b.starts || "99:99") ||
  a.values[3].localeCompare(b.values[3],"it") || a.values[2].localeCompare(b.values[2],"it") || a.id.localeCompare(b.id));
}
export async function loadShootingExport(scope: ShootingExportScope, progress: (done:number,total:number)=>void = () => {}) {
 const result = await db.rpc("shooting_agenda");
 if(result.error) throw new Error("Impossibile aggiornare le prenotazioni. Riprova.");
 const rows = shootingExportRows(result.data,scope);
 if(!rows.length) throw new Error("Nessuna prenotazione da esportare con queste scelte.");
 let next = 0,done = 0,failed = false;
 progress(0,rows.length);
 // Keep access audited by the existing admin-only RPC, with bounded parallel requests.
 await Promise.all(Array.from({ length: Math.min(3,rows.length) },async () => {
  while(next < rows.length && !failed) {
   const row = rows[next++];
   try {
    const plate = await db.rpc("shooting_plate",{ p_id: row.id });
    if(plate.error || (plate.data !== null && typeof plate.data !== "string")) throw new Error("plate");
    row.values[7] = plate.data || "Non indicata";
    progress(++done,rows.length);
   } catch { failed = true; }
  }
 }));
 if(failed) throw new Error("Esportazione non completata: impossibile leggere una o più targhe. Nessun file generato. Riprova.");
 return rows;
}
export function shootingExportTitle(scope: ShootingExportScope) {
 return (scope.day ? scope.day.split("-").reverse().join("/") : "Tutte le serate") + " · " +
  (shootingExportStates[scope.state as keyof typeof shootingExportStates] ?? "Tutti gli stati");
}
export function shootingExportFilename(scope: ShootingExportScope) {
 return "Epocar_Shooting_" + (scope.day ?? "tutte-le-serate") + "_" + (scope.state || "tutti");
}
export function downloadShootingFile(blob: Blob, filename: string) {
 const url=URL.createObjectURL(blob),link=document.createElement("a");
 link.href=url;link.download=filename;document.body.append(link);link.click();link.remove();
 setTimeout(()=>URL.revokeObjectURL(url),30_000);
}
