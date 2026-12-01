import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ItineraryEditor from "@/components/itineraries/ItineraryEditor";
import ItineraryFeedback, { ReportContribution } from "@/components/itineraries/ItineraryFeedback";
import ItineraryReports, { ModerateItinerary } from "@/components/admin/ItineraryModeration";
import { emptyItinerary, itineraryRpc, loadFeedback, loadItinerary, saveItinerary, useContributor, useItineraryCommunity } from "@/lib/itineraries";

const auth = vi.hoisted(() => ({ user: { id: "10000000-0000-4000-8000-000000000001", email: "private@example.invalid" } }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => auth }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/components/RichTextEditor", () => ({ default: ({ content, onChange, label, disabled }: { content: string; onChange: (value: string) => void; label: string; disabled: boolean }) => <textarea aria-label={label} disabled={disabled} value={content} onChange={e => onChange(e.target.value)} /> }));
vi.mock("@/lib/itineraries", async original => ({ ...await original<typeof import("@/lib/itineraries")>(), itineraryRpc: vi.fn(), loadFeedback: vi.fn(), loadItinerary: vi.fn(), saveItinerary: vi.fn(), useContributor: vi.fn(), useItineraryCommunity: vi.fn() }));
const row = () => ({ ...emptyItinerary(), id: "20000000-0000-4000-8000-000000000002", title: "Giro", slug: "giro", summary: "Un giro", content: "<p>Paesaggio</p>", start: "A", finish: "B", map_url: "https://maps.google.com/?q=B", revision: 1, created_at: "2026-12-01", updated_at: "2026-12-01", published: true });
const reviewId = "30000000-0000-4000-8000-000000000003";
function show(element: React.ReactNode, path = "/") {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[path]}>{element}</MemoryRouter></QueryClientProvider>);
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useContributor).mockReturnValue({ data: { display_name: "Nome pubblico", verified: true }, isPending: false, isError: false } as ReturnType<typeof useContributor>);
  vi.mocked(useItineraryCommunity).mockReturnValue({ data: true } as ReturnType<typeof useItineraryCommunity>);
  vi.mocked(itineraryRpc).mockResolvedValue(null);
  vi.mocked(loadFeedback).mockResolvedValue({ count: 0, mine: null, rows: [] });
});

