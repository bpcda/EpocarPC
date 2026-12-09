import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export interface MemberBenefit {
  id: string;
  business: string;
  benefit: string;
  conditions: string;
  redemption: string;
  published: boolean;
  revision: number;
  logo?: string | null;
  social_links?: string[];
}
type PublicBenefit = Omit<MemberBenefit, "redemption"> & { redemption: string | null };

const db = supabase as SupabaseClient;
export const benefitsTable = () => db.from("member_benefits");

export function useBenefits(viewer?: string) {
  return useBenefitList<PublicBenefit>(viewer, false);
}

export function useManagedBenefits(owner: string) {
  return useBenefitList<MemberBenefit>(owner, true);
}

function useBenefitList<T extends PublicBenefit>(viewer: string | undefined, manage: boolean) {
  return useQuery({
    queryKey: ["member-benefits", manage ? "manage" : "public", viewer ?? null],
    gcTime: viewer ? 0 : undefined,
    queryFn: async () => {
      const { data, error } = await db.rpc("list_member_benefits", {
        _viewer: viewer ?? null,
        _manage: manage,
      });
      if (error) throw error;
      return data as T[];
    },
  });
}
