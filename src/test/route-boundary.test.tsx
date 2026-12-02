import {render,screen} from "@testing-library/react";
import {MemoryRouter,Routes,Route} from "react-router-dom";
import {expect,it,vi} from "vitest";
import ProtectedRoute from "@/components/ProtectedRoute";
import Boundary from "@/components/RouteBoundary";
vi.mock("@/hooks/use-auth",()=>({useAuth:()=>({user:{id:"ordinary"},isAdmin:false,canAccessDashboard:false,loading:false})}));
it("returns authenticated visitors without dashboard access to their own account",()=>{
 render(<MemoryRouter initialEntries={["/admin"]}><Routes><Route path="/admin" element={<ProtectedRoute>Secret</ProtectedRoute>}/><Route path="/account" element={<p>Area personale</p>}/></Routes></MemoryRouter>);
 expect(screen.getByText("Area personale")).toBeInTheDocument();expect(screen.queryByText("Secret")).not.toBeInTheDocument();
});
it("provides a recovery action when loading a route fails, without revealing the exception",()=>{
 const log=vi.spyOn(console,"error").mockImplementation(()=>{});function Broken(){throw new Error("private module details");return null;}
 try{render(<Boundary><Broken/></Boundary>);expect(screen.getByRole("alert")).toHaveTextContent("Pagina non disponibile");expect(screen.queryByText("private module details")).not.toBeInTheDocument();expect(screen.getByRole("button",{name:"Ricarica la pagina"})).toBeInTheDocument();}finally{log.mockRestore();}
});
