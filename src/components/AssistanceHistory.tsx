import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { DECLARATIONS } from "@/lib/association";
import { assistanceRpc, assistanceHistorySchema, openAssistance } from "@/lib/membership-assistance";

export function AssistanceHistory({ id }: { id: string }) {
 const [items, setItems] = useState<ReturnType<typeof assistanceHistorySchema.parse>>([]);
 const [error, setError] = useState("");
 useEffect(() => { let active = true;
  assistanceRpc("membership_assistance_history", { _id: id }).then(data => { if (active) setItems(assistanceHistorySchema.parse(data)); }).catch(() => { if (active) setError("Storico assistenza non disponibile."); });
  return () => { active = false; };
 }, [id]);
 return <section className="space-y-3"><h3 className="text-xl">Assistenza della segreteria</h3>{error && <p role="alert">{error}</p>}
 {items.length === 0 && !error && <p>Nessun intervento registrato.</p>}
 <ul className="space-y-4">{items.map(e => <li key={e.id} className="border-t pt-3 break-words"><p>{e.action === "submitted" ? "Invio assistito" : "Dati corretti"} · {new Date(e.created_at).toLocaleString("it-IT")}</p>{e.reason && <p>{e.reason}</p>}
 {e.documented_declarations.length > 0 && <ul className="list-disc pl-5">{DECLARATIONS.filter(d => e.documented_declarations.includes(d.key)).map(d => <li key={d.key}>Documentata: {d.label}</li>)}</ul>}
 {e.evidence_path && <Button variant="outline" type="button" className="mt-2 h-auto whitespace-normal text-left" onClick={() => openAssistance(e.evidence_path!).catch(() => setError("Documento non disponibile."))}>Apri documento: {e.evidence_filename}</Button>}</li>)}</ul></section>;
}
