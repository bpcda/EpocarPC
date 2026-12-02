import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { slotLabel, type ShootingSlot } from "./ShootingSlotGenerator";

export default function ShootingManualBooking({ slots, occupied, save, initialSlot = "" }: {
  initialSlot?: string;
  slots: ShootingSlot[];
  occupied: (id: string) => number;
  save: (args: Record<string, unknown>) => Promise<boolean>;
}) {
  const [selectedSlot, setSelectedSlot] = useState(initialSlot);
  const [retryKey, setRetryKey] = useState(() => crypto.randomUUID());
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    if (!slots.some(slot => slot.id === selectedSlot && occupied(slot.id) < slot.capacity)) return;
    const saved = await save({
      p_key: retryKey, p_slot: values.get("slot"),
      p_first_name: values.get("first_name"), p_last_name: values.get("last_name"),
      p_phone: values.get("phone"), p_kind: values.get("kind"),
      p_brand: values.get("brand"), p_model: values.get("model"),
      p_plate: values.get("plate"), p_notes: values.get("notes"),
    });
    if (saved) { form.reset(); setRetryKey(crypto.randomUUID()); setSelectedSlot(""); }
  }
  const available = slots.filter(slot => occupied(slot.id) < slot.capacity);
  return <section className="space-y-4">
    <p className="text-sm">Per chi vi contatta direttamente, senza account. Ogni prenotazione riserva un posto per un veicolo. Conferme e variazioni vanno comunicate al recapito indicato.</p>
    <form className="space-y-3" onSubmit={submit}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>Nome<Input name="first_name" required maxLength={100}/></label>
        <label>Cognome<Input name="last_name" required maxLength={100}/></label>
        <label>Telefono<Input name="phone" type="tel" required maxLength={100}/></label>
        <label>Tipo di veicolo<select name="kind" className="block w-full border border-input bg-background p-2"><option value="auto">Auto</option><option value="moto">Moto</option><option value="vespa">Vespa</option></select></label>
        <label>Marca<Input name="brand" required maxLength={100}/></label>
        <label>Modello<Input name="model" required maxLength={100}/></label>
        <label>Targa (facoltativa)<Input name="plate" maxLength={30}/></label>
        <label>Slot da riservare<select name="slot" className="block w-full border border-input bg-background p-2" required value={selectedSlot} onChange={event => setSelectedSlot(event.target.value)}>
          <option value="">Scegli lo slot</option>
          {available.map(slot => <option key={slot.id} value={slot.id}>{slotLabel(slot)} · {slot.capacity - occupied(slot.id)} posti liberi</option>)}
        </select></label>
      </div>
      <label className="block">Note<textarea className="block w-full border border-input bg-background p-2" name="notes" maxLength={1500}/></label>
      <p className="text-sm">Il blocco del posto non registra consensi: i documenti e le autorizzazioni vanno raccolti separatamente.</p>
      {!available.length && <p role="status">Nessun posto disponibile in questa serata.</p>}
      <Button disabled={!available.some(slot => slot.id === selectedSlot)}>Riserva posto</Button>
    </form>
  </section>;
}
