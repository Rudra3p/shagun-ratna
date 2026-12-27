import { getHomepageShowcase } from "@/controllers/showcaseController";
import { withPublicCache, HOMEPAGE_API_CACHE } from "@/lib/cacheHeaders";

export const dynamic = "force-dynamic";

// PUBLIC GET ROUTE: Inside /api/user/products/homepage
export async function GET() {
  return withPublicCache(await getHomepageShowcase(), HOMEPAGE_API_CACHE);
}
