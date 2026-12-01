import { z } from "zod";
import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export const itineraryVehicles = { auto: "Auto", moto: "Moto", vespa: "Vespa" } as const;
export const itinerarySlug = (title: string) => title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 160).replace(/-$/, "");
const https = z.string().trim().max(2000).refine(value => {
  if (!value) return true;
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password && !/\s/.test(value); }
  catch { return false; }
}, "Inserisci un collegamento HTTPS valido, senza credenziali.");
export const itineraryStopSchema = z.object({
  name: z.string().trim().min(1, "Ogni tappa deve avere un nome.").max(160),
  location: z.string().trim().max(300), description: z.string().trim().max(2000), map_url: https,
});
export const itineraryInputSchema = z.object({
  id: z.string().uuid(), title: z.string().trim().min(1, "Inserisci il titolo.").max(160),
  slug: z.string().max(160).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Controlla l’indirizzo: usa lettere minuscole, numeri e trattini."),
  summary: z.string().trim().max(500), content: z.string().trim().max(50000),
  area: z.string().trim().max(160), start: z.string().trim().max(300), finish: z.string().trim().max(300),
  vehicles: z.array(z.enum(["auto", "moto", "vespa"])).max(3),
  image_url: https, map_url: https,
  distance_km: z.number().finite().positive().max(100000).nullable(),
  duration_minutes: z.number().int().positive().max(100000).nullable(),
  stops: z.array(itineraryStopSchema).max(50), published: z.boolean(),
}).superRefine((row, ctx) => {
  if (!row.published) return;
  for (const key of ["summary", "start", "finish", "map_url"] as const) {
    if (!row[key]) ctx.addIssue({ code: "custom", path: [key], message: "Per pubblicare completa descrizione breve, partenza, arrivo e mappa." });
  }
  if (!row.content.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim()) {
    ctx.addIssue({ code: "custom", path: ["content"], message: "Per pubblicare inserisci la descrizione del percorso." });
  }
});
export type ItineraryInput = z.infer<typeof itineraryInputSchema>;
export type ItineraryStop = z.infer<typeof itineraryStopSchema>;
export type Itinerary = ItineraryInput & { revision: number; created_at: string; updated_at: string };
const itinerarySchema = itineraryInputSchema.and(z.object({ revision: z.number().int().positive(), created_at: z.string(), updated_at: z.string() })) as z.ZodType<Itinerary>;
export const emptyItinerary = (): ItineraryInput => ({ id: crypto.randomUUID(), title: "", slug: "", summary: "", content: "", area: "", start: "", finish: "", vehicles: [], image_url: "", map_url: "", distance_km: null, duration_minutes: null, stops: [], published: false });
// Installed independently on the external instance; keep generated managed types unchanged.
const table = () => (supabase as SupabaseClient).from("itineraries");
function failure(error: { code?: string } | null): never {
  if (error?.code === "PGRST205" || error?.code === "42P01") throw new Error("Il catalogo itinerari richiede l’aggiornamento del database.");
  if (error?.code === "23505") throw new Error("Indirizzo già utilizzato o tentativo di salvataggio già presente. Controlla l’elenco prima di riprovare.");
  if (error?.code === "PGRST116") throw new Error("L’itinerario è stato modificato o eliminato da un altro amministratore. Riaprilo dall’elenco; le tue modifiche restano nel modulo.");
  throw new Error("Operazione non confermata. Controlla i dati e aggiorna l’elenco prima di riprovare.");
}
export interface ItineraryFilters { page: number; search?: string; vehicle?: string; status?: string }
export const ITINERARY_PAGE_SIZE = 24;
export async function listItineraries(filters: ItineraryFilters, admin = false) {
  let query = table().select("*", { count: "exact" });
  if (!admin || filters.status === "published") query = query.eq("published", true);
  else if (filters.status === "draft") query = query.eq("published", false);
  if (filters.search?.trim()) query = query.ilike("search_text", `%${filters.search.trim().replace(/[\\%_]/g, "\\$&")}%`);
  if (filters.vehicle) query = query.contains("vehicles", [filters.vehicle]);
  const offset = Math.max(0, filters.page) * ITINERARY_PAGE_SIZE;
  const { data, error, count } = await query.order("title").order("id").range(offset, offset + ITINERARY_PAGE_SIZE - 1);
  if (error) failure(error);
  return { rows: itinerarySchema.array().parse(data ?? []), count: count ?? 0 };
}
export async function loadItinerary(value: string, admin = false): Promise<Itinerary | null> {
  if (!(admin ? z.string().uuid() : z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)).safeParse(value).success) return null;
  let query = table().select("*").eq(admin ? "id" : "slug", value);
  if (!admin) query = query.eq("published", true);
  const { data, error } = await query.maybeSingle();
  if (error) failure(error);
  return data ? itinerarySchema.parse(data) : null;
}
export async function saveItinerary(input: ItineraryInput, revision: number) {
  const values = itineraryInputSchema.parse(input);
  const { id, slug, ...changes } = values;
  const query = revision ? table().update(changes).eq("id", id).eq("revision", revision) : table().insert({ id, slug, ...changes });
  const { data, error } = await query.select("*").single();
  if (error || !data) failure(error);
  return itinerarySchema.parse(data);
}
export async function deleteItinerary(row: Itinerary) {
  const { data, error } = await table().delete().eq("id", row.id).eq("revision", row.revision).select("id").single();
  if (error || !data) failure(error);
}
export async function uploadItineraryImage(file: File) {
  const extensions: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
  if (!extensions[file.type] || !file.size || file.size > 5 * 1024 * 1024) throw new Error("Scegli JPEG, PNG o WebP fino a 5 MB.");
  const path = `itinerary-${crypto.randomUUID()}.${extensions[file.type]}`;
  const { error } = await supabase.storage.from("event-images").upload(path, file, { contentType: file.type });
  if (error) throw new Error("Caricamento della copertina non riuscito. Riprova.");
  return supabase.storage.from("event-images").getPublicUrl(path).data.publicUrl;
}
export function useItineraries(filters: ItineraryFilters, owner?: string) {
  return useQuery({ queryKey: ["itineraries", owner ?? "public", filters], queryFn: () => listItineraries(filters, !!owner), gcTime: owner ? 0 : undefined });
}
