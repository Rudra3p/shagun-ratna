import { NextResponse } from "next/server";
import { and, count, eq } from "drizzle-orm";
import dbConnect, { newId } from "@/db/db";
import { metalRates, products } from "@/db/schema";
import { scrapeDailyMetalRates } from "@/lib/metalRateScraper";

const DEFAULT_RATES = {
  goldRatePerGram: 14260,
  silverRatePerGram: 220,
  platinumRatePerGram: 4624,
} as const;

type RateDocument = {
  id?: string;
  _id?: string;
  singleton: string;
  goldRatePerGram: number;
  silverRatePerGram: number;
  platinumRatePerGram: number;
  source?: string | null;
  updatedBy?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
};

// Reads cached metal rates directly from Cloudflare D1.
// External scraping is handled exclusively by the hourly Cloudflare Cron Trigger
// (`scheduled()` in custom-worker.ts) and the manual admin sync endpoint so
// storefront visitor requests never pay scraping CPU/latency overhead.
export const readRates = async (): Promise<RateDocument> => {
  const db = await dbConnect();
  const [existing] = await db
    .select()
    .from(metalRates)
    .where(eq(metalRates.singleton, "current"))
    .limit(1);

  if (existing) {
    const repairs: Partial<typeof metalRates.$inferInsert> = {
      ...(existing.goldRatePerGram > 0 ? {} : { goldRatePerGram: DEFAULT_RATES.goldRatePerGram }),
      ...(existing.silverRatePerGram > 0 ? {} : { silverRatePerGram: DEFAULT_RATES.silverRatePerGram }),
      ...(existing.platinumRatePerGram > 0 ? {} : { platinumRatePerGram: DEFAULT_RATES.platinumRatePerGram }),
    };

    if (Object.keys(repairs).length === 0) return { ...existing, _id: existing.id };

    const [repaired] = await db
      .update(metalRates)
      .set({ ...repairs, updatedAt: new Date() })
      .where(eq(metalRates.singleton, "current"))
      .returning();

    return repaired ? { ...repaired, _id: repaired.id } : { ...existing, ...repairs, _id: existing.id };
  }

  // Safety fallback if the database has not been seeded by the cron trigger yet
  const timestamp = new Date();
  const [created] = await db
    .insert(metalRates)
    .values({
      id: newId(),
      singleton: "current",
      ...DEFAULT_RATES,
      source: "Safe Fallback (Ahmedabad Rates)",
      updatedBy: "System",
      createdAt: timestamp,
      updatedAt: timestamp,
    })
    .onConflictDoUpdate({
      target: metalRates.singleton,
      set: {
        updatedAt: timestamp,
      },
    })
    .returning();

  return { ...created, _id: created.id };
};

export const getMetalRates = async (): Promise<NextResponse> => {
  try {
    const db = await dbConnect();
    const rates = await readRates();
    // How many pieces this rate change would actually reprice — shown in admin so
    // the impact of an edit is visible before saving.
    const [goldRows, silverRows, platinumRows] = await Promise.all([
      db.select({ total: count() }).from(products).where(and(eq(products.pricingMode, "formula"), eq(products.metal, "Gold"))),
      db.select({ total: count() }).from(products).where(and(eq(products.pricingMode, "formula"), eq(products.metal, "Silver"))),
      db.select({ total: count() }).from(products).where(and(eq(products.pricingMode, "formula"), eq(products.metal, "Platinum"))),
    ]);

    return NextResponse.json(
      {
        success: true,
        rates,
        affected: {
          gold: Number(goldRows[0]?.total || 0),
          silver: Number(silverRows[0]?.total || 0),
          platinum: Number(platinumRows[0]?.total || 0),
        },
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Metal rate read error:", error);
    return NextResponse.json({ success: false, error: "Failed to load metal rates" }, { status: 500 });
  }
};

export const updateMetalRates = async (req: Request): Promise<NextResponse> => {
  try {
    const db = await dbConnect();
    const body = await req.json();

    const gold = Number(body.goldRatePerGram);
    const silver = Number(body.silverRatePerGram);
    const platinum = Number(body.platinumRatePerGram);

    if ([gold, silver, platinum].some((r) => Number.isNaN(r) || r < 0)) {
      return NextResponse.json(
        { success: false, error: "Rates must be zero or a positive number." },
        { status: 400 }
      );
    }

    const now = new Date();
    const [rates] = await db
      .insert(metalRates)
      .values({
        id: newId(),
        singleton: "current",
        goldRatePerGram: gold,
        silverRatePerGram: silver,
        platinumRatePerGram: platinum,
        source: "Admin Manual Update",
        updatedBy: "Admin Dashboard",
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: metalRates.singleton,
        set: {
          goldRatePerGram: gold,
          silverRatePerGram: silver,
          platinumRatePerGram: platinum,
          source: "Admin Manual Update",
          updatedBy: "Admin Dashboard",
          updatedAt: now,
        },
      })
      .returning();

    // Nothing else to write — formula-priced products derive their price from
    // these rates at read time, so this single update reprices the whole catalog.
    return NextResponse.json({ success: true, rates: { ...rates, _id: rates.id } }, { status: 200 });
  } catch (error) {
    console.error("Metal rate update error:", error);
    return NextResponse.json({ success: false, error: "Failed to update metal rates" }, { status: 500 });
  }
};

// Live Hourly & Scheduled Scraper: fetches Ahmedabad, Gujarat daily rates with IBJA official fallback
export async function updateMetalRatesFromApi(): Promise<RateDocument> {
  const scraped = await scrapeDailyMetalRates();

  const db = await dbConnect();
  const now = new Date();
  const [updated] = await db
    .insert(metalRates)
    .values({
      id: newId(),
      singleton: "current",
      goldRatePerGram: scraped.goldRatePerGram,
      silverRatePerGram: scraped.silverRatePerGram,
      platinumRatePerGram: scraped.platinumRatePerGram,
      source: scraped.source,
      updatedBy: "Live Hourly Scraper",
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: metalRates.singleton,
      set: {
        goldRatePerGram: scraped.goldRatePerGram,
        silverRatePerGram: scraped.silverRatePerGram,
        platinumRatePerGram: scraped.platinumRatePerGram,
        source: scraped.source,
        updatedBy: "Live Hourly Scraper",
        updatedAt: now,
      },
    })
    .returning();

  if (!updated) throw new Error("Scraped metal rates could not be saved to database");
  return { ...updated, _id: updated.id };
}

// Admin manual trigger for instant market scrape & sync
export const syncMetalRates = async (): Promise<NextResponse> => {
  try {
    const rates = await updateMetalRatesFromApi();
    return NextResponse.json({ success: true, rates }, { status: 200 });
  } catch (error: any) {
    console.error("Metal rate scraper sync error:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to scrape daily metal rates" },
      { status: 500 }
    );
  }
};
