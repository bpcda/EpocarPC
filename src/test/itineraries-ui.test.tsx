import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Itinerari, { ItineraryDetail } from "@/pages/Itinerari";
import AdminItineraryEditor from "@/pages/AdminItineraryEditor";
import TesseraDigitale from "@/pages/TesseraDigitale";
import { emptyItinerary, loadItinerary, saveItinerary, useItineraries } from "@/lib/itineraries";
import { futureFeatures } from "@/lib/future-features";

const auth = vi.hoisted(() => ({ user: null as null | { id: string } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => auth }));
vi.mock("@/components/Navbar", () => ({ default: () => null }));
vi.mock("@/components/Footer", () => ({ default: () => null }));
vi.mock("@/components/PageMeta", () => ({ default: () => null }));
vi.mock("@/components/RichTextEditor", () => ({ default: ({ content, onChange, label }: { content: string; onChange: (value: string) => void; label: string }) => <textarea aria-label={label} value={content} onChange={e => onChange(e.target.value)} /> }));
vi.mock("@/lib/itineraries", async original => ({ ...await original<typeof import("@/lib/itineraries")>(), useItineraries: vi.fn(), loadItinerary: vi.fn(), saveItinerary: vi.fn() }));
const row = () => ({ ...emptyItinerary(), title: "Giro dei borghi", slug: "giro-dei-borghi", summary: "Un giro in collina", content: "<p>Paesaggio</p>", start: "Piacenza", finish: "Bobbio", map_url: "https://maps.google.com/?q=Bobbio", published: true, revision: 1, created_at: "2026-12-01", updated_at: "2026-12-01" });
function show(element: React.ReactNode, path = "/") {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[path]}>{element}</MemoryRouter></QueryClientProvider>);
}
afterEach(cleanup);
beforeEach(() => { vi.clearAllMocks(); auth.user = null; });

it("keeps Wallet out of future features and sends visitors to the existing socio tab through login", () => {
  expect(futureFeatures.map(feature => feature.path)).toEqual(["/community/social"]);
  show(<TesseraDigitale />);
  expect(screen.getByText("Disponibile per i soci")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Vai alla tua tessera/ })).toHaveAttribute("href", "/auth?next=%2Faccount%3Ftab%3Dsocio");
  expect(screen.getByText(/non avvengono automaticamente/)).toBeInTheDocument();
  cleanup(); auth.user = { id: "socio" }; show(<TesseraDigitale />);
  expect(screen.getByRole("link", { name: /Vai alla tua tessera/ })).toHaveAttribute("href", "/account?tab=socio");
});

it("searches, filters and paginates without cutting the total catalog", () => {
  vi.mocked(useItineraries).mockReturnValue({ data: { rows: [row()], count: 51 }, isPending: false, isError: false, isFetching: false } as ReturnType<typeof useItineraries>);
  show(<Itinerari />);
  expect(screen.getByRole("link", { name: /Giro dei borghi/ })).toHaveAttribute("href", "/itinerari/giro-dei-borghi");
  fireEvent.click(screen.getByRole("button", { name: "Successivi" }));
  expect(useItineraries).toHaveBeenLastCalledWith({ page: 1 });
  fireEvent.change(screen.getByLabelText("Mezzo"), { target: { value: "vespa" } });
  expect(useItineraries).toHaveBeenLastCalledWith({ page: 0, vehicle: "vespa" });
  fireEvent.change(screen.getByLabelText("Cerca per titolo o zona"), { target: { value: "Bobbio" } });
  expect(useItineraries).toHaveBeenLastCalledWith({ page: 0, vehicle: "vespa", search: "Bobbio" });
});

it("distinguishes an empty catalog from a recoverable failure", () => {
  vi.mocked(useItineraries).mockReturnValue({ data: { rows: [], count: 0 }, isPending: false, isError: false, isFetching: false } as ReturnType<typeof useItineraries>);
  show(<Itinerari />); expect(screen.getByText("Il prossimo giro parte da qui")).toBeInTheDocument();
  expect(screen.queryByRole("list", { name: "Itinerari pubblicati" })).not.toBeInTheDocument(); cleanup();
  const refetch = vi.fn();
  vi.mocked(useItineraries).mockReturnValue({ isPending: false, isError: true, refetch } as unknown as ReturnType<typeof useItineraries>);
  show(<Itinerari />); fireEvent.click(screen.getByRole("button", { name: "Riprova" })); expect(refetch).toHaveBeenCalled();
});

it("renders ordered stops and safe external map links on a public detail", async () => {
  vi.mocked(loadItinerary).mockResolvedValue({ ...row(), stops: [{ name: "Castello", location: "Borgo", description: "Una sosta", map_url: "" }] });
  show(<Routes><Route path="/itinerari/:slug" element={<ItineraryDetail />} /></Routes>, "/itinerari/giro-dei-borghi");
  await screen.findByRole("heading", { name: "Giro dei borghi" });
  expect(screen.getByText("1. Castello")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Apri il percorso sulla mappa/ })).toHaveAttribute("rel", "noopener noreferrer");
});

