import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { itineraryRpc, useContributor } from "@/lib/itineraries";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function ContributorIdentity() {
  const { user } = useAuth();
  const query = useContributor(user?.id);
  const cache = useQueryClient();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => { setName(query.data?.display_name ?? ""); }, [query.data?.display_name]);
  async function save(event: FormEvent) {
    event.preventDefault(); if (busy) return;
    setBusy(true); setMessage("");
    try { await itineraryRpc("itinerary_set_name", { _name: name.trim() }); await cache.invalidateQueries({ queryKey: ["itinerary-contributor"] }); await cache.invalidateQueries({ queryKey: ["itineraries"] }); await cache.invalidateQueries({ queryKey: ["itinerary-feedback"] }); setMessage("Nome pubblico salvato."); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Nome non salvato."); }
    finally { setBusy(false); }
  }
  if (!user) return null;
  return <section className="border bg-card text-foreground p-5 space-y-3" aria-label="Identità dei contributi">
    <h2 className="font-headline text-2xl">Il tuo nome pubblico</h2>
    <p className="text-sm text-muted-foreground">Scegli una firma per itinerari e valutazioni. Non pubblichiamo nome, cognome, email o garage del tuo profilo. La firma non deve essere unica.</p>
    {query.isPending ? <p role="status">Verifica account…</p> : query.isError ? <p role="alert">Contributi non disponibili. <button className="underline" onClick={() => query.refetch()}>Riprova</button></p>
      : !query.data.verified ? <div className="space-y-3"><p>Per contribuire serve un’email verificata. Gli account in cancellazione non possono pubblicare.</p><Button variant="outline" disabled={busy} onClick={async () => {
        if (!user.email) return; setBusy(true); setMessage("");
        try { const result = await supabase.auth.resend({ type: "signup", email: user.email, options: { emailRedirectTo: `${window.location.origin}/auth?next=%2Faccount%3Ftab%3Ditinerari` } }); setMessage(result.error ? "Invio non riuscito. Riprova tra poco." : "Controlla la tua casella per la conferma."); }
        catch { setMessage("Invio non riuscito. Riprova tra poco."); } finally { setBusy(false); }
      }}>Reinvia conferma email</Button> <Button variant="outline" onClick={() => query.refetch()}>Ho verificato, aggiorna</Button></div>
        : <form onSubmit={save} className="flex flex-wrap items-end gap-3"><label className="basis-full sm:flex-1 min-w-0">Firma pubblica<Input required minLength={2} maxLength={60} value={name} onChange={e => setName(e.target.value)} /></label><Button className="w-full sm:w-auto" disabled={busy || name.trim().length < 2}>Salva nome pubblico</Button></form>}
    {message && <p role="status">{message}</p>}
  </section>;
}
