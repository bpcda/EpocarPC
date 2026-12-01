import { describe, expect, it, vi } from "vitest";
import { formatItineraryDuration, emptyItinerary, itineraryInputSchema, itinerarySlug, listItineraries, loadItinerary, saveItinerary, uploadItineraryImage } from "@/lib/itineraries";

const api = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), storage: { from: vi.fn() } }));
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
    api.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202" } });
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
    api.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "stale_revision" } });
    api.from.mockClear();
    const row = record();
    await expect(saveItinerary(row, 1, "mine")).rejects.toThrow(/modificato/);
    expect(api.rpc).toHaveBeenLastCalledWith("itinerary_save", expect.objectContaining({ _revision: 1, _scope: "mine", _data: expect.objectContaining({ id: row.id }) }));
    expect(api.rpc.mock.calls.slice(-1)[0]?.[1]._data).not.toHaveProperty("revision");
    expect(api.from).not.toHaveBeenCalled();
  });
  it("rejects unsafe cover formats and oversized files before uploading", async () => {
    api.storage.from.mockClear();
    await expect(uploadItineraryImage(new File(["<svg/>"], "cover.svg", { type: "image/svg+xml" }))).rejects.toThrow(/JPEG/);
    await expect(uploadItineraryImage(new File([new Uint8Array(5 * 1024 * 1024 + 1)], "big.png", { type: "image/png" }))).rejects.toThrow(/5 MB/);
    expect(api.storage.from).not.toHaveBeenCalled();
  });
});

it("validates recommendation categories, limits, optional fields and legacy empty defaults", () => {
  const base = { ...emptyItinerary(), title: "Giro", slug: "giro" };
  const item = { category: "food", name: "Trattoria", location: "", description: "", map_url: "" };
  expect(itineraryInputSchema.parse({ ...base, recommendations: undefined }).recommendations).toEqual([]);
  expect(itineraryInputSchema.safeParse({ ...base, recommendations: [item, { ...item, category: "experience" }] }).success).toBe(true);
  for (const recommendations of [Array(21).fill(item), [{ ...item, category: "other" }], [{ ...item, name: " " }], [{ ...item, map_url: "http://example.com" }], [{ ...item, description: "x".repeat(2001) }]]) {
    expect(itineraryInputSchema.safeParse({ ...base, recommendations }).success).toBe(false);
  }
});

it("formats itinerary durations in hours above 59 minutes", () => {
  for (const [minutes, label] of [[1,"1 min"],[59,"59 min"],[60,"1h"],[61,"1h 1 min"],[120,"2h"],[130,"2h 10 min"]] as const) {
    expect(formatItineraryDuration(minutes)).toBe(label);
  }
});