it("preserves editor fields and stable address when a concurrent save fails", async () => {
  const saved = row();
  vi.mocked(loadItinerary).mockResolvedValue(saved);
  vi.mocked(saveItinerary).mockRejectedValue(new Error("Modificato da un altro amministratore"));
  show(<Routes><Route path="/admin/itinerari/:id" element={<AdminItineraryEditor />} /></Routes>, `/admin/itinerari/${saved.id}`);
  const title = await screen.findByLabelText("Titolo *");
  fireEvent.change(title, { target: { value: "Titolo rivisto" } });
  expect(screen.getByLabelText(/Indirizzo della scheda/)).toHaveValue("giro-dei-borghi");
  fireEvent.click(screen.getByRole("button", { name: "Salva e pubblica" }));
  await screen.findByRole("alert");
  expect(title).toHaveValue("Titolo rivisto"); expect(screen.getByRole("button", { name: "Salva e pubblica" })).toBeEnabled();
  expect(saveItinerary).toHaveBeenCalledWith(expect.objectContaining({ id: saved.id, title: "Titolo rivisto", slug: "giro-dei-borghi" }), 1, "admin");
});

it("reorders stops, saves a draft and returns to the itinerary dashboard", async () => {
  vi.mocked(saveItinerary).mockResolvedValue({ ...row(), published: false });
  show(<Routes><Route path="/admin/itinerari/:id" element={<AdminItineraryEditor />} /><Route path="/admin" element={<p>Elenco itinerari</p>} /></Routes>, "/admin/itinerari/nuovo");
  fireEvent.change(await screen.findByLabelText("Titolo *"), { target: { value: "Nuovo giro" } });
  fireEvent.click(screen.getByRole("button", { name: "Aggiungi tappa" }));
  fireEvent.change(screen.getByLabelText("Nome tappa 1"), { target: { value: "Prima" } });
  fireEvent.click(screen.getByRole("button", { name: "Aggiungi tappa" }));
  fireEvent.change(screen.getByLabelText("Nome tappa 2"), { target: { value: "Seconda" } });
  fireEvent.click(screen.getByRole("button", { name: "Sposta su tappa 2" }));
  expect(screen.getByLabelText("Nome tappa 1")).toHaveValue("Seconda");
  fireEvent.click(screen.getByRole("button", { name: "Salva bozza" }));
  await waitFor(() => expect(saveItinerary).toHaveBeenCalledWith(expect.objectContaining({ title: "Nuovo giro", slug: "nuovo-giro", published: false, stops: [expect.objectContaining({ name: "Seconda" }), expect.objectContaining({ name: "Prima" })] }), 0, "admin"));
  await screen.findByText("Elenco itinerari");
});

it("shows suggestions as plain text with safe map links and hides an empty section", async () => {
  vi.mocked(loadItinerary).mockResolvedValue({ ...row(), recommendations: [{ category: "food", name: "Trattoria", location: "Borgo", description: "<b>Consiglio</b>", map_url: "https://example.com/mappa" }, { category: "experience", name: "Museo", location: "", description: "Una visita", map_url: "" }] });
  const detail = <Routes><Route path="/itinerari/:slug" element={<ItineraryDetail />} /></Routes>;
  show(detail, "/itinerari/giro-dei-borghi");
  await screen.findByRole("heading", { name: "Dove mangiare ed esperienze" });
  expect(screen.getByText("<b>Consiglio</b>").querySelector("b")).toBeNull();
  expect(screen.getByRole("link", { name: /Apri sulla mappa/ })).toHaveAttribute("rel", "noopener noreferrer");
  cleanup(); vi.mocked(loadItinerary).mockResolvedValue(row());
  show(detail, "/itinerari/giro-dei-borghi");
  await screen.findByRole("heading", { name: "Giro dei borghi" });
  expect(screen.queryByRole("heading", { name: "Dove mangiare ed esperienze" })).not.toBeInTheDocument();
});

it("edits, reorders and removes recommendations, then restores saved fields on reopening", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  vi.mocked(saveItinerary).mockResolvedValue(row());
  show(<Routes><Route path="/admin/itinerari/:id" element={<AdminItineraryEditor />} /><Route path="/admin" element={<p>Salvato</p>} /></Routes>, "/admin/itinerari/nuovo");
  fireEvent.change(await screen.findByLabelText("Titolo *"), { target: { value: "Giro con soste" } });
  fireEvent.click(screen.getByRole("button", { name: "Aggiungi consiglio" }));
  fireEvent.change(screen.getByLabelText("Nome consiglio 1 *"), { target: { value: "Trattoria" } });
  fireEvent.click(screen.getByRole("button", { name: "Aggiungi consiglio" }));
  fireEvent.change(screen.getByLabelText("Categoria consiglio 2"), { target: { value: "experience" } });
  fireEvent.change(screen.getByLabelText("Nome consiglio 2 *"), { target: { value: "Museo" } });
  fireEvent.click(screen.getByRole("button", { name: "Sposta su consiglio 2" }));
  expect(screen.getByLabelText("Nome consiglio 1 *")).toHaveValue("Museo");
  fireEvent.click(screen.getByRole("button", { name: "Aggiungi consiglio" }));
  fireEvent.click(screen.getByRole("button", { name: "Rimuovi consiglio 3" }));
  fireEvent.click(screen.getByRole("button", { name: "Salva bozza" }));
  await screen.findByText("Salvato");
  const saved = vi.mocked(saveItinerary).mock.calls[0][0];
  expect(saved.recommendations.map(item => item.name)).toEqual(["Museo", "Trattoria"]);
  cleanup(); vi.mocked(loadItinerary).mockResolvedValue({ ...row(), ...saved });
  show(<Routes><Route path="/admin/itinerari/:id" element={<AdminItineraryEditor />} /></Routes>, `/admin/itinerari/${saved.id}`);
  expect(await screen.findByLabelText("Nome consiglio 1 *")).toHaveValue("Museo");
  expect(screen.getByLabelText("Categoria consiglio 1")).toHaveValue("experience");
  vi.mocked(window.confirm).mockRestore();
});
