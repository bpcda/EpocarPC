import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { communityStates, historySchema, itineraryRpc, reportListSchema, reportReasons, type Itinerary } from "@/lib/itineraries";

const refreshKeys = ["itineraries", "itinerary-feedback", "itinerary-reports", "itinerary-history", "itinerary-cover"];
function useModeration() {
  const cache = useQueryClient();
  const [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  async function act(name: string, args: Record<string, unknown>, reason = false) {
    if (busy) return;
    if (reason) {
      const text = window.prompt("Motivazione della decisione (riservata alla redazione, massimo 1000 caratteri):");
      if (!text?.trim()) return;
      args = { ...args, _reason: text.trim() };
    }
    setBusy(true); setMessage("");
    try { await itineraryRpc(name, args); setMessage("Decisione salvata."); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Operazione non riuscita."); }
    finally { await Promise.all(refreshKeys.map(key => cache.invalidateQueries({ queryKey: [key] }))); setBusy(false); }
  }
  return { busy, message, act };
}
export function ModerateItinerary({ row }: { row: Itinerary }) {
  const { busy, message, act } = useModeration();
  const state = row.community_state ?? "normal";
  return <div className="space-y-2">
    {state !== "normal" && <p className="text-sm font-semibold">{communityStates[state]}</p>}
    <div className="flex flex-wrap gap-2">{state === "orphan" ? <Button variant="outline" disabled={busy} onClick={() => {
      if (window.confirm("Adottare questo percorso come bozza della redazione? La firma diventerà «Proposto da un utente della community». La pubblicazione richiede un salvataggio successivo.")) void act("itinerary_adopt", { _id: row.id, _revision: row.revision });
    }}>Adotta come bozza</Button> : <Button variant="outline" disabled={busy} onClick={() => act("itinerary_moderate", { _itinerary: row.id, _review: null, _revision: row.revision, _hide: state === "normal" }, true)}>{state === "normal" ? "Nascondi itinerario" : "Ripristina come bozza"}</Button>}</div>
    {message && <p role="status">{message}</p>}<History id={row.id} />
  </div>;
}
function History({ id }: { id: string }) {
  const [open, setOpen] = useState(false), [page, setPage] = useState(0);
  const query = useQuery({ queryKey: ["itinerary-history", id, page], enabled: open, gcTime: 0, queryFn: async () => historySchema.parse(await itineraryRpc("itinerary_history", { _id: id, _page: page })) });
  return <details onToggle={e => setOpen(e.currentTarget.open)}><summary className="cursor-pointer text-sm underline min-h-11">Storico riservato</summary>
    {open && (query.isPending ? <p role="status">Caricamento…</p> : query.isError ? <p role="alert">Storico non disponibile. <button className="underline" onClick={() => query.refetch()}>Riprova</button></p> : <><ul className="space-y-2 text-sm">{query.data.rows.map(item => <li key={item.id}>{new Date(item.created_at).toLocaleString("it-IT", { timeZone: "Europe/Rome" })} · {item.action}{item.reason && ` · ${item.reason}`}</li>)}</ul><div className="flex gap-2 mt-3"><Button variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>Eventi precedenti</Button><Button variant="outline" disabled={(page + 1) * 24 >= query.data.count} onClick={() => setPage(page + 1)}>Altri eventi</Button></div></>)}
  </details>;
}
export default function ItineraryReports() {
  const [page, setPage] = useState(0);
  const { busy, message, act } = useModeration();
  const query = useQuery({ queryKey: ["itinerary-reports", page], gcTime: 0, queryFn: async () => reportListSchema.parse(await itineraryRpc("itinerary_report_list", { _page: page })) });
  return <section className="space-y-4" aria-label="Segnalazioni itinerari"><h2 className="font-headline text-3xl">Segnalazioni aperte</h2><p className="text-sm text-muted-foreground">Le segnalazioni sono riservate. Nessun contenuto viene nascosto automaticamente; ogni decisione richiede una motivazione.</p>
    {message && <p role="status">{message}</p>}
    {query.isPending ? <p role="status">Caricamento…</p> : query.isError ? <p role="alert">{query.error.message} <button className="underline" onClick={() => query.refetch()}>Riprova</button></p> : <>
      {!query.data.count && <p>Nessuna segnalazione aperta.</p>}
      {query.data.rows.map(report => <article key={report.id} className="border bg-card p-5 space-y-3 break-words"><h3 className="font-semibold"><Link className="underline" to={`/admin/itinerari/${report.itinerary_id}`}>{report.title}</Link></h3><p className="text-sm">{reportReasons[report.reason as keyof typeof reportReasons]} · {report.reporter_name ?? "Utente del sito"}</p>{report.note && <p className="whitespace-pre-line">{report.note}</p>}
        {report.review_id && <blockquote className="border-l-4 pl-3">Valutazione {report.score}/5 · {report.comment || "Senza consiglio testuale"}</blockquote>}
        <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy} onClick={() => act("itinerary_report_resolve", { _id: report.id, _revision: report.revision })}>Chiudi segnalazione</Button>
          {report.review_id && <Button variant="outline" disabled={busy} onClick={() => act("itinerary_moderate", { _itinerary: report.itinerary_id, _review: report.review_id, _revision: report.review_revision, _hide: !report.review_hidden }, true)}>{report.review_hidden ? "Ripristina valutazione" : "Nascondi valutazione"}</Button>}
          {report.community_state !== "orphan" && <Button variant="outline" disabled={busy} onClick={() => act("itinerary_moderate", { _itinerary: report.itinerary_id, _review: null, _revision: report.itinerary_revision, _hide: report.community_state === "normal" }, true)}>{report.community_state === "normal" ? "Nascondi itinerario" : "Ripristina come bozza"}</Button>}
        </div></article>)}
      <nav className="flex gap-3 items-center" aria-label="Pagine segnalazioni"><Button variant="outline" disabled={!page || query.isFetching} onClick={() => setPage(page - 1)}>Precedenti</Button><span>{query.data.count} segnalazioni · Pagina {page + 1}</span><Button variant="outline" disabled={(page + 1) * 24 >= query.data.count || query.isFetching} onClick={() => setPage(page + 1)}>Successive</Button></nav>
    </>}
  </section>;
}
