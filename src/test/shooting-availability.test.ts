import { expect, it } from "vitest";
import { shootingAvailability } from "@/lib/shooting-availability";
import type { RequestRow } from "@/hooks/use-shooting-agenda";

it("conteggia le assegnazioni come il server, senza sottrarre richieste senza slot", () => {
  const slots = [{id:"a",day:"2026-12-03",starts:"18:30",capacity:3},{id:"b",day:"2026-12-17",starts:"18:30",capacity:1},{id:"c",day:"2026-12-03",starts:"18:45",capacity:0}];
  const requests = [{slot_id:"a",state:"confirmed",manual:true},{slot_id:"a",state:"pending"},{slot_id:"b",state:"confirmed",assigned_day:"2026-12-17"},{slot_id:null,state:"pending"},{slot_id:null,state:"cancelled"}] as RequestRow[];
  expect(shootingAvailability(slots,requests).map(({occupied,remaining})=>({occupied,remaining}))).toEqual([{occupied:2,remaining:1},{occupied:1,remaining:0},{occupied:0,remaining:0}]);
  expect(shootingAvailability([{...slots[0],capacity:1}],requests)[0].remaining).toBe(0);
});
