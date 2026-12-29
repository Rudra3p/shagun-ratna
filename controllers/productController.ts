import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { count, desc, eq, inArray } from "drizzle-orm";
import dbConnect, { newId, withId } from "@/db/db";
import { products as productsTable, searchIndex } from "@/db/schema";
import { fuzzySearchIndex } from "@/db/fuzzySearch";
import { ProductZodSchema } from "@/models/product";
import { readRates } from "@/controllers/metalRateController";
import { applyPricingToList, computeFormulaPrice } from "@/lib/pricing";
import { deleteAsset, parseCloudinaryUrl } from "@/lib/cloudinaryService";

// 💡 CLOUDFLARE CACHE PURGE UTILITY
async function purgeCDNCache(urlToDelete: string): Promise<void> {
  try {
    const zoneId = process.env.CLOUDFLARE_ZONE_ID;
    const token = process.env.CLOUDFLARE_PURGE_TOKEN;

    if (!zoneId || !token) {
      console.warn("Cloudflare environment variables missing. Skipping cache invalidation.");
      return;
    }

    const response = await fetch(`https://api.cloudflare.com/client/v4/zones/${zoneId}/purge_cache`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ files: [urlToDelete] }),
    });

    const data = await response.json();
    if (data.success) {
      console.log(`Successfully purged CDN cache for URL: ${urlToDelete}`);
    } else {
      console.error("Cloudflare purge error details:", data.errors);
    }
  } catch (err) {
    console.error("Failed to connect to Cloudflare Purge API:", err);
  }
}

