import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { itineraryVehicles, ITINERARY_PAGE_SIZE, type ItineraryFilters } from "@/lib/itineraries";

export function ItineraryControls({ filters, change, admin = false }: { filters: ItineraryFilters; change: (filters: ItineraryFilters) => void; admin?: boolean }) {
  const set = (values: Partial<ItineraryFilters>) => change({ ...filters, ...values, page: 0 });
  return <div className="grid gap-3 sm:grid-cols-2 lg:flex lg:items-end border border-border p-4 bg-card">
    <label className="block flex-1 text-sm">Cerca per titolo o zona<Input type="search" maxLength={160} value={filters.search ?? ""} onChange={e => set({ search: e.target.value })} /></label>
    <label className="block text-sm">Mezzo<select className="block w-full min-h-11 border border-input bg-background px-3" value={filters.vehicle ?? ""} onChange={e => set({ vehicle: e.target.value })}>
      <option value="">Tutti i mezzi</option>{Object.entries(itineraryVehicles).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select></label>
    <label className="block text-sm">Provenienza<select className="block w-full min-h-11 border border-input bg-background px-3" value={filters.source ?? ""} onChange={e => set({ source: e.target.value })}><option value="">Redazione e community</option><option value="editorial">Redazione</option><option value="community">Community</option></select></label>
    {admin && <label className="block text-sm">Stato<select className="block w-full min-h-11 border border-input bg-background px-3" value={filters.status ?? ""} onChange={e => set({ status: e.target.value })}><option value="">Tutti gli stati</option><option value="draft">Bozze</option><option value="published">Pubblicati</option><option value="hidden">Nascosti</option><option value="orphan">Da adottare</option><option value="removed">Rimossi</option></select></label>}
  </div>;
}
export function ItineraryPagination({ page, count, change, busy }: { page: number; count: number; change: (page: number) => void; busy: boolean }) {
  const pages = Math.max(1, Math.ceil(count / ITINERARY_PAGE_SIZE));
  return <nav aria-label="Pagine itinerari" className="flex flex-wrap items-center justify-between gap-3 mt-8">
    <Button variant="outline" disabled={!page || busy} onClick={() => change(page - 1)}>Precedenti</Button>
    <p role="status" className="text-sm">{count} itinerari · Pagina {page + 1} di {pages}</p>
    <Button variant="outline" disabled={page + 1 >= pages || busy} onClick={() => change(page + 1)}>Successivi</Button>
  </nav>;
}
