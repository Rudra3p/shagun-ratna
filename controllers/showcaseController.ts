import { NextResponse } from "next/server";
import { desc, eq, inArray, notInArray } from "drizzle-orm";
import dbConnect, { newId, withId } from "@/db/db";
import { products as productsTable, showcases } from "@/db/schema";
import { readRates } from "@/controllers/metalRateController";
import { applyPricingToList } from "@/lib/pricing";

const HOMEPAGE_GRID_SLOTS = 6;
const FEATURED_ZONES = ["Featured 1", "Featured 2", "Featured 3"];

// 1. GET: Fetch folders
export const getSmartCollection = async (req: Request): Promise<NextResponse> => {
  try {
    const db = await dbConnect();
    const url = new URL(req.url);
    const id = url.searchParams.get("id");

    if (id) {
      const [collection] = await db.select().from(showcases).where(eq(showcases.id, id)).limit(1);
      if (!collection) return NextResponse.json({ error: "Folder repository not found" }, { status: 404 });
      return NextResponse.json({ collection: withId(collection) }, { status: 200 });
    }

    const collections = await db.select().from(showcases).orderBy(desc(showcases.createdAt));

    // Attach a lightweight thumbnail (first product's image) per collection without
    // touching productIds itself, so the "N Products" count on the card stays accurate
    const firstProductIds = collections
      .map((c) => c.productIds?.[0])
      .filter((pid): pid is string => Boolean(pid));

    const thumbnailDocs = firstProductIds.length
      ? await db
          .select({ id: productsTable.id, imageUrl: productsTable.imageUrl })
          .from(productsTable)
          .where(inArray(productsTable.id, firstProductIds))
      : [];
    const thumbnailById = new Map(thumbnailDocs.map((p) => [p.id, p.imageUrl]));

    const collectionsWithThumbnails = collections.map((c) => ({
      ...withId(c),
      thumbnailImage: c.productIds?.[0] ? thumbnailById.get(c.productIds[0]) || null : null,
    }));

    return NextResponse.json({ collections: collectionsWithThumbnails }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ error: "Server read failure" }, { status: 500 });
  }
};

// 2. POST: Create a folder
export const configureShowcase = async (req: Request): Promise<NextResponse> => {
  try {
    const db = await dbConnect();
    const body = await req.json();
    const now = new Date();

    await db.insert(showcases).values({
      id: newId(),
      title: String(body.title || "").trim(),
      gender: body.gender || "All",
      minAge: parseInt(body.minAge) || 0,
      maxAge: parseInt(body.maxAge) || 120,
      homepageZone: body.homepageZone || "None",
      description: body.description ? String(body.description).trim() : null,
      productIds: [],
      createdAt: now,
      updatedAt: now,
    });

    return NextResponse.json({ success: true, message: "Folder repository created" }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: "Server write failure" }, { status: 400 });
  }
};

// 4. GET: Public homepage feed — shows the admin's directly-picked products,
// backfilling any remaining slots with the latest products so the grid never
// looks empty even if fewer than 6 have been picked.
export const getHomepageShowcase = async (): Promise<NextResponse> => {
  try {
    const db = await dbConnect();

    const featuredProducts = await db
      .select()
      .from(productsTable)
      .where(eq(productsTable.featured, true))
      .orderBy(desc(productsTable.updatedAt))
      .limit(HOMEPAGE_GRID_SLOTS);

    const usedIds = featuredProducts.map((p) => p.id);
    const emptySlots = HOMEPAGE_GRID_SLOTS - featuredProducts.length;

    const fillerProducts = emptySlots > 0
      ? usedIds.length > 0
        ? await db
            .select()
            .from(productsTable)
            .where(notInArray(productsTable.id, usedIds))
            .orderBy(desc(productsTable.createdAt))
            .limit(emptySlots)
        : await db
            .select()
            .from(productsTable)
            .orderBy(desc(productsTable.createdAt))
            .limit(emptySlots)
      : [];

    const combined = [...featuredProducts, ...fillerProducts].map(withId);

    // Formula-priced pieces reflect the current metal rates here too
    const rates = await readRates();
    return NextResponse.json({ products: applyPricingToList(combined, rates) }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ error: "Failed to load homepage showcase" }, { status: 500 });
  }
};

