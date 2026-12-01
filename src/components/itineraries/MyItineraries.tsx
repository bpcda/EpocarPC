import { useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { communityStates, deleteItinerary, useItineraries, useItineraryCommunity, type Itinerary, type ItineraryFilters } from "@/lib/itineraries";
import { ItineraryControls, ItineraryPagination } from "./ItineraryControls";
import ContributorIdentity from "./ContributorIdentity";

export default function MyItineraries({ owner }: { owner: string }) {
  const ready = useItineraryCommunity();
  return <section className="space-y-5 bg-background text-foreground p-4 sm:p-6"><h2 className="font-headline text-3xl">I miei itinerari</h2>{ready.isPending ? <p role="status">Verifica contributi…</p> : !ready.data ? <p role="status">La partecipazione agli itinerari non è ancora attiva. <button className="underline" onClick={() => ready.refetch()}>Aggiorna</button></p> : <><ContributorIdentity /><MyList owner={owner} /></>}</section>;
}
function MyList({ owner }: { owner: string }) {
  const [filters, setFilters] = useState<ItineraryFilters>({ page: 0 });
  const query = useItineraries(filters, owner, "mine");
  const cache = useQueryClient();
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function remove(row: Itinerary) {
    if (busy || !window.confirm("Eliminare questo itinerario? Se è stato pubblicato verrà ritirato, conservando i contributi ricevuti.")) return;
    setBusy(true); setError("");
    try { await deleteItinerary(row); setFilters({ ...filters, page: 0 }); await cache.invalidateQueries({ queryKey: ["itineraries"] }); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Ritiro non riuscito."); } finally { setBusy(false); }
  }
  return <div className="space-y-5"><Button asChild><Link to="/account/itinerari/nuovo">Crea un itinerario</Link></Button><ItineraryControls filters={filters} change={setFilters} />
    {error && <p role="alert">{error}</p>}
    {query.isPending ? <p role="status">Caricamento…</p> : query.isError ? <p role="alert">{query.error.message} <button className="underline" onClick={() => query.refetch()}>Riprova</button></p> : <>
      {!query.data.rows.length && <p>Non hai itinerari con questi filtri. Puoi creare una bozza e pubblicarla quando è pronta.</p>}
      <ul className="space-y-3" aria-label="I tuoi percorsi">{query.data.rows.map(row => <li key={row.id} className="border p-5 space-y-3"><h3 className="font-semibold break-words">{row.title}</h3><p className="text-sm">{communityStates[row.community_state ?? "normal"] || (row.published ? "Pubblicato" : "Bozza")}</p><div className="flex flex-wrap gap-2">{row.community_state !== "removed" && <Button variant="outline" asChild><Link to={`/account/itinerari/${row.id}`}>Modifica</Link></Button>}{row.published && <Button variant="outline" asChild><Link to={`/itinerari/${row.slug}`}>Vedi sul sito</Link></Button>}{row.community_state !== "removed" && <Button variant="ghost" disabled={busy} onClick={() => remove(row)}>Elimina</Button>}</div></li>)}</ul>
      <ItineraryPagination page={filters.page} count={query.data.count} busy={query.isFetching} change={page => setFilters({ ...filters, page })} />
    </>}
  </div>;
}
