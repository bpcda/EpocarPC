import { useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useShootingAgenda } from "@/hooks/use-shooting-agenda";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import ShootingSlotGenerator, { slotLabel } from "./ShootingSlotGenerator";
import { policyWithFile, PolicyDownload, splitPolicy } from "@/components/shooting/PolicyPdf";
import ShootingGalleryPrep from "./ShootingGalleryPrep";
import ShootingExport from "./ShootingExport";
import ShootingManualBooking from "./ShootingManualBooking";
import ShootingSlotGrid from "./ShootingSlotGrid";
import ShootingRequestDetails from "./ShootingRequestDetails";
import { shootingAvailability } from "@/lib/shooting-availability";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Download, Plus, RefreshCw } from "lucide-react";
import { calendarDraft } from "@/lib/shooting-calendar";
import { Button } from "@/components/ui/button";

const db:SupabaseClient = supabase;
const states:Record<string,string> = {pending:"In attesa",confirmed:"Confermata",cancelled:"Annullata"};
type AgendaDialog = {type:"export"} | {type:"manual";slot?:string} | {type:"assign";slot:string} | {type:"request";id:string;slot?:string};
const control = "block w-full border border-input bg-background p-2";
export default function ShootingAgenda({owner}:{owner:string}) {
  const [day,setDay] = useState("2026-12-03");
  const [panel,setPanel] = useState("Agenda");
  const [state,setState] = useState("pending");
  const [vehicle,setVehicle] = useState("");
  const [message,setMessage] = useState("");
  const returnFocus = useRef<HTMLElement | null>(null);
  const [dialog,setDialog] = useState<AgendaDialog | null>(null);
  const [busy,setBusy] = useState(false);
  const query = useShootingAgenda(owner, panel === "Agenda" || panel === "Richieste");
  const data = query.data;
  const cache = useQueryClient();
  const calendarKey = ["shooting-calendar-status", owner];
  const calendar = useQuery({
    queryKey: calendarKey, enabled: !!data, retry: false,
    queryFn: async () => {
      const result = await db.rpc("shooting_calendar_status");
      if (result.error?.code === "PGRST202") return null;
      if (result.error || typeof result.data !== "number") throw new Error("Calendar non disponibile");
      return result.data;
    },
  });
  const sync = useMutation({
    mutationFn: async () => {
      for (let i = 0; i < 40; i++) {
        const result = await db.functions.invoke("shooting-calendar", { body: {} });
        if (result.error) throw new Error("Sincronizzazione non disponibile. Riprova da Agenda.");
        switch (result.data?.state) {
          case "more": continue;
          case "synced": return "Google Calendar aggiornato.";
          case "setup": return "Collega il calendario EPOCAR nelle impostazioni della funzione Supabase.";
          case "access": return "Verifica le credenziali Google e il permesso di modifica del calendario.";
          case "busy": return "Sincronizzazione già in corso. Ricontrolla fra due minuti.";
          default: return "Modifiche da sincronizzare. Riprova da Agenda.";
        }
      }
      return "Restano modifiche da sincronizzare. Premi di nuovo Sincronizza.";
    },
    onSettled: () => cache.invalidateQueries({ queryKey: calendarKey }),
  });
  const syncMessage = sync.isError ? sync.error.message : sync.data;
  async function action(name:string,args:Record<string,unknown>,notifyIds:string[] = []) {
    setBusy(true);
    setMessage("");
    try {
      const result = await db.rpc(name,args);
      if (result.error?.message === "new_version_required") throw new Error("Assegna una nuova versione ai testi e ai PDF prima di salvare.");
      if (result.error?.message === "occupied_slot_change") {
        throw new Error("Il piano cambierebbe uno slot con appuntamenti confermati. Sposta gli appuntamenti prima di modificare quello slot.");
      }
      if (result.error?.code === "PGRST202" && name === "shooting_generate_slots") {
        throw new Error("Per generare gli slot serve l’aggiornamento del database Supabase.");
      }
      if (result.error?.code === "PGRST202" && name === "shooting_create_manual") {
        throw new Error("Per le prenotazioni manuali serve l’aggiornamento del database Supabase.");
      }
      if (result.error?.message === "stale_request") throw new Error("La richiesta è stata aggiornata da un altro operatore. Chiudi e riapri i dettagli.");
      if (result.error?.message === "slot_full") throw new Error("Lo slot è al completo. Aggiorna l’agenda e scegli un altro orario.");
      if (result.error?.message === "retry_conflict") throw new Error("Il tentativo precedente aveva dati diversi. Controlla l’agenda prima di inserire una nuova prenotazione.");
      if (result.error) throw new Error("Verifica disponibilità, versione e dati della serata.");
      if (calendar.data !== null && ["shooting_schedule","shooting_rain","shooting_create_manual"].includes(name)) sync.mutate();
      const deliveries = await sendMessages(notifyIds);
      setMessage(deliveries ? "Salvato. Controlla le email rimaste in coda." : "Modifica salvata.");
      return true;
    } catch (error) { setMessage(error instanceof Error ? error.message : "Operazione non riuscita."); return false; }
    finally { await query.refetch(); setBusy(false); }
  }
  async function sendMessages(ids:string[]) {
    let failed = false;
    for (const id of ids) {
      if (data?.requests.some(r=>r.id===id && r.manual)) continue;
      try { const result = await db.functions.invoke("shooting-receipt",{body:{id}}); if (result.error) failed=true; }
      catch { failed=true; }
    }
    return failed;
  }
  if (!data) return <div role="status">{query.isPending ? "Caricamento agenda…" : "Agenda non disponibile."} <Button variant="outline" onClick={()=>query.refetch()}>Aggiorna</Button></div>;
  const evening=data.evenings.find(e=>e.day===day);
  const availability = shootingAvailability(data.slots, data.requests);
  const daySlots = availability.filter(s => s.day === day).sort((a,b) => a.starts.localeCompare(b.starts));
  const assignable = availability.filter(s => !data.evenings.find(e => e.day === s.day)?.cancelled).sort((a,b) => a.day.localeCompare(b.day) || a.starts.localeCompare(b.starts));
  const rows=data.requests.filter(r=>(r.assigned_day ?? r.day)===day);
  const visible = rows.filter(r=>(!state||state===r.state)&&[r.kind,r.brand,r.model].join(" ").toLowerCase().includes(vehicle.toLowerCase()));
  const pending = rows.filter(r => r.state === "pending");
  const activeRequest = dialog?.type === "request" ? data.requests.find(r => r.id === dialog.id) : undefined;
  const dialogSlot = dialog?.type === "assign" ? daySlots.find(s => s.id === dialog.slot) : undefined;
  const occupied = (id: string) => availability.find(s => s.id === id)?.occupied ?? 0;
  async function dialogAction(name: string, args: Record<string, unknown>, ids: string[] = []) {
    const saved = await action(name,args,ids);
    if (saved) setDialog(null);
    return saved;
  }
  function openDialog(next: AgendaDialog) { if (!dialog) returnFocus.current = document.activeElement as HTMLElement; setMessage(""); setDialog(next); }
  async function settings(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!evening || busy) return;
    const form = new FormData(event.currentTarget);
    const version = String(form.get("version") ?? "").trim();
    const privacyFile = form.get("privacyFile") as File;
    const imageFile = form.get("imageFile") as File;
    if ((privacyFile.size || imageFile.size) && (!version || version === evening.policy_version)) {
      setMessage("Per cambiare un PDF inserisci una nuova versione dei documenti.");
      return;
    }
    setBusy(true);
    try {
      const privacy = await policyWithFile(day, "privacy", String(form.get("privacy")), evening.privacy_text, privacyFile);
      const images = await policyWithFile(day, "images", String(form.get("images")), evening.image_text, imageFile);
      await action("shooting_configure",{p_day:day,p_open:form.has("open"),p_place:form.get("place"),p_version:version,p_privacy:privacy,p_images:images});
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : "Documenti non salvati."); }
    finally { setBusy(false); }
  }
  return <fieldset disabled={busy} className="min-w-0 space-y-5">
    <header className="space-y-5 border-l-4 border-primary bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2"><h2 className="font-headline text-3xl">Agenda shooting</h2>
          <label className="block text-sm font-semibold">Serata<select className={control} value={day} onChange={e=>{setDay(e.target.value);setDialog(null);setMessage("");}}>{data.evenings.map(e=><option key={e.day} value={e.day}>{e.day.split("-").reverse().join("/")}</option>)}</select></label>
          <p className="text-sm text-muted-foreground">{evening?.cancelled ? "Serata annullata" : evening?.accepting ? "Raccolta aperta" : "Raccolta chiusa"}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {evening && !evening.cancelled && <Button type="button" variant="outline" className="h-auto min-h-10 whitespace-normal" onClick={() => openDialog({type:"manual"})}><Plus className="mr-2 h-4 w-4"/>Aggiungi prenotazione manuale</Button>}
          <Button type="button" variant="outline" onClick={() => openDialog({type:"export"})}><Download className="mr-2 h-4 w-4"/>Esporta</Button>
          {evening && !evening.cancelled && <Button variant="outline" asChild className="h-auto min-h-10 whitespace-normal"><a href={`/admin/shooting/${day}/foglio-fotografo`}>Foglio per il fotografo</a></Button>}
        </div>
      </div>
      <dl aria-label="Riepilogo serata" className="grid grid-cols-3 gap-2 border-y py-4 sm:gap-4">
        <div><dt className="text-xs text-muted-foreground sm:text-sm">Posti liberi</dt><dd className="mt-1 text-3xl font-semibold tabular-nums text-primary">{evening?.cancelled ? "—" : daySlots.reduce((n,s)=>n+s.remaining,0)}</dd></div>
        <div><dt className="text-xs text-muted-foreground sm:text-sm">Posti occupati</dt><dd className="mt-1 text-3xl font-semibold tabular-nums">{daySlots.reduce((n,s)=>n+s.occupied,0)}</dd></div>
        <div><dt className="text-xs text-muted-foreground sm:text-sm">Richieste in attesa</dt><dd className="mt-1 text-3xl font-semibold tabular-nums">{pending.length}</dd></div>
      </dl>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <p>Ultimo aggiornamento: {new Date(query.dataUpdatedAt).toLocaleTimeString("it-IT",{hour:"2-digit",minute:"2-digit",second:"2-digit",timeZone:"Europe/Rome"})} · Aggiornamento automatico ogni 30 secondi</p>
        <Button type="button" variant="ghost" size="sm" disabled={query.isFetching} onClick={()=>query.refetch()}><RefreshCw className={`mr-2 h-3 w-3 ${query.isFetching ? "animate-spin" : ""}`}/>{query.isFetching ? "Aggiornamento…" : "Aggiorna"}</Button>
      </div>
      {query.isError && <p role="alert" className="border border-destructive/40 bg-destructive/5 p-3 text-sm">Aggiornamento non riuscito: stai vedendo gli ultimi dati disponibili. Verifica la connessione e premi Aggiorna.</p>}
    </header>
    <div role="group" aria-label="Gestione shooting" className="grid grid-cols-2 gap-1 bg-secondary p-1 md:grid-cols-4">
      {["Agenda","Richieste","Documenti e serata","Gallery"].map(name=><Button key={name} type="button" aria-label={"Shooting · "+name} variant={panel===name?"default":"ghost"} aria-pressed={panel===name} className="h-auto min-h-10 whitespace-normal" onClick={()=>{setPanel(name);setMessage("");}}>{name}{name === "Richieste" && pending.length > 0 ? ` (${pending.length})` : ""}</Button>)}
    </div>
    {panel === "Agenda" && <section aria-label="Slot della serata" className="space-y-4">
      <div><h3 className="font-headline text-2xl">Slot e disponibilità</h3><p className="text-sm text-muted-foreground">Un posto per ogni veicolo. Apri uno slot per gestire le prenotazioni.</p></div>
      <ShootingSlotGrid key={day} slots={daySlots} requests={data.requests} cancelled={!!evening?.cancelled} pending={pending.length}
        manual={slot => openDialog({type:"manual",slot})} assign={slot => openDialog({type:"assign",slot})} details={id => openDialog({type:"request",id})}/>
    </section>}
    {panel==="Gallery" && <ShootingGalleryPrep key={day} day={day} rows={rows} slots={daySlots} owner={owner} />}
    {panel==="Documenti e serata" && evening && <section className="border bg-card p-5"><h3 className="font-headline text-2xl">Impostazioni della serata</h3><form key={day+evening.policy_version} className="space-y-4 py-3" onSubmit={settings}>
      <label className="block">Punto di ritrovo<input className={control} name="place" defaultValue={evening.meeting_place}/></label>
      <label className="block">Versione dei testi approvati<input className={control} name="version" defaultValue={evening.policy_version}/></label>
      <label className="block">Informativa privacy<textarea className={control} name="privacy" defaultValue={splitPolicy(evening.privacy_text).text}/></label>
      <label className="block">PDF informativa privacy<input className={control} name="privacyFile" type="file" accept=".pdf,application/pdf"/></label><PolicyDownload value={evening.privacy_text} title="Informativa privacy" />
      <label className="block">Autorizzazione immagini<textarea className={control} name="images" defaultValue={splitPolicy(evening.image_text).text}/></label>
      <label className="block">PDF autorizzazione immagini<input className={control} name="imageFile" type="file" accept=".pdf,application/pdf"/></label><PolicyDownload value={evening.image_text} title="Autorizzazione immagini" />
      <p className="text-sm text-muted-foreground">Carica i moduli vuoti approvati (PDF, massimo 10 MB). Per sostituire un documento aggiorna la versione.</p>
      <label className="block"><input name="open" type="checkbox" disabled={evening.cancelled} defaultChecked={evening.accepting}/> Apri la raccolta delle richieste</label><Button>Salva impostazioni</Button>
    </form></section>}
    {panel==="Agenda" && <section aria-label="Strumenti agenda" className="space-y-4 border bg-card p-4 sm:p-5">
    <details><summary className="cursor-pointer font-semibold">Calendario e sincronizzazione</summary>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h3 className="font-headline text-2xl">Google Calendar</h3>
        <p className="text-sm" role="status">{calendar.isError ? "Collegamento alla coda Calendar non disponibile." :
          calendar.data === null ? "In attesa dell’attivazione su Supabase." : calendar.data === undefined ? "Lettura agenda…" : calendar.data === 0 ? "Nessuna modifica in coda." :
          `Modifiche da sincronizzare: ${calendar.data}.`}</p>
      </div>
      {calendar.data !== null && <Button type="button" variant="outline" disabled={sync.isPending} onClick={() => sync.mutate()}>
        {sync.isPending ? "Sincronizzazione…" : "Sincronizza con Google"}
      </Button>}
    </div>
    {calendar.data === null && daySlots.filter(s => data.requests.some(r => r.slot_id === s.id && r.state === "confirmed")).map(s => <a key={s.id} className="mt-3 block text-sm underline" target="_blank" rel="noreferrer" href={calendarDraft(s,evening?.meeting_place??"")}>Prepara evento in Google Calendar · {slotLabel(s)} ↗</a>)}
    </details>
    <details className="space-y-4 border-t pt-4"><summary className="cursor-pointer font-semibold">Configura slot e capienza</summary>
    {evening && !evening.cancelled && <ShootingSlotGenerator key={"slots-" + day} slots={daySlots} save={plan => {
      void action("shooting_generate_slots", {
        p_day: day, p_start: plan.start, p_end: plan.end, p_count: plan.count, p_minutes: plan.duration,
      });
    }} />}
    {daySlots.map(s=><form key={s.id+":"+s.capacity} className="flex flex-wrap items-center gap-3" onSubmit={e=>{
      e.preventDefault(); void action("shooting_capacity",{p_slot:s.id,p_capacity:Number(new FormData(e.currentTarget).get("capacity"))});
    }}><strong>{slotLabel(s)}</strong><span>{s.occupied} assegnati</span>
      <label>Posti <input disabled={evening?.cancelled} className="w-16 border p-1" type="number" name="capacity" min="0" max="20" required defaultValue={s.capacity}/></label><Button disabled={evening?.cancelled} variant="outline">Salva</Button></form>)}
    </details>
    </section>}
    {panel==="Richieste" && <section className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-2">
    <label className="block">Stato<select className={control} value={state} onChange={e=>setState(e.target.value)}><option value="">Tutti</option>{Object.entries(states).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    <label className="block">Tipo, marca o modello<input className={control} value={vehicle} onChange={e=>setVehicle(e.target.value)}/></label>
    </div>
    {!visible.length && <p className="border border-dashed p-6 text-center">Nessuna richiesta con questi filtri.</p>}
    <div className="grid gap-3 lg:grid-cols-2">{visible.map(r=><article className="flex min-w-0 items-center justify-between gap-3 border-l-4 border-primary bg-card p-4 shadow-sm" key={r.id}>
      <div className="min-w-0 break-words"><h4 className="font-semibold">{r.first_name} {r.last_name}</h4><p className="text-sm">{r.brand} {r.model}</p><p className="text-xs text-muted-foreground">{states[r.state]}{r.manual ? " · Manuale" : ""}{r.preferred ? ` · Preferenza ${r.preferred.slice(0,5)}` : ""}</p></div>
      <Button type="button" variant="outline" size="sm" aria-label={`Dettagli ${r.first_name ?? ""} ${r.last_name ?? ""} ${r.brand} ${r.model}`} onClick={() => openDialog({type:"request",id:r.id})}>Dettagli</Button>
    </article>)}</div>
    <Button variant="outline" onClick={async()=>{setBusy(true);try { const failed=await sendMessages(rows.filter(r=>["pending","failed"].includes(r.delivery_state)).map(r=>r.id));setMessage(failed?"Controlla configurazione e invii falliti.":"Coda elaborata."); } finally {await query.refetch();setBusy(false);} }}>Elabora email in coda per questa serata</Button></section>}
    {panel==="Documenti e serata" && <Button disabled={evening?.cancelled} variant="destructive" onClick={()=>{const ids=rows.filter(r=>r.state!=="cancelled").map(r=>r.id);if(window.confirm("Annullare la serata "+day+" e avvisare "+ids.length+" partecipanti? Per le prenotazioni manuali ricorda di contattarli direttamente."))void action("shooting_rain",{p_day:day},ids);}}>Annulla serata per maltempo</Button>}
    <Dialog open={dialog !== null} onOpenChange={open => {if (!open && !busy) {setDialog(null);setMessage("");}}}>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-1rem)] max-w-2xl overflow-y-auto p-4 sm:p-6" onCloseAutoFocus={event => {event.preventDefault();returnFocus.current?.focus();}} onEscapeKeyDown={event => {if (busy) event.preventDefault();}} onPointerDownOutside={event => {if (busy) event.preventDefault();}}>
        <DialogHeader className="pr-6"><DialogTitle>{dialog?.type === "export" ? "Esporta prenotazioni" : dialog?.type === "manual" ? "Aggiungi prenotazione manuale" : dialog?.type === "assign" ? "Assegna richiesta in attesa" : "Dettagli prenotazione"}</DialogTitle>
          <DialogDescription>{dialog?.type === "export" ? "Scarica i dati delle prenotazioni in PDF o Excel." : dialog?.type === "assign" ? "Scegli la richiesta da assegnare allo slot selezionato." : "Consulta e gestisci i dati della prenotazione."}</DialogDescription></DialogHeader>
        <fieldset disabled={busy} className="min-w-0 space-y-4">
          {dialog?.type === "export" && <ShootingExport day={day}/>}
          {dialog?.type === "manual" && <ShootingManualBooking initialSlot={dialog.slot} slots={evening?.cancelled ? [] : daySlots} occupied={occupied} save={args => dialogAction("shooting_create_manual",args)}/>}
          {dialog?.type === "assign" && <div className="space-y-3"><p className="text-sm font-semibold">{dialogSlot ? `Slot ${slotLabel(dialogSlot)}` : "Lo slot non è più disponibile. Chiudi e aggiorna l’agenda."}</p>
            {dialogSlot && !evening?.cancelled && pending.map(r => <Button key={r.id} type="button" variant="outline" className="h-auto w-full justify-start whitespace-normal text-left" onClick={() => openDialog({type:"request",id:r.id,slot:dialog.slot})}>{r.first_name} {r.last_name} · {r.brand} {r.model}{r.preferred ? ` · Preferenza ${r.preferred.slice(0,5)}` : ""}</Button>)}
            {!pending.length && <p>Nessuna richiesta in attesa per questa serata.</p>}
          </div>}
          {dialog?.type === "request" && activeRequest && <ShootingRequestDetails key={activeRequest.id} request={activeRequest} slots={assignable} initialSlot={dialog.slot} action={dialogAction}/>}
          {dialog?.type === "request" && !activeRequest && <p>La richiesta non è più disponibile. Chiudi e aggiorna l’agenda.</p>}
          {message && <p role="status" className="border-l-2 border-primary pl-3 text-sm">{message}</p>}
        </fieldset>
      </DialogContent>
    </Dialog>
    {!dialog && message && <p role="status">{message}</p>}
    {syncMessage && <p role="status">{syncMessage}</p>}
  </fieldset>;
}
