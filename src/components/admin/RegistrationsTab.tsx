import { csvCell as csvEscape } from "@/lib/event-booking";
import { collectPages } from "@/lib/pagination";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Download, Trash2, FileDown } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import type { FormField } from "@/lib/form-fields";
import EventBookingsPanel from "./EventBookingsPanel";
import { settingsFrom } from "@/lib/event-booking-schema";
import { useAuth } from "@/hooks/use-auth";

interface EventOption {
  id: string;
  title: string;
  form_fields: FormField[] | null;
  booking_settings?: unknown;
}

interface Registration {
  id: string;
  event_id: string;
  user_id: string | null;
  vehicle_id: string | null;
  guest_name: string | null;
  guest_email: string | null;
  answers: Record<string, { label: string; type: string; value: unknown }> | null;
  created_at: string;
}

interface VehicleInfo {
  id: string;
  type: string | null;
  brand: string | null;
  model: string | null;
  year: number | null;
  plate: string | null;
  user_id: string;
}

interface ProfileInfo {
  user_id: string;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
}

function formatVehicle(v?: VehicleInfo | null): string {
  if (!v) return "—";
  const parts = [v.brand, v.model, v.year].filter(Boolean).join(" ");
  const label = parts || v.type || "Veicolo";
  return v.plate ? `${label} (${v.plate})` : label;
}

function answerToText(v: unknown): string {
  if (v == null) return "";
  if (Array.isArray(v)) return v.join(", ");
  if (typeof v === "object") {
    const o = v as { filename?: string };
    if (o?.filename) return o.filename;
  }
  return String(v);
}

async function openRegistrationFile(path: string) {
  const { data, error } = await supabase.storage
    .from("registration-uploads")
    .createSignedUrl(path, 60 * 60);
  if (error || !data?.signedUrl) {
    toast({
      title: "Impossibile aprire il file",
      description: error?.message || "Riprova più tardi.",
      variant: "destructive",
    });
    return;
  }
  window.open(data.signedUrl, "_blank", "noopener,noreferrer");
}