// 5. GET: Public feed for the 3 "Featured Collections" cards.
// Each zone resolves to the collection's title/description plus its first assigned product;
// a zone with no collection assigned (or no product in it) resolves to null so the section
// falls back to its own default copy/image.
export const getHomepageContent = async (): Promise<NextResponse> => {
  try {
    const db = await dbConnect();

    const mapped = await db
      .select()
      .from(showcases)
      .where(inArray(showcases.homepageZone, FEATURED_ZONES));

    const allProductIds = Array.from(
      new Set(mapped.flatMap((c) => (Array.isArray(c.productIds) ? c.productIds : [])).filter(Boolean))
    );

    const productRows = allProductIds.length
      ? await db.select().from(productsTable).where(inArray(productsTable.id, allProductIds))
      : [];
    const productById = new Map(productRows.map((p) => [p.id, withId(p)]));

    const byZone = new Map<string, (typeof mapped)[number]>();
    for (const collection of mapped) {
      if (!byZone.has(collection.homepageZone)) byZone.set(collection.homepageZone, collection);
    }

    const buildEntry = (zone: string) => {
      const collection = byZone.get(zone);
      if (!collection) return null;

      // productIds may reference products that were deleted after being assigned
      const product = (collection.productIds || [])
        .map((pid) => productById.get(pid))
        .find((p) => Boolean(p));
      if (!product) return null;

      return { title: collection.title, description: collection.description || "", product };
    };

    const featured = FEATURED_ZONES.map(buildEntry);

    return NextResponse.json({ featured }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ featured: [null, null, null] }, { status: 200 });
  }
};

// 3. PUT: Update checklist array values
export const updateSmartCollection = async (req: Request): Promise<NextResponse> => {
  try {
    const db = await dbConnect();
    const url = new URL(req.url);
    const id = url.searchParams.get("id");
    if (!id) return NextResponse.json({ error: "Missing ID" }, { status: 400 });

    const body = await req.json();
    const patch: Partial<typeof showcases.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (body.title !== undefined) patch.title = String(body.title).trim();
    if (body.gender !== undefined) patch.gender = String(body.gender);
    if (body.minAge !== undefined) patch.minAge = Number(body.minAge) || 0;
    if (body.maxAge !== undefined) patch.maxAge = Number(body.maxAge) || 120;
    if (body.homepageZone !== undefined) patch.homepageZone = String(body.homepageZone);
    if (body.description !== undefined) patch.description = body.description ? String(body.description).trim() : null;
    if (body.productIds !== undefined) patch.productIds = Array.isArray(body.productIds) ? body.productIds : [];

    const [updatedCollection] = await db
      .update(showcases)
      .set(patch)
      .where(eq(showcases.id, id))
      .returning();

    if (!updatedCollection) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ success: true, collection: withId(updatedCollection) }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ error: "Server update failure" }, { status: 500 });
  }
};

// 6. DELETE: Remove a folder
export const deleteSmartCollection = async (req: Request): Promise<NextResponse> => {
  try {
    const db = await dbConnect();
    const url = new URL(req.url);
    const id = url.searchParams.get("id");
    if (!id) return NextResponse.json({ error: "Missing ID" }, { status: 400 });

    const [deletedCollection] = await db.delete(showcases).where(eq(showcases.id, id)).returning();
    if (!deletedCollection) return NextResponse.json({ error: "Not found" }, { status: 404 });

    return NextResponse.json({ success: true, message: "Folder repository deleted" }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ error: "Server delete failure" }, { status: 500 });
  }
};
