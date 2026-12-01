import { describe, expect, it, vi } from "vitest";
import { emptyItinerary, itineraryInputSchema, itinerarySlug, listItineraries, loadItinerary, saveItinerary, uploadItineraryImage } from "@/lib/itineraries";

const api = vi.hoisted(() => ({ from: vi.fn(), storage: { from: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: api }));
const record = () => ({ ...emptyItinerary(), title: "Giro", slug: "giro", revision: 1, created_at: "2026-12-01", updated_at: "2026-12-01" });
describe("itinerary boundaries", () => {
  it("allows an incomplete draft but requires meaningful content and a safe map before publication", () => {
    const input = { ...emptyItinerary(), title: "Vallée e città", slug: itinerarySlug("Vallée e città") };
    expect(input.slug).toBe("vallee-e-citta");
    expect(itineraryInputSchema.safeParse(input).success).toBe(true);
    expect(itineraryInputSchema.safeParse({ ...input, published: true }).success).toBe(false);
    const ready = { ...input, summary: "Un giro", content: "<p>Paesaggio</p>", start: "A", finish: "B", map_url: "https://maps.google.com/?q=B", published: true };
    expect(itineraryInputSchema.safeParse(ready).success).toBe(true);
    expect(itineraryInputSchema.safeParse({ ...ready, content: "<p>&nbsp;</p>" }).success).toBe(false);
    for (const map_url of ["javascript:alert(1)", "http://maps.google.com", "https://user:password@example.com", "https://example.com/with space"]) {
      expect(itineraryInputSchema.safeParse({ ...ready, map_url }).success).toBe(false);
    }
    expect(itineraryInputSchema.safeParse({ ...input, stops: [{ name: "Tappa", location: "", description: "", map_url: "javascript:alert(1)" }] }).success).toBe(false);
  });
  it("requests the full requested page with server search and vehicle filters, excluding drafts", async () => {
    const q = { select: vi.fn(), eq: vi.fn(), ilike: vi.fn(), contains: vi.fn(), order: vi.fn(), range: vi.fn() };
    for (const key of ["select", "eq", "ilike", "contains", "order"] as const) q[key].mockReturnValue(q);
    q.range.mockResolvedValue({ data: [record()], count: 51, error: null }); api.from.mockReturnValue(q);
    const result = await listItineraries({ page: 2, search: "Piacenza", vehicle: "auto" });
    expect(q.eq).toHaveBeenCalledWith("published", true);
    expect(q.ilike).toHaveBeenCalledWith("search_text", "%Piacenza%");
    expect(q.contains).toHaveBeenCalledWith("vehicles", ["auto"]);
    expect(q.range).toHaveBeenCalledWith(48, 71); expect(result.count).toBe(51);
    q.eq.mockClear(); await listItineraries({ page: 0 }, true); expect(q.eq).not.toHaveBeenCalled();
  });
  it("does not query invalid addresses or identifiers", async () => {
    api.from.mockClear();
    expect(await loadItinerary("../admin")).toBeNull();
    expect(await loadItinerary("not-a-uuid", true)).toBeNull();
    expect(api.from).not.toHaveBeenCalled();
  });
  it("never overwrites a concurrent revision or submits server-owned columns", async () => {
    const q = { update: vi.fn(), eq: vi.fn(), select: vi.fn(), single: vi.fn() };
    for (const key of ["update", "eq", "select"] as const) q[key].mockReturnValue(q);
    q.single.mockResolvedValue({ data: null, error: { code: "PGRST116" } }); api.from.mockReturnValue(q);
    await expect(saveItinerary(record(), 1)).rejects.toThrow(/altro amministratore/);
    expect(q.eq).toHaveBeenCalledWith("revision", 1);
    expect(q.update.mock.calls[0][0]).not.toHaveProperty("slug");
    expect(q.update.mock.calls[0][0]).not.toHaveProperty("revision");
  });
  it("rejects unsafe cover formats and oversized files before uploading", async () => {
    api.storage.from.mockClear();
    await expect(uploadItineraryImage(new File(["<svg/>"], "cover.svg", { type: "image/svg+xml" }))).rejects.toThrow(/JPEG/);
    await expect(uploadItineraryImage(new File([new Uint8Array(5 * 1024 * 1024 + 1)], "big.png", { type: "image/png" }))).rejects.toThrow(/5 MB/);
    expect(api.storage.from).not.toHaveBeenCalled();
  });
});