export default function RegistrationsTab() {
  const { isAdmin } = useAuth();
  const generation=useRef({value:0}).current;
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(false);
  const [events, setEvents] = useState<EventOption[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<string>("");
  const [regs, setRegs] = useState<Registration[]>([]);
  const [vehiclesById, setVehiclesById] = useState<Record<string, VehicleInfo>>({});
  const [profilesByUser, setProfilesByUser] = useState<Record<string, ProfileInfo>>({});

  useEffect(() => {
    let active=true;
    collectPages(async(from,to)=>{
      let result=await supabase.from("events").select("id,title,form_fields,booking_settings").order("created_at",{ascending:false}).order("id").range(from,to);
      if(result.error&&["42703","PGRST204"].includes(result.error.code))result=await supabase.from("events").select("id,title,form_fields").order("created_at",{ascending:false}).order("id").range(from,to) as typeof result;
      return {data:result.data as unknown as EventOption[]|null,error:result.error};
    }).then(list=>{if(active){setEvents(list);setSelectedEvent(previous=>previous||list[0]?.id||"");}})
      .catch(()=>{if(active)setError("Elenco eventi non disponibile. Riapri la sezione per riprovare.");});
    return ()=>{active=false;generation.value++;};
  }, [generation]);

  const fetchRegs = useCallback(async (eventId: string) => {
    const current=++generation.value;setLoading(true);setError("");
    try {
    const list = await collectPages((from,to) => supabase.from("event_registrations").select("*").eq("event_id",eventId).order("created_at",{ascending:false}).order("id").range(from,to)) as unknown as Registration[];
    if(current!==generation.value)return;

    // Also pull vehicles referenced directly OR by any "vehicle" answer field
    const vehicleIds = new Set<string>();
    list.forEach((r) => {
      if (r.vehicle_id) vehicleIds.add(r.vehicle_id);
      Object.values(r.answers || {}).forEach((a) => {
        if (a?.type === "vehicle" && typeof a.value === "string") vehicleIds.add(a.value);
      });
    });
    const userIds = Array.from(new Set(list.map((r) => r.user_id).filter(Boolean) as string[]));

    const vRows:VehicleInfo[]=[],pRows:ProfileInfo[]=[];
    const ids=Array.from(vehicleIds);
    for(let i=0;i<ids.length;i+=100)vRows.push(...await collectPages((from,to)=>supabase.from("vehicles").select("id,type,brand,model,year,plate,user_id").in("id",ids.slice(i,i+100)).order("id").range(from,to)) as VehicleInfo[]);
    for(let i=0;i<userIds.length;i+=100)pRows.push(...await collectPages((from,to)=>supabase.from("profiles").select("user_id,first_name,last_name,phone").in("user_id",userIds.slice(i,i+100)).order("user_id").range(from,to)) as ProfileInfo[]);
    if(current!==generation.value)return;
    setRegs(list);setVehiclesById(Object.fromEntries(vRows.map(v=>[v.id,v])));setProfilesByUser(Object.fromEntries(pRows.map(p=>[p.user_id,p])));
    } catch {if(current===generation.value)setError("Iscrizioni non aggiornate. Verifica la connessione e riprova.");}
    finally {if(current===generation.value)setLoading(false);}

  }, [generation]);

  useEffect(() => {
    setRegs([]);setVehiclesById({});setProfilesByUser({});
    if (selectedEvent) void fetchRegs(selectedEvent);
    return ()=>{generation.value++;};
  }, [selectedEvent,fetchRegs,generation]);

  const currentEvent = events.find((e) => e.id === selectedEvent);
  const fields = (currentEvent?.form_fields as FormField[]) || [];
  const nonVehicleFields = fields.filter(
    (f) => f.type !== "vehicle" && f.type !== "document",
  );

  const handleDelete = async (id: string) => {
    if (loading || !confirm("Eliminare questa iscrizione?")) return;
    setLoading(true);
    try {const result=await supabase.from("event_registrations").delete().eq("id",id).select("id").single();if(result.error)throw result.error;await fetchRegs(selectedEvent);}
    catch {setError("Eliminazione non confermata. Aggiorna l’elenco prima di riprovare.");}
    finally {setLoading(false);}
  };

  const nameFor = (r: Registration): string => {
    if (r.guest_name) return r.guest_name;
    if (r.user_id) {
      const p = profilesByUser[r.user_id];
      const full = [p?.first_name, p?.last_name].filter(Boolean).join(" ").trim();
      return full || "Utente registrato";
    }
    return "—";
  };

  const vehicleFor = (r: Registration): VehicleInfo | null => {
    if (r.vehicle_id && vehiclesById[r.vehicle_id]) return vehiclesById[r.vehicle_id];
    for (const a of Object.values(r.answers || {})) {
      if (a?.type === "vehicle" && typeof a.value === "string" && vehiclesById[a.value]) {
        return vehiclesById[a.value];
      }
    }
    return null;
  };

  const exportCsv = () => {
    if (!currentEvent || loading || error) return;
    const headers = ["Data", "Nome", "Email", "Veicolo", ...nonVehicleFields.map((f) => f.label)];
    const rows = regs.map((r) => {
      const name = nameFor(r);
      const email = r.guest_email || "";
      const date = new Date(r.created_at).toLocaleString("it-IT");
      const vehicle = formatVehicle(vehicleFor(r));
      const answers = nonVehicleFields.map((f) => answerToText(r.answers?.[f.id]?.value));
      return [date, name, email, vehicle, ...answers].map(csvEscape).join(",");
    });
    const csv = [headers.map(csvEscape).join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `iscrizioni-${currentEvent.title.replace(/\s+/g, "-")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1 max-w-md">
          <Select value={selectedEvent} onValueChange={setSelectedEvent}>
            <SelectTrigger aria-label="Evento da consultare">
              <SelectValue placeholder="Seleziona un evento" />
            </SelectTrigger>
            <SelectContent>
              {events.map((e) => (
                <SelectItem key={e.id} value={e.id}>{e.title}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button variant="outline" size="sm" onClick={exportCsv} disabled={regs.length === 0 || loading || !!error}>
          <Download className="h-4 w-4 mr-1" />
          Export CSV
        </Button>
        <span className="text-sm text-muted-foreground">{regs.length} iscrizioni</span>
      </div>

      {currentEvent && settingsFrom(currentEvent.booking_settings).enabled && <EventBookingsPanel key={selectedEvent} eventId={selectedEvent} />}
      {error && <div role="alert" className="border border-destructive/40 p-3"><p>{error}</p>{selectedEvent && <Button variant="outline" disabled={loading} onClick={()=>fetchRegs(selectedEvent)}>Riprova</Button>}</div>}
      {loading ? <p role="status">Caricamento iscrizioni…</p> : regs.length === 0 ? (
        <p className="text-muted-foreground text-sm py-12 text-center">
          {error ? "Elenco non disponibile." : "Nessuna iscrizione per questo evento."}
        </p>
      ) : (
        <div className="border border-border bg-card overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Data</TableHead>
                <TableHead>Nome</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Veicolo</TableHead>
                {nonVehicleFields.map((f) => (
                  <TableHead key={f.id}>{f.label}</TableHead>
                ))}
                {isAdmin && <TableHead className="w-16" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {regs.map((r) => (
                <TableRow key={r.id}>
                  <TableCell data-label="Data" className="text-xs">
                    {new Date(r.created_at).toLocaleString("it-IT")}
                  </TableCell>
                  <TableCell data-label="Nome">{nameFor(r)}</TableCell>
                  <TableCell data-label="Email">{r.guest_email || "—"}</TableCell>
                  <TableCell data-label="Veicolo" className="text-sm">{formatVehicle(vehicleFor(r))}</TableCell>
                  {nonVehicleFields.map((f) => (
                    <TableCell data-label={f.label} key={f.id} className="text-sm">
                      {(() => {
                        const raw = r.answers?.[f.id]?.value;
                        if (f.type === "file_upload" && raw && typeof raw === "object") {
                          const o = raw as { path?: string; filename?: string };
                          if (o.path) {
                            return (
                              <button
                                type="button"
                                onClick={() => o.path && openRegistrationFile(o.path)}
                                className="inline-flex items-center gap-1 underline"
                              >
                                <FileDown className="h-3 w-3" />
                                {o.filename || "File"}
                              </button>
                            );
                          }
                        }
                        return answerToText(raw);
                      })()}
                    </TableCell>
                  ))}
                  {isAdmin && (
                    <TableCell data-label="Azioni">
                      <Button variant="ghost" size="icon" disabled={loading || !!error} aria-label={`Elimina iscrizione di ${nameFor(r)}`} onClick={() => handleDelete(r.id)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}