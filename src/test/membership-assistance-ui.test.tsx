import { cleanup,render,screen,fireEvent,waitFor } from "@testing-library/react";
import { afterEach,beforeEach,expect,it,vi } from "vitest";
import ApplicationAssistance from "@/components/admin/ApplicationAssistance";
import { applicationError,draftOmittedFields,emptyForm } from "@/lib/association";
import { correctionPayload } from "@/lib/membership-assistance";

const mock=vi.hoisted(()=>({rpc:vi.fn(),upload:vi.fn(),load:vi.fn()}));
vi.mock("@/lib/membership-assistance",async original=>({...await original<typeof import("@/lib/membership-assistance")>(),assistanceRpc:mock.rpc,loadAssistance:mock.load,uploadAssistance:mock.upload}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{}}));
const id="10000000-0000-4000-8000-000000000001";
const row=()=>({id,user_id:"20000000-0000-4000-8000-000000000002",assistance_revision:2,application_kind:"electronic",status:"draft",full_name:"Mario Rossi",created_at:"2026-12-01",updated_at:"2026-12-01",first_name:"Mario",last_name:"Rossi",birth_date:"1980-05-01",birth_place:"Piacenza",tax_code:"RSSMRA80E01G535X",email:"m@example.org",phone:"+39 3331234567",address:"Via Roma 1",postal_code:"29121",city:"Piacenza",province:"PC",requested_category:"Ordinario",motivation:"",applicant_notes:"",statute_accepted_at:"2026-10-01",regulation_accepted_at:"2026-10-01",admission_requested_at:"2026-10-01",rules_commitment_at:"2026-10-01",privacy_accepted_at:null,communications_consent_at:null});
beforeEach(()=>{vi.clearAllMocks();mock.load.mockResolvedValue(row());mock.rpc.mockResolvedValue([]);mock.upload.mockResolvedValue("admin/application/evidence.pdf");});
afterEach(cleanup);
it("shows missing declarations without letting admins tick online consent, then requires documentary evidence before review",async()=>{
 render(<ApplicationAssistance id={id} close={vi.fn()} changed={vi.fn()} />);
 await screen.findByDisplayValue("Mario");
 expect(screen.getByText(/Non accettata online/)).toBeInTheDocument();
 expect(screen.getByText(/Consenso facoltativo non espresso/)).toBeInTheDocument();
 fireEvent.change(screen.getByLabelText("Motivo dell’assistenza *"),{target:{value:"Richiesta ricevuta"}});
 expect(screen.getByRole("button",{name:"Rivedi e prepara invio"})).toBeDisabled();
 fireEvent.click(screen.getByRole("checkbox",{name:/Il documento attesta/}));
 fireEvent.change(screen.getByLabelText(/Domanda o richiesta documentata/),{target:{files:[new File(["document"],"domanda.pdf",{type:"application/pdf"})]}});
 fireEvent.click(screen.getByRole("button",{name:"Rivedi e prepara invio"}));
 expect(screen.getByRole("button",{name:"Conferma e invia domanda"})).toBeEnabled();
 mock.rpc.mockImplementation(async(name:string)=>name==="membership_assistance_submit"?{...row(),status:"submitted",submission_method:"assisted",assistance_revision:3}:[]);
 fireEvent.click(screen.getByRole("button",{name:"Conferma e invia domanda"}));
 await screen.findByText(/Domanda inviata con assistenza/);
 expect(mock.rpc).toHaveBeenCalledWith("membership_assistance_submit",expect.objectContaining({_id:id,_revision:2,_reason:"Richiesta ricevuta",_declarations:["privacy_accepted_at"],_path:"admin/application/evidence.pdf"}));
 expect(screen.queryByRole("button",{name:"Conferma e invia domanda"})).not.toBeInTheDocument();
});
it("keeps corrections after a conflict and never submits decision or declaration columns",async()=>{
 render(<ApplicationAssistance id={id} close={vi.fn()} changed={vi.fn()} />);
 fireEvent.change(await screen.findByLabelText("Nome"),{target:{value:"Mario corretto"}});
 mock.rpc.mockRejectedValue(new Error("La domanda è cambiata"));
 fireEvent.click(screen.getByRole("button",{name:"Salva correzioni"}));
 await screen.findByRole("alert");
 expect(screen.getByLabelText("Nome")).toHaveValue("Mario corretto");
 const payload=mock.rpc.mock.calls.find(c=>c[0]==="membership_assistance_save")![1];
 expect(payload._revision).toBe(2);expect(payload._data.first_name).toBe("Mario corretto");
 expect(payload._data).not.toHaveProperty("privacy_accepted_at");expect(payload._data).not.toHaveProperty("status");
});
it("classifies empty errors safely and reports invalid values omitted from draft saves",()=>{
 expect(applicationError({})).toMatch(/non confermata/);
 expect(applicationError({message:"secret request URL",code:"42501"})).not.toContain("secret");
 expect(applicationError(new TypeError("fetch failed"))).toMatch(/Connessione/);
 expect(draftOmittedFields({...emptyForm(),tax_code:"ABC",phone:"bad",postal_code:"12"})).toEqual(["tax_code","phone","postal_code"]);
 const patch=correctionPayload({...emptyForm(),tax_code:"rssmra80e01g535x",province:"pc"});
 expect(patch.tax_code).toBe("RSSMRA80E01G535X");expect(patch.province).toBe("PC");expect(patch).not.toHaveProperty("statute_accepted_at");
});
