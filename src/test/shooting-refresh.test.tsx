import { act, renderHook } from "@testing-library/react";
import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PropsWithChildren } from "react";
import { expect, it, vi } from "vitest";
import { useShootingAgenda } from "@/hooks/use-shooting-agenda";
const api = vi.hoisted(() => ({rpc:vi.fn()}));
vi.mock("@/integrations/supabase/client", () => ({supabase:api}));

it("aggiorna ogni 30 secondi e al ritorno, sospendendo il polling fuori vista", async () => {
  vi.useFakeTimers(); focusManager.setFocused(true);
  api.rpc.mockResolvedValue({data:{evenings:[],slots:[],requests:[]}});
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  const wrapper = ({children}:PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const view = renderHook(() => useShootingAgenda("admin", true), {wrapper});
  try {
    await act(async()=>{await vi.advanceTimersByTimeAsync(1);});
    expect(api.rpc).toHaveBeenCalledTimes(1);
    await act(async()=>{await vi.advanceTimersByTimeAsync(30_000);});
    expect(api.rpc).toHaveBeenCalledTimes(2);
    focusManager.setFocused(false);
    await act(async()=>{await vi.advanceTimersByTimeAsync(30_000);});
    expect(api.rpc).toHaveBeenCalledTimes(2);
    await act(async()=>{focusManager.setFocused(true);await vi.advanceTimersByTimeAsync(1);});
    expect(api.rpc).toHaveBeenCalledTimes(3);
  } finally {view.unmount();client.clear();focusManager.setFocused(undefined);vi.useRealTimers();}
});
