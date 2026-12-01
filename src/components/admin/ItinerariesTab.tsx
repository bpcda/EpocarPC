import { useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { ItineraryControls, ItineraryPagination } from "@/components/itineraries/ItineraryControls";
import { deleteItinerary, useItineraries, type Itinerary, type ItineraryFilters } from "@/lib/itineraries";
import ItineraryReports, { ModerateItinerary } from "./ItineraryModeration";

export default function ItinerariesTab({ owner }: { owner: string }) {
  const [filters, setFilters] = useState<ItineraryFilters>({ page: 0 });
  const query = useItineraries(filters, owner);
  const cache = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reports, setReports] = useState(false);
  async function remove(row: Itinerary) {
    if (busy || !window.confirm(`Rimuovere «${row.title}»? Gli itinerari già pubblicati vengono ritirati conservando i contributi ricevuti.`)) return;
    setBusy(true); setError("");
    try { await deleteItinerary(row); setFilters({ ...filters, page: 0 }); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Eliminazione non confermata."); }
    finally { await cache.invalidateQueries({ queryKey: ["itineraries"] }); setBusy(false); }
  }
  return <section className="space-y-5">
    <div className="flex flex-wrap gap-3 items-center justify-between"><Link className="underline min-h-11 inline-flex items-center" to="/itinerari">Vedi catalogo pubblico ↗</Link><Button asChild><Link to="/admin/itinerari/nuovo">Nuovo itinerario</Link></Button></div>
    <div className="flex flex-wrap gap-2"><Button variant={reports ? "outline" : "default"} onClick={() => setReports(false)}>Catalogo e revisione</Button><Button variant={reports ? "default" : "outline"} onClick={() => setReports(true)}>Segnalazioni</Button><Button variant="outline" onClick={() => { setReports(false); setFilters({ page: 0, status: "orphan" }); }}>Da adottare</Button><Button variant="outline" onClick={() => { setReports(false); setFilters({ page: 0, status: "hidden" }); }}>Nascosti</Button></div>
    {reports ? <ItineraryReports /> : <>
    <ItineraryControls admin filters={filters} change={setFilters} />
    {error && <p role="alert">{error}</p>}
    {query.isPending ? <p role="status">Caricamento itinerari…</p> : query.isError ? <div role="alert"><p>{query.error.message}</p><Button variant="outline" onClick={() => query.refetch()}>Riprova</Button></div>
      : <>
        {!query.data.rows.length ? <p className="border border-dashed p-8 text-center">Nessun itinerario con questi filtri. Puoi creare una nuova bozza dal pulsante in alto.</p>
          : <ul className="space-y-3" aria-label="Gestione itinerari">{query.data.rows.map(row => <li key={row.id} className="border bg-card p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0"><p className="text-sm text-muted-foreground">{row.published ? "Pubblicato" : "Bozza"}</p><h2 className="font-semibold break-words">{row.title}</h2><p className="text-sm break-words">{row.area}</p></div>
            <div className="flex flex-wrap gap-2"><Button variant="outline" asChild><Link to={`/admin/itinerari/${row.id}`} aria-label={`Modifica ${row.title}`}>Modifica</Link></Button>{row.published && <Button variant="outline" asChild><Link to={`/itinerari/${row.slug}`}>Vedi sul sito</Link></Button>}<Button variant="ghost" disabled={busy} onClick={() => remove(row)} aria-label={`Elimina ${row.title}`}>Elimina</Button></div>
            <div className="w-full"><ModerateItinerary row={row} /></div>
          </li>)}</ul>}
        <ItineraryPagination page={filters.page} count={query.data.count} busy={query.isFetching || busy} change={page => setFilters({ ...filters, page })} />
      </>}
    </>}
  </section>;
}
