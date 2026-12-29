import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import dbConnect, { withId } from "@/db/db";
import { products as productsTable } from "@/db/schema";
import { readRates } from "@/controllers/metalRateController";
import { applyPricing } from "@/lib/pricing";
import { withPublicCache } from "@/lib/cacheHeaders";

// PUBLIC GET ROUTE: Inside /api/user/products/[id]
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const db = await dbConnect();
    const { id } = await params;

    const [product] = await db
      .select()
      .from(productsTable)
      .where(eq(productsTable.id, id))
      .limit(1);

    if (!product) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    // Reprice from the live metal rates if this piece is formula-priced
    const rates = await readRates();
    return withPublicCache(
      NextResponse.json({ product: applyPricing(withId(product), rates) }, { status: 200 })
    );
  } catch (error) {
    console.error("Single product fetch failed:", error);
    return NextResponse.json({ error: "Unable to load this piece." }, { status: 500 });
  }
}
