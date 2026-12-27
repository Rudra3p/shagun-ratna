import { getHomepageContent } from "@/controllers/showcaseController";
import { withPublicCache } from "@/lib/cacheHeaders";

// PUBLIC GET ROUTE: Inside /api/user/site-content
export async function GET() {
  return withPublicCache(await getHomepageContent());
}
