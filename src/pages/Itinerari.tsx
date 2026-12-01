import { useAuth } from "@/hooks/use-auth";
import ItineraryPdfButton from "@/components/itineraries/ItineraryPdfButton";
import ItineraryCover from "@/components/itineraries/ItineraryCover";
import ItineraryFeedback, { ItineraryRating } from "@/components/itineraries/ItineraryFeedback";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import PageMeta from "@/components/PageMeta";
import RichText from "@/components/RichText";
import { Button } from "@/components/ui/button";
import { ItineraryControls, ItineraryPagination } from "@/components/itineraries/ItineraryControls";
import { formatItineraryDuration, itineraryRecommendationCategories, useItineraryCommunity, itineraryVehicles, loadItinerary, useItineraries, type ItineraryFilters } from "@/lib/itineraries";
import NotFound from "./NotFound";

export default function Itinerari() {
  const { user } = useAuth();
  const available = useItineraryCommunity();
  const [filters, setFilters] = useState<ItineraryFilters>({ page: 0 });
  const query = useItineraries(filters);
  return <>
    <PageMeta title="Itinerari — Epocar" description="Percorsi e tappe proposti da Epocar e dalla community per uscite in auto, moto e Vespa d’epoca." path="/itinerari" />
    <Navbar />
    <main className="min-h-screen pt-32 pb-24 lg:pt-40 bg-background text-foreground">
      <div className="max-w-7xl mx-auto px-6 lg:px-8 space-y-8">
        <header><p className="text-sm uppercase tracking-widest mb-4">Idee per la prossima uscita</p><h1 className="font-headline text-5xl md:text-7xl">ITINERARI</h1><p className="mt-5 max-w-2xl text-muted-foreground">Percorsi di Epocar e della community, con tappe e luoghi da scoprire in auto, moto e Vespa d’epoca. Scegli un giro e apri la mappa per preparare la tua uscita.</p></header>
        {available.data && <Button asChild><Link to={user ? "/account/itinerari/nuovo" : "/auth?next=%2Faccount%2Fitinerari%2Fnuovo"}>Crea un itinerario</Link></Button>}
        <ItineraryControls filters={filters} change={setFilters} />
        {query.isPending ? <p role="status">Caricamento itinerari…</p> : query.isError ? <div role="alert"><p>Il catalogo non è disponibile. Riprova tra poco.</p><Button variant="outline" onClick={() => query.refetch()}>Riprova</Button></div>
          : <>
            {!query.data.rows.length ? <div className="border border-dashed p-8 text-center"><h2 className="font-headline text-2xl">{filters.search || filters.vehicle ? "Nessun itinerario con questi filtri" : "Il prossimo giro parte da qui"}</h2><p className="mt-3 text-muted-foreground">{filters.search || filters.vehicle ? "Prova un’altra ricerca o scegli tutti i mezzi." : "Qui troverai gli itinerari pubblicati da Epocar e dalla community."}</p><Link className="inline-flex min-h-11 items-center underline mt-4" to="/eventi">Scopri gli eventi</Link></div>
              : <ul className="grid gap-8 md:grid-cols-2 lg:grid-cols-3" aria-label="Itinerari pubblicati">{query.data.rows.map(row => <li key={row.id}><Link aria-label={row.title} to={`/itinerari/${row.slug}`} className="block h-full border border-border bg-card hover:border-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4">
                <ItineraryCover row={row} className="aspect-[4/3] w-full object-cover" />
                <article className="p-5 space-y-3 break-words"><p className="text-sm text-muted-foreground">{row.area}</p><h2 className="font-headline text-3xl">{row.title}</h2><p className="text-sm"><span className="font-semibold">{row.source === "community" ? "Community" : "Redazione"}</span> · {row.author_name ?? "Redazione Epocar"}</p>{available.data && <ItineraryRating row={row} />}<p className="text-sm leading-relaxed line-clamp-3">{row.summary}</p>
                  <p className="text-sm text-muted-foreground">{row.vehicles.map(v => itineraryVehicles[v]).join(" · ")}</p>
                  {(row.distance_km || row.duration_minutes) && <p className="text-sm">{[row.distance_km && `${row.distance_km.toLocaleString("it-IT")} km`, row.duration_minutes && formatItineraryDuration(row.duration_minutes)].filter(Boolean).join(" · ")} · indicativi</p>}
                  <span className="inline-block underline underline-offset-4">Scopri il percorso →</span>
                </article>
              </Link></li>)}</ul>}
            <ItineraryPagination page={filters.page} count={query.data.count} busy={query.isFetching} change={page => setFilters({ ...filters, page })} />
          </>}
      </div>
    </main><Footer />
  </>;
}

