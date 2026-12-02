import {fireEvent,render,screen,waitFor} from "@testing-library/react";
import {MemoryRouter} from "react-router-dom";
import {expect,it,vi} from "vitest";
import Form from "@/components/EventRegistrationForm";
const api=vi.hoisted(()=>({insert:vi.fn()}));
vi.mock("@/hooks/use-auth",()=>({useAuth:()=>({user:null})}));vi.mock("@/integrations/supabase/client",()=>({supabase:{from:()=>({insert:api.insert})}}));vi.mock("@/hooks/use-toast",()=>({toast:vi.fn()}));
it("unlocks the form and keeps values after a network exception",async()=>{
 api.insert.mockRejectedValueOnce(new Error("network details")).mockResolvedValueOnce({error:null});render(<MemoryRouter><Form eventId="event" allowGuests fields={[]}/></MemoryRouter>);
 fireEvent.change(screen.getByLabelText("Nome e cognome"),{target:{value:"Mario Demo"}});fireEvent.change(screen.getByLabelText("Email"),{target:{value:"test@example.invalid"}});
 const button=screen.getByRole("button",{name:/ISCRIVITI|INVIA|CONFERMA/i});fireEvent.click(button);
 await screen.findByRole("alert");expect(screen.getByLabelText("Nome e cognome")).toHaveValue("Mario Demo");expect(button).toBeEnabled();expect(screen.queryByText("network details")).not.toBeInTheDocument();
 fireEvent.click(button);await waitFor(()=>expect(api.insert).toHaveBeenCalledTimes(2));await screen.findByText("ISCRIZIONE CONFERMATA");
});
