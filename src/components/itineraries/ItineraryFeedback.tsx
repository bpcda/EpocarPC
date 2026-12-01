import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { itineraryRpc, loadFeedback, reportReasons, useContributor, useItineraryCommunity, type Itinerary } from "@/lib/itineraries";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import ContributorIdentity from "./ContributorIdentity";

export function ItineraryRating({ row }: { row: Itinerary }) {
  return <p className="text-sm">{row.rating_count ? `★ ${row.rating_average?.toLocaleString("it-IT", { maximumFractionDigits: 1 })}/5 · ${row.rating_count} valutazioni` : "Nessuna valutazione"}</p>;
}
export function ReportContribution({ itineraryId, reviewId = null }: { itineraryId: string; reviewId?: string | null }) {
  const { user } = useAuth();
  const identity = useContributor(user?.id);
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const [reason, setReason] = useState("incorrect"), [note, setNote] = useState("");
  const [key, setKey] = useState(() => crypto.randomUUID());
  if (!user || !identity.data?.verified) return null;
  return <div className="text-sm">
    <Button variant="ghost" onClick={() => setOpen(!open)}>{reviewId ? "Segnala valutazione" : "Segnala itinerario"}</Button>
    {open && <form className="border p-4 space-y-3" onSubmit={async e => {
      e.preventDefault(); if (busy) return; setBusy(true); setMessage("");
      try { await itineraryRpc("itinerary_report", { _id: key, _itinerary: itineraryId, _review: reviewId, _reason: reason, _note: note }); setMessage("Segnalazione inviata alla redazione. Il contenuto non viene nascosto automaticamente."); setOpen(false); setKey(crypto.randomUUID()); }
      catch (error) { setMessage(error instanceof Error ? error.message : "Invio non riuscito."); } finally { setBusy(false); }
    }}><label className="block">Motivo<select className="block w-full min-h-11 border bg-background p-2" value={reason} onChange={e => setReason(e.target.value)}>{Object.entries(reportReasons).map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></label><label className="block">Nota riservata alla redazione<Textarea maxLength={1000} value={note} onChange={e => setNote(e.target.value)} /></label><Button disabled={busy}>Invia segnalazione</Button></form>}
    {message && <p role="status">{message}</p>}
  </div>;
}
export default function ItineraryFeedback({ row }: { row: Itinerary }) {
  const { user } = useAuth();
  const available = useItineraryCommunity();
  const identity = useContributor(user?.id);
  const [page, setPage] = useState(0);
  const query = useQuery({ queryKey: ["itinerary-feedback", row.id, user?.id ?? "public", page], queryFn: () => loadFeedback(row.id, page), enabled: !!available.data, gcTime: user ? 0 : undefined });
  const cache = useQueryClient();
  const [id, setId] = useState<string>(() => crypto.randomUUID()), [score, setScore] = useState(5), [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const mine = query.data?.mine;
  useEffect(() => {
    if (mine) { setId(mine.id); setScore(mine.score); setComment(mine.deleted ? "" : mine.comment); }
  }, [mine]);
  const refresh = async () => { await cache.invalidateQueries({ queryKey: ["itinerary-feedback", row.id] }); await cache.invalidateQueries({ queryKey: ["itineraries"] }); };
  async function save(e: FormEvent) {
    e.preventDefault(); if (busy) return; setBusy(true); setMessage("");
    try { await itineraryRpc("itinerary_review_save", { _id: id, _itinerary: row.id, _score: score, _comment: comment, _revision: mine?.revision ?? 0 }); await refresh(); setMessage("Valutazione salvata."); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Valutazione non salvata."); } finally { setBusy(false); }
  }
  if (!available.data) return null;
  return <section className="border-t pt-6 space-y-5" aria-label="Valutazioni e consigli">
    <h2 className="font-headline text-3xl">Valutazioni e consigli</h2><ItineraryRating row={row} />
    {!user ? <Link className="inline-flex min-h-11 items-center underline" to={`/auth?next=${encodeURIComponent(`/itinerari/${row.slug}`)}`}>Accedi per valutare e suggerire</Link> : row.is_owner ? <p>Questo è un tuo itinerario: puoi aggiornarlo dall’area personale, senza assegnarti un voto.</p> : <>
      <ContributorIdentity />
      {identity.data?.verified && identity.data.display_name && (mine?.hidden ? <p role="status">La tua valutazione è nascosta dalla moderazione. Puoi eliminarla, ma non ripubblicarla.</p>
        : <form onSubmit={save} className="border p-5 space-y-3"><label className="block">Il tuo voto<select className="block w-full min-h-11 border bg-background p-2" value={score} onChange={e => setScore(Number(e.target.value))}>{[5, 4, 3, 2, 1].map(n => <option key={n} value={n}>{n} su 5</option>)}</select></label><label className="block">Un consiglio per chi farà il percorso (facoltativo)<Textarea maxLength={2000} value={comment} onChange={e => setComment(e.target.value)} /></label><p className="text-sm text-muted-foreground">Una valutazione per itinerario, modificabile. Voto, firma e consiglio saranno pubblici.</p><Button disabled={busy}>Salva valutazione</Button></form>)}
      {mine && !mine.deleted && <Button variant="outline" disabled={busy} onClick={async () => {
        if (!window.confirm("Eliminare la tua valutazione e il consiglio?")) return; setBusy(true); setMessage("");
        try { await itineraryRpc("itinerary_review_remove", { _id: mine.id, _revision: mine.revision }); await refresh(); setMessage("Valutazione eliminata."); }
        catch (error) { setMessage(error instanceof Error ? error.message : "Eliminazione non riuscita."); } finally { setBusy(false); }
      }}>Elimina la mia valutazione</Button>}
    </>}
    {message && <p role="status">{message}</p>}
    {query.isError ? <div role="alert">Valutazioni non disponibili. <button className="underline min-h-11" onClick={() => query.refetch()}>Riprova</button></div> : query.isPending ? <p role="status">Caricamento valutazioni…</p> : <>
      <ul className="space-y-4" aria-label="Consigli della community">{query.data.rows.map(review => <li key={review.id} className="border-t pt-4"><p className="font-semibold">{review.author_name} · {review.score}/5</p><p className="text-xs text-muted-foreground">{new Date(review.updated_at).toLocaleDateString("it-IT", { timeZone: "Europe/Rome" })}</p>{review.comment && <p className="whitespace-pre-line break-words mt-3">{review.comment}</p>}<ReportContribution itineraryId={row.id} reviewId={review.id} /></li>)}</ul>
      {!query.data.count && <p>Nessun consiglio pubblicato. Puoi essere il primo a valutare questo percorso.</p>}
      <nav aria-label="Pagine valutazioni" className="flex flex-wrap gap-3 items-center"><Button variant="outline" disabled={!page || query.isFetching} onClick={() => setPage(page - 1)}>Valutazioni precedenti</Button><span className="text-sm">Pagina {page + 1} · {query.data.count} valutazioni</span><Button variant="outline" disabled={(page + 1) * 24 >= query.data.count || query.isFetching} onClick={() => setPage(page + 1)}>Valutazioni successive</Button></nav>
    </>}
    <ReportContribution itineraryId={row.id} />
  </section>;
}