it("keeps creation disabled for unverified accounts without treating association roles as verification", async () => {
  vi.mocked(useContributor).mockReturnValue({ data: { display_name: "Nickname", verified: false }, isPending: false, isError: false } as ReturnType<typeof useContributor>);
  show(<Routes><Route path="/account/itinerari/:id" element={<ItineraryEditor community />} /></Routes>, "/account/itinerari/nuovo");
  const title = await screen.findByLabelText("Titolo *");
  expect(title).toBeDisabled(); expect(screen.getByRole("button", { name: "Reinvia conferma email" })).toBeVisible();
  expect(saveItinerary).not.toHaveBeenCalled();
});
it("uses the personal scope and retains data after a refused publication", async () => {
  vi.mocked(saveItinerary).mockRejectedValue(new Error("Contenuto nascosto"));
  show(<Routes><Route path="/account/itinerari/:id" element={<ItineraryEditor community />} /></Routes>, "/account/itinerari/nuovo");
  fireEvent.change(await screen.findByLabelText("Titolo *"), { target: { value: "Giro personale" } });
  fireEvent.click(screen.getByRole("button", { name: "Salva bozza" }));
  await screen.findByRole("alert");
  expect(saveItinerary).toHaveBeenCalledWith(expect.objectContaining({ title: "Giro personale", slug: "giro-personale", published: false }), 0, "mine");
  expect(screen.getByLabelText("Titolo *")).toHaveValue("Giro personale");
});
it("allows editing a hidden draft but disables its publication control", async () => {
  const item = { ...row(), published: false, community_state: "hidden" as const, is_owner: true };
  vi.mocked(loadItinerary).mockResolvedValue(item);
  show(<Routes><Route path="/account/itinerari/:id" element={<ItineraryEditor community />} /></Routes>, `/account/itinerari/${item.id}`);
  expect(await screen.findByLabelText("Titolo *")).toBeEnabled();
  expect(screen.getByLabelText("Visibilità")).toBeDisabled();
  expect(loadItinerary).toHaveBeenCalledWith(item.id, "mine");
});
it("submits one editable rating and renders public advice as plain text", async () => {
  vi.mocked(loadFeedback).mockResolvedValue({ count: 1, mine: { id: reviewId, score: 3, comment: "Prima versione", revision: 4, hidden: false, deleted: false }, rows: [{ id: reviewId, author_name: "Nome pubblico", score: 3, comment: '<img src=x onerror="alert(1)">', created_at: "2026-12-01", updated_at: "2026-12-01", is_mine: true }] });
  const rendered = show(<ItineraryFeedback row={row()} />);
  const vote = await screen.findByLabelText("Il tuo voto");
  await waitFor(() => expect(vote).toHaveValue("3"));
  fireEvent.change(vote, { target: { value: "5" } });
  fireEvent.change(screen.getByLabelText(/Un consiglio per chi farà/), { target: { value: "Una sosta utile" } });
  fireEvent.click(screen.getByRole("button", { name: "Salva valutazione" }));
  await screen.findByText("Valutazione salvata.");
  expect(itineraryRpc).toHaveBeenCalledWith("itinerary_review_save", { _id: reviewId, _itinerary: row().id, _score: 5, _comment: "Una sosta utile", _revision: 4 });
  expect(rendered.container.querySelector("img[src=x]")).toBeNull();
  expect(screen.getByText('<img src=x onerror="alert(1)">')).toBeInTheDocument();
});
it("does not offer self-ratings or re-publication of moderated reviews", async () => {
  show(<ItineraryFeedback row={{ ...row(), is_owner: true }} />);
  expect(screen.queryByLabelText("Il tuo voto")).not.toBeInTheDocument(); cleanup();
  vi.mocked(loadFeedback).mockResolvedValue({ count: 0, mine: { id: reviewId, score: 3, comment: "Nascosto", revision: 7, hidden: true, deleted: false }, rows: [] });
  vi.spyOn(window, "confirm").mockReturnValue(true);
  show(<ItineraryFeedback row={row()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Elimina la mia valutazione" }));
  await screen.findByText("Valutazione eliminata.");
  expect(itineraryRpc).toHaveBeenCalledWith("itinerary_review_remove", { _id: reviewId, _revision: 7 });
  expect(screen.queryByLabelText("Il tuo voto")).not.toBeInTheDocument();
});
it("sends reports privately without adding a caller-supplied identity", async () => {
  show(<ReportContribution itineraryId={row().id} reviewId={reviewId} />);
  fireEvent.click(screen.getByRole("button", { name: "Segnala valutazione" }));
  fireEvent.change(screen.getByLabelText("Nota riservata alla redazione"), { target: { value: "Da verificare" } });
  fireEvent.click(screen.getByRole("button", { name: "Invia segnalazione" }));
  await screen.findByText(/Segnalazione inviata/);
  expect(itineraryRpc).toHaveBeenCalledWith("itinerary_report", { _id: expect.any(String), _itinerary: row().id, _review: reviewId, _reason: "incorrect", _note: "Da verificare" });
});
it("moderates the reported review using its own revision and requires a reason", async () => {
  const report = { id: "40000000-0000-4000-8000-000000000004", itinerary_id: row().id, review_id: reviewId, title: "Giro", slug: "giro", reason: "inappropriate", note: "Nota privata", revision: 1, itinerary_revision: 8, review_revision: 5, review_hidden: false, comment: "Da verificare", score: 2, community_state: "normal", reporter_name: "Nome pubblico", created_at: "2026-12-01" };
  vi.mocked(itineraryRpc).mockImplementation(async name => name === "itinerary_report_list" ? { count: 1, rows: [report] } : null);
  vi.spyOn(window, "prompt").mockReturnValue("Motivazione della redazione");
  show(<ItineraryReports />);
  fireEvent.click(await screen.findByRole("button", { name: "Nascondi valutazione" }));
  await screen.findByText("Decisione salvata.");
  expect(itineraryRpc).toHaveBeenCalledWith("itinerary_moderate", { _itinerary: row().id, _review: reviewId, _revision: 5, _hide: true, _reason: "Motivazione della redazione" });
});
it("adopts an orphan as a draft without publishing it", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  show(<ModerateItinerary row={{ ...row(), published: false, community_state: "orphan" }} />);
  fireEvent.click(screen.getByRole("button", { name: "Adotta come bozza" }));
  await screen.findByText("Decisione salvata.");
  expect(itineraryRpc).toHaveBeenCalledWith("itinerary_adopt", { _id: row().id, _revision: 1 });
  expect(itineraryRpc).not.toHaveBeenCalledWith("itinerary_save", expect.anything());
});
