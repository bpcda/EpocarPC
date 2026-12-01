import { cleanup,render,screen,fireEvent,waitFor } from "@testing-library/react";
import { afterEach,beforeEach,expect,it,vi } from "vitest";
import ShootingExport from "@/components/admin/ShootingExport";
const mocks=vi.hoisted(()=>({load:vi.fn(),download:vi.fn(),pdf:vi.fn(),excel:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{}}));
vi.mock("@/lib/shooting-export",async original=>({...await original<typeof import("@/lib/shooting-export")>(),loadShootingExport:mocks.load,downloadShootingFile:mocks.download}));
vi.mock("@/lib/shooting-export-pdf",()=>({buildShootingPdf:mocks.pdf}));
vi.mock("@/lib/shooting-export-excel",()=>({buildShootingWorkbook:mocks.excel}));
beforeEach(()=>{vi.clearAllMocks();mocks.load.mockResolvedValue([{id:"synthetic",day:"2026-12-03",starts:"18:30",values:[]}]);mocks.pdf.mockResolvedValue({output:()=>new Blob(["PDF"])});mocks.excel.mockResolvedValue(new Uint8Array([1,2,3]));});
afterEach(cleanup);
it("exports all evenings to Excel by default, independently from agenda list filters",async()=>{
 render(<ShootingExport day="2026-12-03"/>);
 fireEvent.click(screen.getByRole("button",{name:"Esporta Excel"}));
 await waitFor(()=>expect(mocks.download).toHaveBeenCalledWith(expect.any(Blob),"Epocar_Shooting_tutte-le-serate_tutti.xlsx"));
 expect(mocks.load).toHaveBeenCalledWith({day:null,state:""},expect.any(Function));
 expect(screen.getByRole("status")).toHaveTextContent("Prenotazioni esportate: 1 · Excel.");
});
it("exports the chosen evening and state to PDF",async()=>{
 render(<ShootingExport day="2026-12-17"/>);
 fireEvent.change(screen.getByLabelText("Serate da esportare"),{target:{value:"day"}});
 fireEvent.change(screen.getByLabelText("Stato da esportare"),{target:{value:"confirmed"}});
 fireEvent.click(screen.getByRole("button",{name:"Esporta PDF"}));
 await waitFor(()=>expect(mocks.download).toHaveBeenCalledWith(expect.any(Blob),"Epocar_Shooting_2026-12-17_confirmed.pdf"));
 expect(mocks.load).toHaveBeenCalledWith({day:"2026-12-17",state:"confirmed"},expect.any(Function));
});
it("does not generate a partial file or expose server errors when loading fails",async()=>{
 mocks.load.mockRejectedValue(new Error("private request body"));
 render(<ShootingExport day="2026-12-03"/>);
 fireEvent.click(screen.getByRole("button",{name:"Esporta PDF"}));
 await waitFor(()=>expect(screen.getByRole("status")).toHaveTextContent("Esportazione non completata"));
 expect(screen.queryByText("private request body")).not.toBeInTheDocument();
 expect(mocks.pdf).not.toHaveBeenCalled();expect(mocks.download).not.toHaveBeenCalled();
 expect(screen.getByRole("button",{name:"Esporta Excel"})).toBeEnabled();
});
