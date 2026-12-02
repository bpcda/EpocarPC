import { act,renderHook } from "@testing-library/react";
import { QueryClient,QueryClientProvider } from "@tanstack/react-query";
import type { PropsWithChildren } from "react";
import { expect,it,vi } from "vitest";
import { collectPages } from "@/lib/pagination";
import { galleryPreview } from "@/lib/gallery-media";
import { useShootingAgenda } from "@/hooks/use-shooting-agenda";
const api=vi.hoisted(()=>({rpc:vi.fn()}));vi.mock("@/integrations/supabase/client",()=>({supabase:api}));
it("collects every page and fails instead of returning partial data",async()=>{
 const read=vi.fn().mockResolvedValueOnce({data:[1,2],error:null}).mockResolvedValueOnce({data:[3],error:null});expect(await collectPages(read,2)).toEqual([1,2,3]);expect(read).toHaveBeenLastCalledWith(2,3);
 await expect(collectPages(vi.fn().mockResolvedValue({data:null,error:new Error("offline")}))).rejects.toThrow();
});
it("uses pregenerated public thumbnails without paid transformations",()=>{
 const original="https://test.invalid/storage/v1/object/public/gallery/original.jpg",thumb="https://test.invalid/storage/v1/object/public/gallery/thumb.webp";
 expect(galleryPreview({image_url:original,thumbnail_url:thumb})).toBe(thumb);expect(galleryPreview({image_url:original})).toBe(original);expect(galleryPreview({image_url:original,thumbnail_url:"https://test.invalid/storage/v1/object/sign/private/x"})).toBe(original);
});
it("stops agenda polling when live mode is disabled",async()=>{
 vi.useFakeTimers();api.rpc.mockResolvedValue({data:{evenings:[],slots:[],requests:[]}});const client=new QueryClient();const wrapper=({children}:PropsWithChildren)=><QueryClientProvider client={client}>{children}</QueryClientProvider>;
 const view=renderHook(({live})=>useShootingAgenda("admin",live),{initialProps:{live:true},wrapper});
 try{await act(async()=>{await vi.advanceTimersByTimeAsync(1);});view.rerender({live:false});await act(async()=>{await vi.advanceTimersByTimeAsync(60_000);});expect(api.rpc).toHaveBeenCalledTimes(1);}finally{view.unmount();client.clear();vi.useRealTimers();}
});
