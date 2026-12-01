import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import type { ItineraryInput } from "@/lib/itineraries";

export default function ItineraryCover({ row, className }: { row: Pick<ItineraryInput, "image_url" | "cover_path" | "title">; className: string }) {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ["itinerary-cover", row.cover_path, user?.id ?? "public"], enabled: !!row.cover_path,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from("itinerary-community-images").createSignedUrl(row.cover_path!, 60);
      if (error) return null;
      return data.signedUrl;
    }, staleTime: 30_000, refetchInterval: 45_000, retry: false,
  });
  const url = row.cover_path ? query.data : row.image_url;
  return url ? <img src={url} alt={row.title} className={className} loading="lazy" /> : null;
}
