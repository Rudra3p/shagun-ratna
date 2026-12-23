import { getHomepageShowcase } from "@/controllers/showcaseController";

export const dynamic = "force-dynamic";

// PUBLIC GET ROUTE: Inside /api/user/products/homepage
// Resolves the admin-assigned "Card 1".."Card 6" zones from /admin/product-mapping
export async function GET() {
  return getHomepageShowcase();
}
