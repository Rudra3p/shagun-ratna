import { NextResponse } from "next/server";
import dbConnect, { withId } from "@/db/db";
import { products as productsTable } from "@/db/schema";
import { readRates } from "@/controllers/metalRateController";
import { applyPricingToList } from "@/lib/pricing";

// A visitor can only have a handful of stones; anything beyond this is noise.
const MAX_GEMSTONES = 8;

/**
 * Products whose category list names one of the stones the reading suggested.
 * It matches the categories the admin already ticks when adding a piece
 * ("Ruby", "Emerald", ...), so nothing has to be tagged a second time.
 */
const findByGemstone = async (gemstonesParam: string | null) => {
  const names = (gemstonesParam || "")
    .split(",")
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, MAX_GEMSTONES);

  if (names.length === 0) return [];

  const targetSet = new Set(names);
  const db = await dbConnect();
  const allProducts = await db.select().from(productsTable);

  // Exact case-insensitive category match: "Ruby" should not match "Ruby Red Spinel"
  return allProducts
    .filter((product) =>
      Array.isArray(product.category) &&
      product.category.some((cat) => targetSet.has(String(cat).trim().toLowerCase()))
    )
    .map(withId);
};

// Recommendations are driven by the visitor's survey answers (name/age/gender and
// their gemstone reading, all kept in their browser's localStorage) rather than an
// account — everything arrives as query params, so this endpoint is stateless and
// holds no personal data.
export const getRecommendations = async (req: Request): Promise<NextResponse> => {
  try {
    await dbConnect();

    const url = new URL(req.url);
    const gemstonesParam = url.searchParams.get("gemstones");

    if (!gemstonesParam) {
      // No astro reading yet — nothing to personalise from.
      return NextResponse.json({ success: true, recommended: false, products: [] }, { status: 200 });
    }

    // Recommendations come only from the astro reading. This keeps product
    // mapping collections out of the personalisation path.
    const gemstoneProducts = await findByGemstone(gemstonesParam);
    const products = gemstoneProducts;
    if (products.length === 0) {
      return NextResponse.json({ success: true, recommended: false, products: [] }, { status: 200 });
    }

    const rates = await readRates();

    return NextResponse.json(
      {
        success: true,
        recommended: true,
        gemstoneMatches: gemstoneProducts.length,
        products: applyPricingToList(products, rates),
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Recommendation Error:", error);
    return NextResponse.json({ success: false, recommended: false, products: [] }, { status: 500 });
  }
};
