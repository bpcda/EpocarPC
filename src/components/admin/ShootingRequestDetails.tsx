import { useState, type FormEvent } from "react";
import type { RequestRow } from "@/hooks/use-shooting-agenda";
import type { SlotAvailability } from "@/lib/shooting-availability";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { slotLabel } from "./ShootingSlotGenerator";

const db: SupabaseClient = supabase;
const mailStates: Record<string, string> = {pending:"In coda",sending:"Invio in corso",sent:"Accettata da Brevo",failed:"Invio fallito",uncertain:"Da verificare",superseded:"Superata"};

export default function ShootingRequestDetails({ request, slots, initialSlot, action }: {
  request: RequestRow; slots: SlotAvailability[]; initialSlot?: string;
  action: (name: string, args: Record<string, unknown>, ids?: string[]) => Promise<boolean>;
}) {
  const [selected, setSelected] = useState(initialSlot ?? request.slot_id ?? "");
  const [revision] = useState(request.revision);
  const [plate, setPlate] = useState<string | null>(null);
  const [plateBusy, setPlateBusy] = useState(false);
  const [plateError, setPlateError] = useState("");
  const canSelect = slots.some(slot => slot.id === selected && (slot.remaining > 0 || slot.id === request.slot_id));
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSelect) return;
    await action("shooting_schedule", {p_id:request.id,p_revision:revision,p_slot:selected}, [request.id]);
  }
  async function showPlate() {
    if (plate !== null) { setPlate(null); return; }
    setPlateBusy(true); setPlateError("");
    try {
      const result = await db.rpc("shooting_plate", {p_id:request.id});
      if (result.error) throw new Error("Targa non disponibile.");
      setPlate(result.data || "Non indicata");
    } catch { setPlateError("Targa non disponibile. Riprova."); }
    finally { setPlateBusy(false); }
  }
  return <div className="min-w-0 space-y-4 break-words">
    <div><p className="font-semibold">{request.first_name} {request.last_name}</p><p>{request.brand} {request.model} · {request.kind}</p><p className="text-sm">{request.manual ? request.phone : request.email}</p></div>
    {request.manual && <p className="border-l-2 border-primary pl-3 text-sm">Prenotazione manuale · Contattare direttamente il partecipante per conferme e variazioni.</p>}
    <p className="text-sm">Preferenza: {request.preferred?.slice(0,5) || "Indifferente"} · {request.day.split("-").reverse().join("/")}</p>
    {request.notes && <div className="bg-secondary p-3"><h4 className="text-sm font-semibold">Note</h4><p className="whitespace-pre-wrap text-sm">{request.notes}</p></div>}
    <p className="text-sm">{request.manual ? "Consensi da raccogliere separatamente." : `Uso immagini personale: ${request.image_permission ? "autorizzato nei limiti indicati" : "non autorizzato"}`}</p>
    <details className="border-y py-3"><summary className="cursor-pointer text-sm font-semibold">Dati per l’accesso</summary>
      <Button type="button" className="mt-3 h-auto min-h-10 max-w-full whitespace-normal break-all" variant="outline" disabled={plateBusy} onClick={showPlate}>{plateBusy ? "Lettura targa…" : plate !== null ? `${plate} · Nascondi` : "Mostra targa per accesso"}</Button>
      {plateError && <p role="alert" className="mt-2 text-sm">{plateError}</p>}
    </details>
    {request.appointment && <p className="text-sm font-semibold">{request.appointment}</p>}
    {request.revision !== revision && <p role="alert" className="text-sm">La prenotazione è stata aggiornata. Chiudi e riapri i dettagli prima di modificarla.</p>}
    {request.state !== "cancelled" && <form className="space-y-3" onSubmit={submit}>
      <label className="block text-sm font-semibold">Assegna appuntamento<select className="mt-1 block w-full min-w-0 border border-input bg-background p-2 font-normal" name="slot" required value={selected} onChange={event => setSelected(event.target.value)}>
        <option value="">Scegli lo slot concordato</option>
        {slots.map(slot => <option key={slot.id} value={slot.id} disabled={slot.remaining === 0 && slot.id !== request.slot_id}>{slot.day.split("-").reverse().join("/")} · {slotLabel(slot)} · {slot.remaining} posti liberi{slot.id === request.slot_id ? " · Attuale" : slot.remaining === 0 ? " · Completo" : ""}</option>)}
      </select></label>
      <div className="flex flex-wrap gap-2"><Button disabled={!canSelect || request.revision !== revision}>{request.slot_id ? "Modifica appuntamento" : "Conferma appuntamento"}</Button>
        <Button type="button" variant="outline" disabled={request.revision !== revision} onClick={() => {
          if (window.confirm(request.manual ? "Annullare questa prenotazione? Ricorda di avvisare direttamente il partecipante." : "Annullare questa richiesta e avvisare il partecipante?")) {
            void action("shooting_schedule", {p_id:request.id,p_revision:revision,p_slot:null}, [request.id]);
          }
        }}>Annulla richiesta</Button></div>
    </form>}
    <p className="text-xs text-muted-foreground">{request.manual ? "Email automatica non prevista." : `Email: ${mailStates[request.delivery_state] ?? "Da verificare"}`}</p>
  </div>;
}
