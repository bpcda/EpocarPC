import type { RequestRow } from "@/hooks/use-shooting-agenda";
import type { ShootingSlot } from "@/components/admin/ShootingSlotGenerator";

export function shootingAvailability(slots: ShootingSlot[], requests: RequestRow[]) {
  // Match shooting_schedule/shooting_capacity: every assigned slot occupies a place.
  const counts = new Map<string, number>();
  for (const request of requests) {
    if (request.slot_id) counts.set(request.slot_id, (counts.get(request.slot_id) ?? 0) + 1);
  }
  return slots.map(slot => ({
    ...slot, occupied: counts.get(slot.id) ?? 0,
    remaining: Math.max(0, slot.capacity - (counts.get(slot.id) ?? 0)),
  }));
}
export type SlotAvailability = ReturnType<typeof shootingAvailability>[number];
