import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import ContributorIdentity from "@/components/itineraries/ContributorIdentity";
import ItineraryCover from "@/components/itineraries/ItineraryCover";
import RichTextEditor from "@/components/RichTextEditor";
import { itineraryRecommendationCategories, communityStates, useContributor, emptyItinerary, itineraryInputSchema, itinerarySlug, itineraryVehicles, loadItinerary, saveItinerary, uploadItineraryImage, type ItineraryInput, type ItineraryStop, type ItineraryRecommendation } from "@/lib/itineraries";

export default function ItineraryEditor({ community = false }: { community?: boolean }) {
  const { user } = useAuth();
  const identity = useContributor(community ? user?.id : undefined);
  const back = community ? "/account?tab=itinerari" : "/admin?tab=itinerari";
  const { id = "nuovo" } = useParams();
  const isNew = id === "nuovo";
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [form, setForm] = useState<ItineraryInput>(emptyItinerary);
  const [revision, setRevision] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [customSlug, setCustomSlug] = useState(false);
  const [state, setState] = useState<"normal" | "hidden" | "removed" | "orphan">("normal");
  const [wasPublished, setWasPublished] = useState(false);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState("");
  useEffect(() => {
    let active = true;
    setLoaded(false); setLoadError(""); setError(""); setImageFile(null); setCustomSlug(false);
    if (isNew) { setForm(emptyItinerary()); setRevision(0); setWasPublished(false); setLoaded(true); return; }
    void loadItinerary(id, community ? "mine" : "admin").then(row => {
      if (!active) return;
      if (!row) { setLoadError("Itinerario non disponibile."); return; }
      setState(row.community_state ?? "normal"); setForm({ ...row, recommendations: row.recommendations ?? [] }); setRevision(row.revision); setWasPublished(row.published); setLoaded(true);
    }).catch(cause => { if (active) setLoadError(cause instanceof Error ? cause.message : "Caricamento non riuscito."); });
    return () => { active = false; };
  }, [id, isNew, community]);
  useEffect(() => {
    if (!imageFile) { setImagePreview(form.image_url); return; }
    const url = URL.createObjectURL(imageFile); setImagePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile, form.image_url]);
  const update = (values: Partial<ItineraryInput>) => setForm(previous => ({ ...previous, ...values }));
  function stop(index: number, values: Partial<ItineraryStop>) {
    update({ stops: form.stops.map((item, i) => i === index ? { ...item, ...values } : item) });
  }
  function move(index: number, offset: number) {
    const stops = [...form.stops];
    [stops[index], stops[index + offset]] = [stops[index + offset], stops[index]];
    update({ stops });
  }
  function recommendation(index: number, values: Partial<ItineraryRecommendation>) {
    update({ recommendations: form.recommendations.map((item, i) => i === index ? { ...item, ...values } : item) });
  }
  function moveRecommendation(index: number, offset: number) {
    const recommendations = [...form.recommendations];
    [recommendations[index], recommendations[index + offset]] = [recommendations[index + offset], recommendations[index]];
    update({ recommendations });
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !loaded || (community && (!identity.data?.verified || !identity.data.display_name))) return;
    setBusy(true); setError("");
    try {
      let values = itineraryInputSchema.parse(form);
      if (imageFile) {
        const cover_path = await uploadItineraryImage(imageFile);
        values = { ...values, cover_path, image_url: "" }; update({ cover_path, image_url: "" }); setImageFile(null);
      }
      await saveItinerary(values, revision, community ? "mine" : "admin");
      await cache.invalidateQueries({ queryKey: ["itineraries"] });
      navigate(back);
    } catch (cause) {
      const details = cause as { issues?: { message: string }[] };
      setError(details.issues?.[0]?.message ?? (cause instanceof Error ? cause.message : "Salvataggio non confermato. Le modifiche restano nel modulo."));
    } finally { setBusy(false); }
  }
  return <main className="min-h-screen bg-background text-foreground">
    <header className="border-b bg-card"><div className="max-w-6xl mx-auto px-4 sm:px-6 py-6"><Link className="inline-flex min-h-11 items-center underline" to={back}>← Tutti gli itinerari</Link><p className="text-sm uppercase tracking-widest mt-4">{community ? "I tuoi itinerari" : "Redazione Epocar"}</p><h1 className="font-headline text-4xl mt-2">{isNew ? "Nuovo itinerario" : "Modifica itinerario"}</h1></div></header>
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
      {community && <><ContributorIdentity /><p className="text-sm text-muted-foreground my-4">La pubblicazione è diretta, con la tua firma pubblica. Gli altri utenti possono valutare il percorso e la redazione può moderarlo. Se elimini l’account, gli itinerari già pubblicati passano alla revisione della redazione, che può adottarli come «Proposto da un utente della community».</p></>}
      {state !== "normal" && <p role="status" className="border p-4 my-4">{communityStates[state]} · La ripubblicazione richiede un intervento della redazione.</p>}
      {loadError ? <p role="alert">{loadError} Riapri l’itinerario dall’elenco prima di modificarlo.</p> : !loaded ? <p role="status">Caricamento itinerario…</p> : <form onSubmit={save}>
        {error && <p role="alert" className="border border-destructive/40 p-4 mb-6">{error}</p>}
        <fieldset disabled={busy || state === "removed" || (community && (!identity.data?.verified || !identity.data.display_name))} className="min-w-0 grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0 space-y-6">
            <section className="border bg-card p-5 space-y-4"><h2 className="font-headline text-2xl">Il percorso</h2>
              <label className="block">Titolo *<Input required maxLength={160} value={form.title} onChange={e => update({ title: e.target.value, ...(!revision && !customSlug ? { slug: itinerarySlug(e.target.value) } : {}) })} /></label>
              <label className="block">Indirizzo della scheda<Input required maxLength={160} readOnly={!!revision} value={form.slug} onChange={e => { setCustomSlug(true); update({ slug: e.target.value }); }} /><span className="text-xs text-muted-foreground">/itinerari/{form.slug || "titolo-del-percorso"} · Stabile dopo il primo salvataggio, anche se cambi titolo.</span></label>
              <label className="block">Descrizione breve<Textarea maxLength={500} rows={3} value={form.summary} onChange={e => update({ summary: e.target.value })} /></label>
              <RichTextEditor content={form.content} onChange={content => update({ content })} disabled={busy} label="Descrizione del percorso" />
              <div className="grid gap-4 sm:grid-cols-2"><label>Zona<Input maxLength={160} value={form.area} onChange={e => update({ area: e.target.value })} /></label><label>Partenza<Input maxLength={300} value={form.start} onChange={e => update({ start: e.target.value })} /></label><label>Arrivo<Input maxLength={300} value={form.finish} onChange={e => update({ finish: e.target.value })} /></label></div>
              <label className="block">Collegamento al percorso sulla mappa<Input type="url" maxLength={2000} placeholder="https://…" value={form.map_url} onChange={e => update({ map_url: e.target.value })} /><span className="text-xs text-muted-foreground">Inserisci il link HTTPS del percorso che hai verificato, ad esempio Google Maps.</span></label>
            </section>
            <section className="border bg-card p-5 space-y-4"><h2 className="font-headline text-2xl">Le tappe</h2>
              {!form.stops.length && <p className="text-sm text-muted-foreground">Puoi aggiungere soste e luoghi da visitare nell’ordine del percorso.</p>}
              {form.stops.map((item, index) => <fieldset key={index} className="min-w-0 border p-4 space-y-3"><legend className="font-semibold px-1">Tappa {index + 1}</legend>
                <label className="block">Nome tappa {index + 1}<Input required maxLength={160} value={item.name} onChange={e => stop(index, { name: e.target.value })} /></label>
                <label className="block">Località tappa {index + 1}<Input maxLength={300} value={item.location} onChange={e => stop(index, { location: e.target.value })} /></label>
                <label className="block">Descrizione tappa {index + 1}<Textarea maxLength={2000} value={item.description} onChange={e => stop(index, { description: e.target.value })} /></label>
                <label className="block">Mappa tappa {index + 1}<Input type="url" maxLength={2000} value={item.map_url} onChange={e => stop(index, { map_url: e.target.value })} /></label>
                <div className="flex flex-wrap gap-2"><Button variant="outline" type="button" disabled={!index} aria-label={`Sposta su tappa ${index + 1}`} onClick={() => move(index, -1)}>↑ Su</Button><Button variant="outline" type="button" disabled={index === form.stops.length - 1} aria-label={`Sposta giù tappa ${index + 1}`} onClick={() => move(index, 1)}>↓ Giù</Button><Button variant="ghost" type="button" aria-label={`Rimuovi tappa ${index + 1}`} onClick={() => { if (window.confirm("Rimuovere questa tappa?")) update({ stops: form.stops.filter((_, i) => i !== index) }); }}>Rimuovi</Button></div>
              </fieldset>)}
              <Button variant="outline" type="button" disabled={form.stops.length >= 50} onClick={() => update({ stops: [...form.stops, { name: "", location: "", description: "", map_url: "" }] })}>Aggiungi tappa</Button>
            </section>
            <section className="border bg-card p-5 space-y-4"><h2 className="font-headline text-2xl">Dove mangiare ed esperienze</h2>
              <p className="text-sm text-muted-foreground">Consigli facoltativi per chi farà questo giro, indipendenti dalle tappe.</p>
              {form.recommendations.map((item, index) => <fieldset key={index} className="min-w-0 border p-4 space-y-3"><legend className="font-semibold px-1">Consiglio {index + 1}</legend>
                <label className="block">Categoria consiglio {index + 1}<select className="block w-full min-h-11 border border-input bg-background px-3" value={item.category} onChange={e => recommendation(index, { category: e.target.value as typeof item.category })}>{Object.entries(itineraryRecommendationCategories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                <label className="block">Nome consiglio {index + 1} *<Input required maxLength={160} value={item.name} onChange={e => recommendation(index, { name: e.target.value })} /></label>
                <label className="block">Località consiglio {index + 1}<Input maxLength={300} value={item.location} onChange={e => recommendation(index, { location: e.target.value })} /></label>
                <label className="block">Descrizione consiglio {index + 1}<Textarea maxLength={2000} value={item.description} onChange={e => recommendation(index, { description: e.target.value })} /></label>
                <label className="block">Mappa consiglio {index + 1}<Input type="url" maxLength={2000} placeholder="https://…" value={item.map_url} onChange={e => recommendation(index, { map_url: e.target.value })} /></label>
                <div className="flex flex-wrap gap-2"><Button variant="outline" type="button" disabled={!index} aria-label={`Sposta su consiglio ${index + 1}`} onClick={() => moveRecommendation(index, -1)}>↑ Su</Button><Button variant="outline" type="button" disabled={index === form.recommendations.length - 1} aria-label={`Sposta giù consiglio ${index + 1}`} onClick={() => moveRecommendation(index, 1)}>↓ Giù</Button><Button variant="ghost" type="button" aria-label={`Rimuovi consiglio ${index + 1}`} onClick={() => { if (window.confirm("Rimuovere questo consiglio?")) update({ recommendations: form.recommendations.filter((_, i) => i !== index) }); }}>Rimuovi</Button></div>
              </fieldset>)}
              <Button variant="outline" type="button" disabled={form.recommendations.length >= 20} onClick={() => update({ recommendations: [...form.recommendations, { category: "food", name: "", location: "", description: "", map_url: "" }] })}>Aggiungi consiglio</Button>
            </section>
          </div>
          <aside className="min-w-0 space-y-6">
            <section className="border bg-card p-5 space-y-4"><h2 className="font-headline text-2xl">Pubblicazione</h2>
              <label className="block">Visibilità<select className="block w-full min-h-11 border border-input bg-background px-3" disabled={state !== "normal"} value={form.published ? "published" : "draft"} onChange={e => update({ published: e.target.value === "published" })}><option value="draft">Bozza · non visibile</option><option value="published">Pubblicato sul sito</option></select></label>
              <p className="text-sm text-muted-foreground">Per pubblicare completa descrizione breve, descrizione del percorso, partenza, arrivo e mappa. Per ritirare un itinerario scegli Bozza e salva.</p>
              {wasPublished && <Link className="inline-flex min-h-11 items-center underline text-sm" to={`/itinerari/${form.slug}`}>Vedi versione pubblica</Link>}
            </section>
            <section className="border bg-card p-5 space-y-4"><h2 className="font-headline text-2xl">Informazioni utili</h2>
              <fieldset><legend className="text-sm mb-2">Mezzi indicati (facoltativo)</legend>{Object.entries(itineraryVehicles).map(([key, label]) => <label key={key} className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={form.vehicles.includes(key as keyof typeof itineraryVehicles)} onChange={e => update({ vehicles: e.target.checked ? [...form.vehicles, key as keyof typeof itineraryVehicles] : form.vehicles.filter(v => v !== key) })} />{label}</label>)}</fieldset>
              <label className="block">Distanza indicativa (km)<Input type="number" min="0.01" max="100000" step="0.01" value={form.distance_km ?? ""} onChange={e => update({ distance_km: e.target.value ? Number(e.target.value) : null })} /></label>
              <label className="block">Tempo indicativo (minuti)<Input type="number" min="1" max="100000" step="1" value={form.duration_minutes ?? ""} onChange={e => update({ duration_minutes: e.target.value ? Number(e.target.value) : null })} /></label>
            </section>
            <section className="border bg-card p-5 space-y-4"><h2 className="font-headline text-2xl">Copertina (facoltativa)</h2>
              {imageFile && imagePreview ? <img className="w-full aspect-[4/3] object-cover" src={imagePreview} alt="Anteprima copertina" /> : <ItineraryCover row={form} className="w-full aspect-[4/3] object-cover" />}
              <label className="block text-sm">Carica copertina<Input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => { const file = e.target.files?.[0]; if (file) setImageFile(file); e.target.value = ""; }} /></label><p className="text-xs text-muted-foreground">JPEG, PNG o WebP, massimo 5 MB. Le nuove copertine sono riservate finché il percorso non è pubblicato.</p>
              {(imageFile || form.image_url || form.cover_path) && <Button variant="outline" type="button" onClick={() => { setImageFile(null); update({ image_url: "", cover_path: "" }); }}>Rimuovi copertina</Button>}
            </section>
          </aside>
        </fieldset>
        <div className="sticky bottom-0 flex flex-wrap gap-3 border-t bg-background/95 backdrop-blur p-4 mt-6"><Button type="submit" disabled={busy || !form.title.trim() || state === "removed" || (community && (!identity.data?.verified || !identity.data.display_name))}>{busy ? "Salvataggio…" : form.published ? "Salva e pubblica" : wasPublished ? "Ritira e salva bozza" : "Salva bozza"}</Button><Button type="button" variant="outline" disabled={busy} onClick={() => { if (window.confirm("Tornare all’elenco? Le modifiche non salvate andranno perse.")) navigate(back); }}>{community ? "I miei itinerari" : "Dashboard"}</Button></div>
      </form>}
    </div>
  </main>;
}
