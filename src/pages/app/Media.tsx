import { useAuth } from "@/hooks/useAuth";
import { useBrand } from "@/hooks/useBrand";
import MediaLibrary from "@/components/media/MediaLibrary";

export default function Media() {
  const { user } = useAuth();
  const { brandId } = useBrand();
  return <MediaLibrary userId={user?.id ?? null} brandId={brandId} mode="page" />;
}