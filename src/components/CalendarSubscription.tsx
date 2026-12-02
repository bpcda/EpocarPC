import { useState } from "react";
import { CalendarPlus, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
const feed = "https://epocarpc.com/calendario/eventi.ics";
export default function CalendarSubscription() {
  const [message,setMessage] = useState("");
  return <Dialog><DialogTrigger asChild><Button variant="hero-secondary" className="mb-8 h-auto min-h-11 whitespace-normal"><CalendarPlus className="mr-2 h-4 w-4"/>Segui il calendario EPOCAR</Button></DialogTrigger>
    <DialogContent className="max-h-[90dvh] w-[calc(100%-1rem)] overflow-y-auto">
      <DialogHeader><DialogTitle>Segui il calendario EPOCAR</DialogTitle><DialogDescription>Ricevi gli eventi pubblici e i loro aggiornamenti nel tuo calendario. Seguire il calendario non prenota un posto agli eventi.</DialogDescription></DialogHeader>
      <div className="space-y-5 text-sm">
        <section><h3 className="font-semibold">Google Calendar</h3><p className="my-2">Apri Google Calendar dal browser su computer e conferma l’aggiunta. Se necessario: Altri calendari → Da URL, quindi incolla il collegamento qui sotto.</p><a className="underline" href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(feed)}`} target="_blank" rel="noreferrer">Apri Google Calendar ↗</a></section>
        <section><h3 className="font-semibold">Apple Calendar</h3><p className="my-2">Apri il collegamento e conferma l’iscrizione. Puoi anche scegliere Aggiungi calendario → Aggiungi calendario con iscrizione.</p><a className="underline" href={feed.replace("https:","webcal:")}>Aggiungi ad Apple Calendar</a></section>
        <section><h3 className="font-semibold">Outlook</h3><p className="my-2">In Calendario scegli Aggiungi calendario → Sottoscrivi dal Web, incolla il collegamento e conferma.</p><a className="underline" href="https://outlook.live.com/calendar/" target="_blank" rel="noreferrer">Apri Outlook ↗</a></section>
        <label className="block">Collegamento al calendario<Input className="mt-1" value={feed} readOnly onFocus={event=>event.target.select()}/></label>
        <Button type="button" variant="outline" onClick={async()=>{try{await navigator.clipboard.writeText(feed);setMessage("Collegamento copiato.");}catch{setMessage("Seleziona e copia il collegamento nel campo qui sopra.");}}}><Copy className="mr-2 h-4 w-4"/>Copia collegamento</Button>
        {message && <p role="status">{message}</p>}
        <p className="text-muted-foreground">Gli aggiornamenti dipendono dall’app utilizzata e possono richiedere diverse ore. Per variazioni dell’ultimo momento consulta sempre il sito.</p>
      </div>
    </DialogContent>
  </Dialog>;
}
