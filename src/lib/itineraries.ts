import { z } from "zod";
import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

const db: SupabaseClient = supabase;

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
export const itineraryRecommendationCategories = { food: "Dove mangiare", experience: "Esperienza" } as const;
export const itineraryRecommendationSchema = itineraryStopSchema.extend({ category: z.enum(["food", "experience"]) });
export type ItineraryRecommendation = z.infer<typeof itineraryRecommendationSchema>;
export const itineraryInputSchema = z.object({
  id: z.string().uuid(), title: z.string().trim().min(1, "Inserisci il titolo.").max(160),
  slug: z.string().max(160).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Controlla l’indirizzo: usa lettere minuscole, numeri e trattini."),
  summary: z.string().trim().max(500), content: z.string().trim().max(50000),
  area: z.string().trim().max(160), start: z.string().trim().max(300), finish: z.string().trim().max(300),
  vehicles: z.array(z.enum(["auto", "moto", "vespa"])).max(3),
  image_url: https, map_url: https, cover_path: z.string().max(250).default(""),
  distance_km: z.number().finite().positive().max(100000).nullable(),
  duration_minutes: z.number().int().positive().max(100000).nullable(),
  stops: z.array(itineraryStopSchema).max(50), recommendations: z.array(itineraryRecommendationSchema).max(20).default([]), published: z.boolean(),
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
export type Itinerary = ItineraryInput & { revision: number; created_at: string; updated_at: string; source?: "editorial" | "community" | "adopted"; author_name?: string; is_owner?: boolean; community_state?: "normal" | "hidden" | "removed" | "orphan"; rating_average?: number | null; rating_count?: number };
const itinerarySchema = itineraryInputSchema.and(z.object({ revision: z.number().int().positive(), created_at: z.string(), updated_at: z.string(), source: z.enum(["editorial", "community", "adopted"]).optional(), author_name: z.string().optional(), is_owner: z.boolean().optional(), community_state: z.enum(["normal", "hidden", "removed", "orphan"]).optional(), rating_average: z.number().nullable().optional(), rating_count: z.number().int().nonnegative().optional() })) as z.ZodType<Itinerary>;
export const emptyItinerary = (): ItineraryInput => ({ id: crypto.randomUUID(), title: "", slug: "", summary: "", content: "", area: "", start: "", finish: "", vehicles: [], image_url: "", map_url: "", distance_km: null, duration_minutes: null, stops: [], recommendations: [], published: false });
// Installed independently on the external instance; keep generated managed types unchanged.
const table = () => (supabase as SupabaseClient).from("itineraries");
function failure(error: { code?: string } | null): never {
  if (error?.code === "PGRST205" || error?.code === "42P01") throw new Error("Il catalogo itinerari richiede l’aggiornamento del database.");
  if (error?.code === "23505") throw new Error("Indirizzo già utilizzato o tentativo di salvataggio già presente. Controlla l’elenco prima di riprovare.");
  if (error?.code === "PGRST116") throw new Error("L’itinerario è stato modificato o eliminato da un altro amministratore. Riaprilo dall’elenco; le tue modifiche restano nel modulo.");
  throw new Error("Operazione non confermata. Controlla i dati e aggiorna l’elenco prima di riprovare.");
}
export type ItineraryScope = "public" | "mine" | "admin";
export interface ItineraryFilters { page: number; search?: string; vehicle?: string; status?: string; source?: string }
const messages: Record<string, string> = {
  verified_email_required: "Per contribuire serve un account con email verificata. Se hai richiesto la cancellazione, i contributi sono bloccati.",
  public_name_required: "Scegli prima il tuo nome pubblico.", owner_required: "Puoi modificare solo i tuoi contributi.",
  admin_required: "Questa operazione è riservata agli amministratori.", stale_revision: "Il contenuto è stato modificato. Riaprilo dall’elenco; le tue modifiche restano qui.",
  content_hidden: "Questo contributo è stato ritirato o nascosto dalla moderazione. Non puoi ripubblicarlo.",
  self_review: "Non puoi valutare un tuo itinerario.", daily_limit: "Hai raggiunto il limite giornaliero. Riprova domani.",
  itinerary_unavailable: "Questo itinerario non è più disponibile.", reason_required: "Inserisci una motivazione per la moderazione.",
  adoption_required: "Questo itinerario richiede la revisione e l’adozione della redazione.",
  itinerary_schema_not_ready: "Il modulo community richiede l’aggiornamento completo del database.",
};
export async function itineraryRpc(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const { data, error } = await db.rpc(name, args);
  if (error) {
    if (error.code === "PGRST202") throw new Error("Il modulo community non è ancora installato.");
    if (messages[error.message]) throw new Error(messages[error.message]);
    failure(error);
  }
  return data;
}
const scopeOf = (value: boolean | ItineraryScope) => typeof value === "boolean" ? value ? "admin" : "public" : value;
export const ITINERARY_PAGE_SIZE = 24;
export async function listItineraries(filters: ItineraryFilters, admin: boolean | ItineraryScope = false) {
  const scope = scopeOf(admin);
  const rpc = await db.rpc("itinerary_list", { _scope: scope, _page: filters.page, _search: filters.search ?? "", _vehicle: filters.vehicle ?? "", _status: filters.status ?? "", _source: filters.source ?? "" });
  if (!rpc.error) return z.object({ rows: itinerarySchema.array(), count: z.number().int().nonnegative() }).parse(rpc.data);
  if (rpc.error.code !== "PGRST202") throw new Error("Catalogo non disponibile. Riprova.");
  if (scope === "mine") throw new Error("Il modulo community non è ancora installato.");
  if (filters.source === "community" || ["hidden", "orphan", "removed"].includes(filters.status ?? "")) return { rows: [], count: 0 };
  let query = table().select("*", { count: "exact" });
  if (scope === "public" || filters.status === "published") query = query.eq("published", true);
  else if (filters.status === "draft") query = query.eq("published", false);
  if (filters.search?.trim()) query = query.ilike("search_text", `%${filters.search.trim().replace(/[\\%_]/g, "\\$&")}%`);
  if (filters.vehicle) query = query.contains("vehicles", [filters.vehicle]);
  const offset = Math.max(0, filters.page) * ITINERARY_PAGE_SIZE;
  const { data, error, count } = await query.order("title").order("id").range(offset, offset + ITINERARY_PAGE_SIZE - 1);
  if (error) failure(error);
  return { rows: itinerarySchema.array().parse(data ?? []), count: count ?? 0 };
}
export async function loadItinerary(value: string, admin: boolean | ItineraryScope = false): Promise<Itinerary | null> {
  const scope = scopeOf(admin);
  if (!(scope !== "public" ? z.string().uuid() : z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)).safeParse(value).success) return null;
  const rpc = await db.rpc("itinerary_get", { _value: value, _scope: scope });
  if (!rpc.error) return rpc.data ? itinerarySchema.parse(rpc.data) : null;
  if (rpc.error.code !== "PGRST202" || scope === "mine") throw new Error("Itinerario non disponibile. Riprova.");
  let query = table().select("*").eq(scope !== "public" ? "id" : "slug", value);
  if (scope === "public") query = query.eq("published", true);
  const { data, error } = await query.maybeSingle();
  if (error) failure(error);
  return data ? itinerarySchema.parse(data) : null;
}
export async function saveItinerary(input: ItineraryInput, revision: number, scope: "admin" | "mine" = "admin") {
  const values = itineraryInputSchema.parse(input);
  return itinerarySchema.parse(await itineraryRpc("itinerary_save", { _data: values, _revision: revision, _scope: scope }));
}
export async function deleteItinerary(row: Itinerary) {
  await itineraryRpc("itinerary_remove", { _id: row.id, _revision: row.revision });
}
export async function uploadItineraryImage(file: File) {
  const extensions: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
  if (!extensions[file.type] || !file.size || file.size > 5 * 1024 * 1024) throw new Error("Scegli JPEG, PNG o WebP fino a 5 MB.");
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Accedi prima di caricare una copertina.");
  const path = `${data.user.id}/${crypto.randomUUID()}.${extensions[file.type]}`;
  const { error } = await supabase.storage.from("itinerary-community-images").upload(path, file, { contentType: file.type });
  if (error) throw new Error("Caricamento della copertina non riuscito. Riprova.");
  return path;
}
export function useItineraries(filters: ItineraryFilters, owner?: string, scope: "admin" | "mine" = "admin") {
  const { user } = useAuth();
  return useQuery({ queryKey: ["itineraries", owner ?? user?.id ?? "public", owner ? scope : "public", filters], queryFn: () => listItineraries(filters, owner ? scope : "public"), gcTime: owner || user ? 0 : undefined });
}
export function useItineraryCommunity() {
  return useQuery({ queryKey: ["itinerary-community"], queryFn: async () => { const { data, error } = await db.rpc("itinerary_capabilities"); return !error && data === 2; }, staleTime: 60_000, retry: false });
}
export const contributorSchema = z.object({ display_name: z.string().nullable(), verified: z.boolean() });
export function useContributor(userId?: string) {
  return useQuery({ queryKey: ["itinerary-contributor", userId], queryFn: async () => contributorSchema.parse(await itineraryRpc("itinerary_identity")), enabled: !!userId, gcTime: 0 });
}
const myReviewSchema = z.object({ id: z.string().uuid(), score: z.number().int().min(1).max(5), comment: z.string(), revision: z.number().int(), hidden: z.boolean(), deleted: z.boolean() });
export const feedbackSchema = z.object({ count: z.number().int(), mine: myReviewSchema.nullable(), rows: z.array(z.object({ id: z.string().uuid(), score: z.number().int().min(1).max(5), comment: z.string(), author_name: z.string(), created_at: z.string(), updated_at: z.string(), is_mine: z.boolean().nullable() })) });
export const loadFeedback = async (id: string, page: number) => feedbackSchema.parse(await itineraryRpc("itinerary_feedback", { _itinerary: id, _page: page }));
export const reportReasons = { spam: "Spam", inappropriate: "Contenuto inappropriato", incorrect: "Informazioni da correggere", other: "Altro" } as const;
export const communityStates = { normal: "", hidden: "Nascosto dalla moderazione", removed: "Rimosso", orphan: "Da valutare dalla redazione" } as const;
export const reportListSchema = z.object({ count: z.number().int(), rows: z.array(z.object({ id: z.string().uuid(), itinerary_id: z.string().uuid(), review_id: z.string().uuid().nullable(), title: z.string(), slug: z.string(), reason: z.string(), note: z.string(), revision: z.number().int(), itinerary_revision: z.number().int(), review_revision: z.number().int().nullable(), review_hidden: z.boolean().nullable(), comment: z.string().nullable(), score: z.number().nullable(), community_state: z.enum(["normal", "hidden", "removed", "orphan"]), reporter_name: z.string().nullable(), created_at: z.string() })) });
export const historySchema = z.object({ count: z.number().int(), rows: z.array(z.object({ id: z.number(), action: z.string(), reason: z.string(), created_at: z.string() })) });

export function formatItineraryDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return hours ? `${hours}h${remainder ? ` ${remainder} min` : ""}` : `${minutes} min`;
}
