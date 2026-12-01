import { AssistanceHistory } from "@/components/AssistanceHistory";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { APPLICATION_STATUS, APPLICATION_PERSONAL_FIELDS, DECLARATIONS, REQUESTED_CATEGORIES, emptyForm, formFromRow, personalStep, associativeStep, stepErrors, type ApplicationForm } from "@/lib/association";
import { assistanceRpc, assistanceRowSchema, correctionPayload, loadAssistance, uploadAssistance, type AssistanceRow } from "@/lib/membership-assistance";

export default function ApplicationAssistance({ id, close, changed }: { id: string; close: () => void; changed: () => void }) {
 const [row, setRow] = useState<AssistanceRow | null>(null);
 const [form, setForm] = useState<ApplicationForm>(emptyForm);
 const [dirty, setDirty] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
 const [message, setMessage] = useState(""), [review, setReview] = useState(false);
 const [reason, setReason] = useState(""), [file, setFile] = useState<File | null>(null), [documented, setDocumented] = useState<string[]>([]);
 const panel = useRef<HTMLElement>(null);
 const busyRef = useRef(false);
 const upload = useRef<{ file: File; path: string } | null>(null);
 const request = useRef({ save: crypto.randomUUID(), submit: crypto.randomUUID() });
 function apply(data: AssistanceRow) { setRow(data); setForm(formFromRow(data, emptyForm())); setDirty(false); setReview(false); }
 async function reload() { setBusy(true); setError(""); try { apply(await loadAssistance(id)); } catch (e) { setError(e instanceof Error ? e.message : "Domanda non disponibile."); } finally { busyRef.current=false; setBusy(false); } }
 useEffect(() => { let active = true; loadAssistance(id).then(data => { if (active) { apply(data); window.requestAnimationFrame(() => panel.current?.scrollIntoView?.({ block: "start" })); } }).catch(e => { if (active) setError(e instanceof Error ? e.message : "Domanda non disponibile."); }); return () => { active = false; }; }, [id]);
 const errors = { ...stepErrors(personalStep, form), ...stepErrors(associativeStep, form) };
 const missingDeclarations = DECLARATIONS.filter(d => d.required && !row?.[d.key]);
 function edit(k: keyof ApplicationForm, value: string) { setForm(f => ({ ...f, [k]: value })); setDirty(true); setReview(false); setMessage(""); request.current.save = crypto.randomUUID(); }
 async function save() {
  if (!row || busyRef.current) return; busyRef.current=true; setBusy(true); setError(""); setMessage("");
  try { const data = await assistanceRpc("membership_assistance_save", { _id: id, _revision: row.assistance_revision, _data: correctionPayload(form), _request: request.current.save }); apply(assistanceRowSchema.parse(data)); request.current.save = crypto.randomUUID(); changed(); setMessage("Correzioni salvate."); }
  catch (e) { setError(e instanceof Error ? e.message : "Correzioni non salvate."); } finally { busyRef.current=false; setBusy(false); }
 }
 async function submit() {
  if (!row || busyRef.current || dirty) return; busyRef.current=true; setBusy(true); setError(""); setMessage("");
  try {
   let path: string | null = null;
   if (file) { if (upload.current?.file !== file) upload.current = { file, path: await uploadAssistance(id, file) }; path = upload.current.path; }
   const data = await assistanceRpc("membership_assistance_submit", { _id: id, _revision: row.assistance_revision, _request: request.current.submit, _reason: reason.trim(), _path: path, _filename: file?.name.slice(0,255) ?? null, _declarations: documented });
   apply(assistanceRowSchema.parse(data)); request.current.submit = crypto.randomUUID(); changed(); setMessage("Domanda inviata con assistenza. Sarà esaminata dall’associazione.");
  } catch (e) { setError(e instanceof Error ? e.message : "Invio non confermato."); } finally { busyRef.current=false; setBusy(false); }
 }
 const editable = row?.status === "draft" && row.application_kind === "electronic";
 return <section ref={panel} className="scroll-mt-24 border bg-card text-foreground p-4 sm:p-6 space-y-5" aria-label="Dettaglio domanda">
  <div className="flex flex-wrap gap-3 justify-between"><h3 className="text-2xl">Domanda di {row?.full_name ?? "ammissione"}</h3><Button variant="outline" disabled={busy} onClick={() => { if (!dirty || window.confirm("Chiudere senza salvare le correzioni?")) close(); }}>Chiudi dettaglio</Button></div>
  {error && <div role="alert" className="border p-4 space-y-3"><p>{error} I dati nel modulo restano disponibili.</p><Button variant="outline" disabled={busy} onClick={() => { if (!dirty || window.confirm("Ricaricare? Le correzioni non salvate andranno perse.")) void reload(); }}>Ricarica domanda</Button></div>}
  {message && <p role="status">{message}</p>}
  {!row ? !error && <p role="status">Caricamento…</p> : <>
   <p className="text-sm break-words">Stato: {APPLICATION_STATUS[row.status as keyof typeof APPLICATION_STATUS] ?? row.status} · Ultima modifica: {new Date(row.updated_at).toLocaleString("it-IT")} · {row.id}</p>
   <p className="text-sm text-muted-foreground">Sono mostrati i dati salvati. Non possiamo recuperare valori digitati ma non salvati o scartati perché non validi.</p>
   {!!Object.keys(errors).length && editable && <div className="border p-4"><h4 className="font-semibold">Da completare o correggere</h4><ul className="list-disc pl-5">{Object.entries(errors).map(([k, v]) => <li key={k}><a className="underline" href={`#assist-${k}`}>{APPLICATION_PERSONAL_FIELDS.find(f => f[0] === k)?.[1] ?? (k === "requested_category" ? "Categoria" : k)}: {v}</a></li>)}</ul></div>}
   <fieldset disabled={busy || !editable || review} className="grid gap-4 sm:grid-cols-2 min-w-0">
    {APPLICATION_PERSONAL_FIELDS.map(([key,label,type]) => <label key={key} className="min-w-0" htmlFor={`assist-${key}`}>{label}<Input id={`assist-${key}`} type={type} value={form[key]} aria-invalid={!!errors[key]} onChange={e => edit(key,e.target.value)} /></label>)}
    <label>Categoria richiesta<select id="assist-requested_category" className="block min-h-11 w-full border bg-background px-3" value={form.requested_category} onChange={e => edit("requested_category",e.target.value)}><option value="">Da scegliere</option>{REQUESTED_CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></label>
    <label>Motivazione<Textarea maxLength={1000} value={form.motivation} onChange={e => edit("motivation",e.target.value)} /></label><label>Note del richiedente<Textarea maxLength={1000} value={form.applicant_notes} onChange={e => edit("applicant_notes",e.target.value)} /></label>
   </fieldset>
   <section><h4 className="text-xl mb-3">Dichiarazioni del richiedente</h4><ul className="space-y-2">{DECLARATIONS.map(d => <li key={d.key}>{row[d.key] ? `Accettata online il ${new Date(String(row[d.key])).toLocaleString("it-IT")}` : d.required ? "Non accettata online" : "Consenso facoltativo non espresso"} · {d.label}</li>)}</ul></section>
   {editable && <><Button disabled={busy || !dirty || review} onClick={save}>Salva correzioni</Button>
    <section className="border-t pt-5 space-y-4"><h4 className="text-xl">Invio per conto del richiedente</h4><p>Le dichiarazioni mancanti devono risultare dalla richiesta documentata del richiedente. Non saranno registrate come accettazioni effettuate sul sito. L’invio non attribuisce la qualità di socio.</p>
     <label className="block">Motivo dell’assistenza *<Textarea maxLength={1000} value={reason} disabled={busy || review} onChange={e => { setReason(e.target.value); request.current.submit = crypto.randomUUID(); }} /></label>
     <label className="block">Domanda o richiesta documentata (PDF, JPG, PNG; massimo 10 MB)<Input type="file" accept="application/pdf,image/jpeg,image/png" disabled={busy || review} onChange={e => { setFile(e.target.files?.[0] ?? null); request.current.submit = crypto.randomUUID(); }} /></label>
     {missingDeclarations.map(d => <label key={d.key} className="flex gap-3 items-start"><input type="checkbox" className="mt-1" disabled={busy || review} checked={documented.includes(d.key)} onChange={e => { setDocumented(v => e.target.checked ? [...v,d.key] : v.filter(k => k !== d.key)); request.current.submit = crypto.randomUUID(); }} /><span>Il documento attesta: {d.label}</span></label>)}
     {dirty && <p role="status">Salva le correzioni prima di preparare l’invio.</p>}
     {!review ? <Button disabled={busy || dirty || !!Object.keys(errors).length || !reason.trim() || (missingDeclarations.length > 0 && (!file || missingDeclarations.some(d => !documented.includes(d.key))))} onClick={() => { setReview(true); panel.current?.scrollIntoView?.({ block: "start" }); }}>Rivedi e prepara invio</Button>
      : <div className="border p-4 space-y-3"><h4 className="font-semibold">Conferma invio assistito</h4><p>Controlla i dati e le dichiarazioni riportati sopra. Il motivo e il documento selezionato saranno conservati nello storico.</p><p>{reason}</p>{file && <p>Documento: {file.name}</p>}<div className="flex flex-wrap gap-3"><Button disabled={busy} onClick={submit}>{busy ? "Invio in corso…" : "Conferma e invia domanda"}</Button><Button variant="outline" disabled={busy} onClick={() => setReview(false)}>Torna alle correzioni</Button></div></div>}
    </section></>}
   <AssistanceHistory key={row.assistance_revision} id={id} />
  </>}
 </section>;
}
