import { useState } from "react";
import { ChevronDown, Plus, UserPlus } from "lucide-react";
import type { RequestRow } from "@/hooks/use-shooting-agenda";
import type { SlotAvailability } from "@/lib/shooting-availability";
import { Button } from "@/components/ui/button";
import { slotLabel } from "./ShootingSlotGenerator";

export default function ShootingSlotGrid({ slots, requests, cancelled, pending, manual, assign, details }: {
  slots: SlotAvailability[]; requests: RequestRow[]; cancelled: boolean; pending: number;
  manual: (id: string) => void; assign: (id: string) => void; details: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  if (!slots.length) return <p className="border border-dashed p-6 text-center text-muted-foreground">Nessuno slot configurato per questa serata. Usa “Configura slot e capienza” per aggiungerli.</p>;
  return <div className="grid items-start gap-4 lg:grid-cols-2 min-[1440px]:grid-cols-3">
    {slots.map(slot => {
      const available = !cancelled && slot.remaining > 0 && slot.capacity > 0;
      const status = cancelled ? "Serata annullata" : slot.capacity === 0 ? "Non disponibile" : slot.remaining === 0 ? "Completo" : "Disponibile";
      const bookings = requests.filter(r => r.slot_id === slot.id);
      return <article key={slot.id} aria-label={`Slot ${slotLabel(slot)}`} className="min-w-0 overflow-hidden border bg-card shadow-sm">
        <div className={`space-y-3 border-t-4 p-4 ${available ? "border-primary" : "border-muted-foreground/40"}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-headline text-2xl">{slotLabel(slot)}</h3>
            <span className={`rounded-sm px-2 py-1 text-xs font-semibold ${available ? "bg-primary/10 text-primary" : "bg-secondary text-muted-foreground"}`}>{status}</span>
          </div>
          <div><p className={`text-2xl font-semibold tabular-nums ${available ? "text-primary" : "text-muted-foreground"}`}>{cancelled ? "Prenotazioni chiuse" : `${slot.remaining} ${slot.remaining === 1 ? "posto libero" : "posti liberi"}`}</p>
            <p className="mt-1 text-sm text-muted-foreground">{slot.occupied} occupati su {slot.capacity}</p></div>
          <Button type="button" variant="ghost" className="w-full justify-between px-0 lg:hidden" aria-expanded={expanded === slot.id} aria-controls={`slot-${slot.id}`} onClick={() => setExpanded(expanded === slot.id ? null : slot.id)}>
            {expanded === slot.id ? "Nascondi prenotazioni" : "Prenotazioni e azioni"}<ChevronDown className={`h-4 w-4 ${expanded === slot.id ? "rotate-180" : ""}`} />
          </Button>
        </div>
        <div id={`slot-${slot.id}`} className={`${expanded === slot.id ? "block" : "hidden"} border-t p-4 lg:block`}>
          {bookings.length ? <ul className="divide-y">{bookings.map(r => <li key={r.id} className="flex min-w-0 items-center justify-between gap-2 py-3 first:pt-0">
            <div className="min-w-0 break-words"><p className="font-semibold">{[r.first_name, r.last_name].filter(Boolean).join(" ") || "Partecipante"}</p><p className="text-sm text-muted-foreground">{r.brand} {r.model}</p>{r.manual && <p className="text-xs text-muted-foreground">Prenotazione manuale</p>}</div>
            <Button type="button" size="sm" variant="outline" aria-label={`Dettagli ${r.first_name ?? ""} ${r.last_name ?? ""} ${r.brand} ${r.model}`} onClick={() => details(r.id)}>Dettagli</Button>
          </li>)}</ul> : <p className="pb-4 text-sm text-muted-foreground">Nessuna prenotazione assegnata.</p>}
          {!cancelled && <div className="grid gap-2 border-t pt-3">
            <Button type="button" variant="outline" className="h-auto min-h-10 whitespace-normal" disabled={!available || !pending} onClick={() => assign(slot.id)}><UserPlus className="mr-2 h-4 w-4 shrink-0" />Assegna richiesta in attesa</Button>
            <Button type="button" variant="outline" className="h-auto min-h-10 whitespace-normal" disabled={!available} onClick={() => manual(slot.id)}><Plus className="mr-2 h-4 w-4 shrink-0" />Prenotazione manuale</Button>
          </div>}
        </div>
      </article>;
    })}
  </div>;
}
