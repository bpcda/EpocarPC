import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import ShootingAgenda from "@/components/admin/ShootingAgenda";

const api = vi.hoisted(() => ({rpc:vi.fn(), functions:{invoke:vi.fn()}}));
vi.mock("@/integrations/supabase/client", () => ({supabase:api}));
const day = "2026-12-03";
const evening = {day,meeting_place:"Piacenza",cancelled:false,accepting:true};
const slot = {id:"s1",day,starts:"18:30:00",capacity:1};
const request = {id:"r1",day,first_name:"Mario",last_name:"Rossi",brand:"Fiat",model:"500",kind:"auto",state:"pending",revision:0,slot_id:null,delivery_state:"pending"};
function mount() {
  return render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><ShootingAgenda owner="admin" /></QueryClientProvider>);
}
function expandSlot(time = "18:30–18:45") {
  const card = screen.getByRole("article", {name:`Slot ${time}`});
  fireEvent.click(within(card).getByRole("button", {name:"Prenotazioni e azioni"}));
  return within(card);
}
beforeEach(() => {vi.clearAllMocks();api.functions.invoke.mockResolvedValue({data:{state:"synced"}});});

it("assegna lo slot preselezionato e conserva la conferma se la mail fallisce",async()=>{
  let confirmed=false;
  api.rpc.mockImplementation(async(name,args)=>{
    if(name==="shooting_calendar_status") return {data: confirmed ? 1 : 0};
    if(name==="shooting_schedule") {
      expect(args).toEqual({p_id:"r1",p_revision:0,p_slot:slot.id}); confirmed=true; return {error:null};
    }
    return {data:{evenings:[evening],slots:[slot],requests:[{...request,state:confirmed?"confirmed":"pending",revision:confirmed?1:0,slot_id:confirmed?slot.id:null,appointment:confirmed?"Piacenza · 18:30":null}]}};
  });
  api.functions.invoke.mockResolvedValue({error:{message:"indisponibile"}});
  mount();
  await screen.findByText("Slot e disponibilità");
  expect(screen.getByRole("button",{name:"Shooting · Agenda"})).toHaveAttribute("aria-pressed","true");
  fireEvent.click(expandSlot().getByRole("button",{name:"Assegna richiesta in attesa"}));
  fireEvent.click(await screen.findByRole("button",{name:"Mario Rossi · Fiat 500"}));
  expect(screen.getByLabelText("Assegna appuntamento")).toHaveValue(slot.id);
  expect(api.rpc).not.toHaveBeenCalledWith("shooting_schedule",expect.anything());
  fireEvent.click(screen.getByRole("button",{name:"Conferma appuntamento"}));
  await waitFor(()=>expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(screen.getByText(/Controlla le email rimaste in coda/)).toBeInTheDocument();
  expect(api.functions.invoke).toHaveBeenCalledWith("shooting-calendar", {body:{}});
  expect(screen.getByText("0 posti liberi")).toBeInTheDocument();
  fireEvent.click(screen.getByText("Calendario e sincronizzazione"));
  expect(await screen.findByText("Modifiche da sincronizzare: 1.")).toBeVisible();
  api.functions.invoke.mockResolvedValueOnce({data:{state:"more"}}).mockResolvedValueOnce({data:{state:"synced"}});
  fireEvent.click(screen.getByRole("button",{name:"Sincronizza con Google"}));
  await screen.findByText("Google Calendar aggiornato.");
});

it("genera gli intervalli solo se rientrano nella fascia",async()=>{
  api.rpc.mockImplementation(async name => name === "shooting_agenda" ? {data:{evenings:[evening],slots:[],requests:[]}} : {data:0});
  mount(); await screen.findByText("Slot e disponibilità");
  fireEvent.click(screen.getByText("Configura slot e capienza"));
  const save = screen.getByRole("button",{name:"Genera e salva slot"});
  fireEvent.change(screen.getByLabelText("Minuti per slot"),{target:{value:"20"}});expect(save).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Numero di slot"),{target:{value:"3"}});
  expect(screen.getByText(/18:30–18:50 · 18:50–19:10 · 19:10–19:30/)).toBeInTheDocument();
  fireEvent.click(save);
  await waitFor(()=>expect(api.rpc).toHaveBeenCalledWith("shooting_generate_slots",{p_day:day,p_start:"18:30",p_end:"19:45",p_count:3,p_minutes:20}));
});

it("conserva dati e chiave manuale dopo un errore, senza email automatiche",async()=>{
  let created=false,firstAttempt=true;
  api.rpc.mockImplementation(async name=>{
    if(name==="shooting_calendar_status")return {data:0};
    if(name==="shooting_create_manual"){
      if(firstAttempt){firstAttempt=false;return {error:{message:"slot_full"}};}
      created=true;return {data:"manual-request"};
    }
    return {data:{evenings:[evening],slots:[slot],requests:created?[{...request,id:"manual-request",phone:"3331234567",manual:true,state:"confirmed",revision:1,slot_id:slot.id,delivery_state:"not_required"}]:[]}};
  });
  mount();
  fireEvent.click(await screen.findByRole("button",{name:"Aggiungi prenotazione manuale"}));
  for(const [label,value] of [["Nome","Mario"],["Cognome","Rossi"],["Telefono","3331234567"],["Marca","Fiat"],["Modello","500"],["Slot da riservare",slot.id]])fireEvent.change(screen.getByLabelText(label),{target:{value}});
  fireEvent.click(screen.getByRole("button",{name:"Riserva posto"}));
  await screen.findByText(/Lo slot è al completo/);expect(screen.getByLabelText("Nome")).toHaveValue("Mario");
  const first=api.rpc.mock.calls.find(([name])=>name==="shooting_create_manual")![1];
  expect(first).toEqual({p_key:expect.any(String),p_slot:slot.id,p_first_name:"Mario",p_last_name:"Rossi",p_phone:"3331234567",p_kind:"auto",p_brand:"Fiat",p_model:"500",p_plate:"",p_notes:""});
  fireEvent.click(screen.getByRole("button",{name:"Riserva posto"}));
  await waitFor(()=>expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(api.rpc.mock.calls.filter(([name])=>name==="shooting_create_manual")[1][1]).toEqual(first);
  expect(api.functions.invoke).not.toHaveBeenCalledWith("shooting-receipt",expect.anything());
  fireEvent.click(expandSlot().getByRole("button",{name:"Dettagli Mario Rossi Fiat 500"}));
  expect(screen.getByText("Email automatica non prevista.")).toBeInTheDocument();
  expect(screen.getByLabelText("Assegna appuntamento")).toHaveValue(slot.id);
  expect(screen.getByRole("button",{name:"Modifica appuntamento"})).toBeEnabled();
  fireEvent.click(screen.getByRole("button",{name:"Modifica appuntamento"}));
  await waitFor(()=>expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(api.functions.invoke).not.toHaveBeenCalledWith("shooting-receipt",expect.anything());
});

it("mostra tutti gli slot e mantiene i conteggi indipendenti dai filtri",async()=>{
  api.rpc.mockImplementation(async name=>name === "shooting_calendar_status" ? {data:0} : {data:{evenings:[evening],slots:[{...slot,capacity:3},{...slot,id:"s2",starts:"18:45:00",capacity:0},{...slot,id:"s3",starts:"19:00:00",capacity:1}],requests:[request,{...request,id:"r2",state:"confirmed",slot_id:"s1",manual:true},{...request,id:"r3",state:"cancelled",slot_id:null}]}});
  mount();await screen.findByText("Slot e disponibilità");
  expect(screen.getAllByRole("article")).toHaveLength(3);
  expect(screen.getByText("2 posti liberi")).toBeInTheDocument();expect(screen.getByText("Non disponibile")).toBeInTheDocument();
  const summary=within(screen.getByLabelText("Riepilogo serata"));
  expect(summary.getByText("3")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Shooting · Richieste"}));
  expect(screen.getByLabelText("Stato")).toHaveValue("pending");
  fireEvent.change(screen.getByLabelText("Tipo, marca o modello"),{target:{value:"inesistente"}});
  expect(screen.getByText("Nessuna richiesta con questi filtri.")).toBeInTheDocument();
  expect(summary.getByText("3")).toBeInTheDocument();
});

it("rifiuta uno slot appena occupato senza perdere il modulo",async()=>{
  let full=false;
  api.rpc.mockImplementation(async name=>{
    if(name==="shooting_calendar_status")return {data:0};
    if(name==="shooting_schedule"){full=true;return {error:{message:"slot_full"}};}
    return {data:{evenings:[evening],slots:[slot],requests:[request,...(full?[{...request,id:"other",state:"confirmed",slot_id:slot.id}]:[])]}};
  });
  mount();await screen.findByText("Slot e disponibilità");
  fireEvent.click(expandSlot().getByRole("button",{name:"Assegna richiesta in attesa"}));
  fireEvent.click(await screen.findByRole("button",{name:"Mario Rossi · Fiat 500"}));
  fireEvent.click(screen.getByRole("button",{name:"Conferma appuntamento"}));
  await screen.findByText(/Lo slot è al completo/);
  expect(screen.getByLabelText("Assegna appuntamento")).toHaveValue(slot.id);
  expect(screen.getByRole("button",{name:"Conferma appuntamento"})).toBeDisabled();
  expect(api.functions.invoke).not.toHaveBeenCalled();
});

it("segnala dati non aggiornati senza azzerare la capienza",async()=>{
  let fail=false;
  api.rpc.mockImplementation(async name=>name==="shooting_calendar_status"?{data:0}:fail?{error:{message:"offline"}}:{data:{evenings:[evening],slots:[{...slot,capacity:3}],requests:[]}});
  mount();await screen.findByText("3 posti liberi");
  fail=true;fireEvent.click(screen.getByRole("button",{name:"Aggiorna"}));
  await screen.findByRole("alert");expect(screen.getByText("3 posti liberi")).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent("ultimi dati disponibili");
});

it("annulla dopo conferma e libera il posto, mantenendo l’invio email",async()=>{
 let cancelled=false;
 const confirm=vi.spyOn(window,"confirm").mockReturnValue(true);
 api.rpc.mockImplementation(async(name,args)=>{
  if(name==="shooting_calendar_status")return {data:0};
  if(name==="shooting_schedule"){expect(args).toEqual({p_id:"r1",p_revision:1,p_slot:null});cancelled=true;return {error:null};}
  return {data:{evenings:[evening],slots:[slot],requests:[{...request,state:cancelled?"cancelled":"confirmed",revision:cancelled?2:1,slot_id:cancelled?null:slot.id}]}};
 });
 try {
  mount();await screen.findByText("Slot e disponibilità");
  fireEvent.click(expandSlot().getByRole("button",{name:"Dettagli Mario Rossi Fiat 500"}));
  fireEvent.click(screen.getByRole("button",{name:"Annulla richiesta"}));
  await waitFor(()=>expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(confirm).toHaveBeenCalled();expect(screen.getByText("1 posto libero")).toBeInTheDocument();
  expect(api.functions.invoke).toHaveBeenCalledWith("shooting-receipt",{body:{id:"r1"}});
 } finally {confirm.mockRestore();}
});
