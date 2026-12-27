import { getRecommendations } from "@/controllers/recommendationController";
import { withPublicCache } from "@/lib/cacheHeaders";

export async function GET(req: Request) {
  return withPublicCache(await getRecommendations(req));
}