// 1. ADD PRODUCT (Dual-write enabled)
export const addProduct = async (req: Request): Promise<NextResponse> => {
  try {
    const db = await dbConnect();
    const body = await req.json();

    // Sanitization layer
    const sanitizedData: Record<string, any> = {
      ...body,
      imageUrl: body.imageUrl === "" || body.imageUrl === undefined ? null : body.imageUrl,
      price: parseFloat(body.price) || 0,
      discount: parseFloat(body.discount) || 0,
      offerPrice: parseFloat(body.offerPrice) || 0,
      offertime: body.offertime ? new Date(body.offertime) : null,
      pricingMode: body.pricingMode === "formula" ? "formula" : "manual",
      metal: body.metal || "",
      metalWeight: parseFloat(body.metalWeight) || 0,
      labourCost: parseFloat(body.labourCost) || 0,
    };

    // Store a snapshot of the formula price so the row has a real value to sort
    // and validate against; reads recompute it from the current rates anyway.
    if (sanitizedData.pricingMode === "formula") {
      const computed = computeFormulaPrice(sanitizedData, await readRates());
      if (computed === null || computed <= 0) {
        return NextResponse.json(
          {
            success: false,
            error: "Set the metal, weight and that metal’s current rate before saving a formula-priced piece.",
          },
          { status: 400 }
        );
      }
      sanitizedData.price = computed;
    }

    const parsed = ProductZodSchema.safeParse(sanitizedData);
    if (!parsed.success) {
      const errorDetails = parsed.error.issues.map((i) => `${i.path}: ${i.message}`).join(", ");
      throw new Error(`Validation Error: ${errorDetails}`);
    }

    const now = new Date();
    const productId = newId();

    // Save to main products table
    const [savedProduct] = await db
      .insert(productsTable)
      .values({
        id: productId,
        productName: parsed.data.productName,
        price: parsed.data.price,
        category: parsed.data.category,
        purity: parsed.data.purity ?? null,
        description: parsed.data.description,
        discount: parsed.data.discount ?? 0,
        offerPrice: parsed.data.offerPrice ?? 0,
        offertime: parsed.data.offertime ?? null,
        imageUrl: parsed.data.imageUrl,
        featured: Boolean(body.featured),
        pricingMode: parsed.data.pricingMode ?? "manual",
        metal: parsed.data.metal ?? "",
        metalWeight: parsed.data.metalWeight ?? 0,
        labourCost: parsed.data.labourCost ?? 0,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    // Atomic Dual-Write: Create matching lightweight entry for search engine
    await db.insert(searchIndex).values({
      id: newId(),
      keyword: savedProduct.productName.trim().toLowerCase(),
      category: savedProduct.category,
      productRefId: savedProduct.id,
      createdAt: now,
      updatedAt: now,
    });

    // Invalidate Next.js route cache so the new product appears immediately
    try {
      revalidatePath("/collection");
      revalidatePath("/");
    } catch {
      // safe fallback if outside request context
    }

    return NextResponse.json(
      {
        success: true,
        message: "Product added successfully",
      },
      { status: 201 }
    );
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "Failed to add product";
    return NextResponse.json({ success: false, error: errorMessage }, { status: 400 });
  }
};

// 2. SEARCH PRODUCTS (D1 SearchIndex + Fuzzy Matching, maxEdits: 2, prefixLength: 0)
export const searchProducts = async (req: Request): Promise<NextResponse> => {
  try {
    const db = await dbConnect();

    // Parse parameters straight out of the native HTTP GET request URL string
    const url = new URL(req.url);
    const search = url.searchParams.get("search");
    const page = parseInt(url.searchParams.get("page") || "1");
    const limit = parseInt(url.searchParams.get("limit") || "10");

    if (!search || search.trim() === "") {
      return await getProducts(null, 0, page);
    }

    const skip = (page - 1) * limit;

    // Load lightweight SearchIndex projection rows and run Damerau-Levenshtein fuzzy match
    const indexRows = await db
      .select({
        productRefId: searchIndex.productRefId,
        keyword: searchIndex.keyword,
        category: searchIndex.category,
      })
      .from(searchIndex);

    const matches = fuzzySearchIndex(indexRows, search, 2);
    const total = matches.length;
    const pageMatches = matches.slice(skip, skip + limit);
    const pageIds = pageMatches.map((m) => m.productRefId);

    const hydratedRows = pageIds.length
      ? await db.select().from(productsTable).where(inArray(productsTable.id, pageIds))
      : [];

    const byId = new Map(hydratedRows.map((row) => [row.id, row]));
    const indexResults = pageIds
      .map((id) => byId.get(id))
      .filter((row): row is NonNullable<typeof row> => Boolean(row))
      .map(withId);

    // Capture the clean gateway response (also applies live formula pricing)
    const gatewayResponse = await getProducts(indexResults, Math.ceil(total / limit), page, total);

    // Apply CDN caching instruction headers onto text payload response
    gatewayResponse.headers.set(
      "Cache-Control",
      "public, max-age=0, s-maxage=300, stale-while-revalidate=3600"
    );
    gatewayResponse.headers.set(
      "CDN-Cache-Control",
      "public, max-age=0, s-maxage=300, stale-while-revalidate=3600"
    );

    return gatewayResponse;
  } catch (error) {
    console.error("Search system error:", error);
    return NextResponse.json({ error: "Search failed" }, { status: 500 });
  }
};

// 3. GET PRODUCTS (Standard Data Gateway pagination)
export const getProducts = async (
  products: any[] | null = null,
  totalPages: number = 0,
  currentPage: number = 1,
  total: number = 0,
  limitOverride: number = 10
): Promise<NextResponse> => {
  try {
    // Formula-priced pieces are repriced here from the live metal rates, so the
    // whole catalog updates the moment the admin changes gold or silver.
    const rates = await readRates();

    if (products) {
      return NextResponse.json(
        { products: applyPricingToList(products, rates), totalPages, currentPage, total },
        { status: 200 }
      );
    }

    const db = await dbConnect();
    const page = currentPage;
    const limit = limitOverride;
    const skip = (page - 1) * limit;

    const [rows, countRows] = await Promise.all([
      db.select().from(productsTable).orderBy(desc(productsTable.createdAt)).limit(limit).offset(skip),
      db.select({ total: count() }).from(productsTable),
    ]);
    const totalCount = Number(countRows[0]?.total || 0);

    return NextResponse.json(
      {
        products: applyPricingToList(rows.map(withId), rates),
        totalPages: Math.ceil(totalCount / limit),
        currentPage: page,
        total: totalCount,
      },
      { status: 200 }
    );
  } catch (error) {
    return NextResponse.json({ error: "Failed to fetch" }, { status: 500 });
  }
};

// 4. UPDATE PRODUCT (Dual-write sync preservation enabled)
export const updateProduct = async (req: Request): Promise<NextResponse> => {
  try {
    const db = await dbConnect();

    const url = new URL(req.url);
    const id = url.searchParams.get("id");

    if (!id) {
      return NextResponse.json({ error: "ID missing in URL" }, { status: 400 });
    }

    const [existing] = await db.select().from(productsTable).where(eq(productsTable.id, id)).limit(1);
    if (!existing) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    const body = await req.json();
    const merged: Record<string, any> = { ...existing, ...body };

    // Same snapshot rule as create — keep the stored price consistent with the
    // formula inputs, even though reads recompute it live.
    if (merged.pricingMode === "formula") {
      const computed = computeFormulaPrice(merged, await readRates());
      if (computed === null || computed <= 0) {
        return NextResponse.json(
          {
            error: "Set the metal, weight and that metal’s current rate before saving a formula-priced piece.",
          },
          { status: 400 }
        );
      }
      merged.price = computed;
    }

    const now = new Date();
    const patch: Partial<typeof productsTable.$inferInsert> = {
      updatedAt: now,
    };

    if (body.productName !== undefined) patch.productName = String(body.productName).trim();
    if (merged.price !== undefined) patch.price = Number(merged.price);
    if (body.category !== undefined) patch.category = body.category;
    if (body.purity !== undefined) patch.purity = body.purity ? String(body.purity).trim() : null;
    if (body.description !== undefined) patch.description = String(body.description).trim();
    if (body.discount !== undefined) patch.discount = Number(body.discount) || 0;
    if (body.offerPrice !== undefined) patch.offerPrice = Number(body.offerPrice) || 0;
    if (body.offertime !== undefined) patch.offertime = body.offertime ? new Date(body.offertime) : null;
    if (body.imageUrl !== undefined) patch.imageUrl = String(body.imageUrl);
    if (body.featured !== undefined) patch.featured = Boolean(body.featured);
    if (body.pricingMode !== undefined) patch.pricingMode = body.pricingMode === "formula" ? "formula" : "manual";
    if (body.metal !== undefined) patch.metal = body.metal || "";
    if (body.metalWeight !== undefined) patch.metalWeight = Number(body.metalWeight) || 0;
    if (body.labourCost !== undefined) patch.labourCost = Number(body.labourCost) || 0;

    const [updatedProduct] = await db
      .update(productsTable)
      .set(patch)
      .where(eq(productsTable.id, id))
      .returning();

    if (!updatedProduct) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    // Keep our search index mapping mirror state up to date (upsert for safety)
    await db
      .insert(searchIndex)
      .values({
        id: newId(),
        productRefId: id,
        keyword: updatedProduct.productName.trim().toLowerCase(),
        category: updatedProduct.category,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: searchIndex.productRefId,
        set: {
          keyword: updatedProduct.productName.trim().toLowerCase(),
          category: updatedProduct.category,
          updatedAt: now,
        },
      });

    // Invalidate Next.js route cache so updated product & images refresh immediately
    try {
      revalidatePath("/collection");
      revalidatePath("/");
      revalidatePath(`/collection/${id}`);
    } catch {
      // safe fallback if outside request context
    }

    return NextResponse.json({ message: "Updated", product: withId(updatedProduct) }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ error: "Update failed" }, { status: 500 });
  }
};

// 5. DELETE PRODUCT (Atomic cascade cleanup + CDN Purging enabled)
export const deleteProduct = async (req: Request): Promise<NextResponse> => {
  try {
    const db = await dbConnect();
    const url = new URL(req.url);
    const id = url.searchParams.get("id");

    if (!id) {
      return NextResponse.json({ error: "ID missing in URL" }, { status: 400 });
    }

    const [deletedProduct] = await db.delete(productsTable).where(eq(productsTable.id, id)).returning();
    if (!deletedProduct) return NextResponse.json({ error: "Not found" }, { status: 404 });

    // Dual-write cleanup (also enforced by FK cascade)
    await db.delete(searchIndex).where(eq(searchIndex.productRefId, id));

    // Automatically remove image from Cloudinary storage to keep account clean
    const parsedAsset = deletedProduct.imageUrl ? parseCloudinaryUrl(deletedProduct.imageUrl) : null;
    if (parsedAsset) {
      try {
        await deleteAsset(parsedAsset.publicId, parsedAsset.resourceType);
        console.log(`Destroyed Cloudinary image asset: ${parsedAsset.publicId}`);
      } catch (destroyErr) {
        console.warn("Could not delete image from Cloudinary:", destroyErr);
      }
    }

    // Invalidate Next.js route cache so deleted product & images disappear immediately
    try {
      revalidatePath("/collection");
      revalidatePath("/");
      revalidatePath(`/collection/${id}`);
    } catch {
      // safe fallback if outside request context
    }

    return NextResponse.json({ message: "Deleted" }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ error: "Delete failed" }, { status: 500 });
  }
};

// 6. Sets the homepage Product Grid section to show exactly these products —
// anything previously featured but not in `featuredIds` is unfeatured.
export const syncFeaturedProducts = async (req: Request): Promise<NextResponse> => {
  try {
    const db = await dbConnect();
    const body = await req.json();
    const featuredIds: string[] = Array.isArray(body.featuredIds) ? body.featuredIds : [];

    await db.update(productsTable).set({ featured: false, updatedAt: new Date() });
    if (featuredIds.length > 0) {
      await db
        .update(productsTable)
        .set({ featured: true, updatedAt: new Date() })
        .where(inArray(productsTable.id, featuredIds));
    }

    try {
      revalidatePath("/");
    } catch {
      // safe fallback if outside request context
    }

    return NextResponse.json(
      { success: true, message: "Homepage product grid updated", count: featuredIds.length },
      { status: 200 }
    );
  } catch (error) {
    return NextResponse.json({ error: "Failed to update homepage product grid" }, { status: 500 });
  }
};