export function ItineraryDetail() {
  const { user } = useAuth();
  const { slug = "" } = useParams();
  const query = useQuery({ queryKey: ["itineraries", "public", slug, user?.id ?? "public"], queryFn: () => loadItinerary(slug) });
  const row = query.data;
  if (query.isSuccess && !row) return <NotFound />;
  return <>
    <PageMeta title={`${row?.title ?? "Itinerario"} — Epocar`} description={row?.summary ?? "Un percorso curato da Epocar."} path={`/itinerari/${slug}`} image={row?.image_url || undefined} />
    <Navbar /><main className="min-h-screen pt-32 pb-24 lg:pt-40 bg-background text-foreground"><article className="max-w-4xl mx-auto px-6 lg:px-8 space-y-8">
      <Link to="/itinerari" className="inline-flex min-h-11 items-center underline">← Tutti gli itinerari</Link>
      {query.isPending ? <p role="status">Caricamento itinerario…</p> : query.isError ? <div role="alert"><p>Non riusciamo a caricare il percorso.</p><Button variant="outline" onClick={() => query.refetch()}>Riprova</Button></div> : row && <>
        <header><p className="text-sm uppercase tracking-widest text-muted-foreground mb-4">{row.area}</p><h1 className="font-headline text-5xl md:text-7xl break-words">{row.title}</h1><p className="mt-5 text-lg leading-relaxed">{row.summary}</p></header>
        <p className="text-sm"><span className="font-semibold">{row.source === "community" ? "Community" : "Redazione"}</span> · <span>{row.author_name ?? "Redazione Epocar"}</span></p><ItineraryCover row={row} className="w-full max-h-[65vh] object-contain" />
        <dl className="grid gap-5 border-y py-6 sm:grid-cols-2">
          <div><dt className="text-sm text-muted-foreground">Partenza</dt><dd className="break-words">{row.start}</dd></div>
          <div><dt className="text-sm text-muted-foreground">Arrivo</dt><dd className="break-words">{row.finish}</dd></div>
          {row.vehicles.length > 0 && <div><dt className="text-sm text-muted-foreground">Mezzi indicati</dt><dd>{row.vehicles.map(v => itineraryVehicles[v]).join(", ")}</dd></div>}
          {row.distance_km !== null && <div><dt className="text-sm text-muted-foreground">Distanza indicativa</dt><dd>{row.distance_km.toLocaleString("it-IT")} km</dd></div>}
          {row.duration_minutes !== null && <div><dt className="text-sm text-muted-foreground">Tempo indicativo di percorrenza</dt><dd>{formatItineraryDuration(row.duration_minutes)}</dd></div>}
        </dl>
        <Button className="min-h-11 h-auto whitespace-normal" asChild><a href={row.map_url} target="_blank" rel="noopener noreferrer">Apri il percorso sulla mappa ↗</a></Button>
        <ItineraryPdfButton slug={row.slug} />
        <RichText content={row.content} className="prose-lg" />
        {row.stops.length > 0 && <section><h2 className="font-headline text-3xl mb-5">Le tappe</h2><ol className="space-y-5">{row.stops.map((stop, i) => <li key={i} className="border-t pt-4 break-words"><h3 className="font-semibold">{i + 1}. {stop.name}</h3>{stop.location && <p className="text-sm text-muted-foreground mt-1">{stop.location}</p>}{stop.description && <p className="whitespace-pre-line mt-3">{stop.description}</p>}{stop.map_url && <a className="inline-flex min-h-11 items-center underline" href={stop.map_url} target="_blank" rel="noopener noreferrer">Apri questa tappa sulla mappa ↗</a>}</li>)}</ol></section>}
        {!!row.recommendations?.length && <section aria-label="Dove mangiare ed esperienze"><h2 className="font-headline text-3xl mb-5">Dove mangiare ed esperienze</h2><ul className="space-y-5">{row.recommendations.map((item, index) => <li key={index} className="border-t pt-4 break-words"><p className="text-sm text-muted-foreground">{itineraryRecommendationCategories[item.category]}</p><h3 className="font-semibold">{item.name}</h3>{item.location && <p className="text-sm text-muted-foreground mt-1">{item.location}</p>}{item.description && <p className="whitespace-pre-line mt-3">{item.description}</p>}{item.map_url && <a className="inline-flex min-h-11 items-center underline" href={item.map_url} target="_blank" rel="noopener noreferrer">Apri sulla mappa ↗</a>}</li>)}</ul></section>}
        <ItineraryFeedback row={row} />
      </>}
    </article></main><Footer />
  </>;
}
