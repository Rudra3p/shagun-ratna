import { NextResponse } from "next/server";
import { and, count, desc, eq, inArray, type SQL } from "drizzle-orm";
import dbConnect, { newId, withId } from "@/db/db";
import { reviews as reviewsTable } from "@/db/schema";
import { ReviewZodSchema } from "@/models/reviews";

// Saves one review typed into the admin panel — the client copying a review across
// from their Google listing by hand. Takes an already parsed body rather than a
// Request, because the route reads it first to route on `action`.
export const addReview = async (body: Record<string, unknown>): Promise<NextResponse> => {
  try {
    const db = await dbConnect();

    const candidate = {
      name: body.name,
      // The small line under the name. Defaults to crediting Google, since that's
      // where these are copied from.
      product: body.product || "Google Review",
      text: body.text,
      rating: Number(body.rating),
      authorImage: (body.authorImage as string) || "",
      // No moderation queue — whoever typed it in has already vetted it. Showing it
      // on the homepage stays a separate, deliberate choice.
      approved: body.approved === undefined ? true : Boolean(body.approved),
    };

    const parsed = ReviewZodSchema.safeParse(candidate);
    if (!parsed.success) {
      const errorDetails = parsed.error.issues.map((issue) => `${issue.path}: ${issue.message}`).join(", ");
      throw new Error(`Validation Error: ${errorDetails}`);
    }

    const now = new Date();
    const [savedReview] = await db
      .insert(reviewsTable)
      .values({
        id: newId(),
        name: parsed.data.name,
        product: parsed.data.product,
        text: parsed.data.text,
        rating: parsed.data.rating,
        approved: parsed.data.approved ?? true,
        featured: false,
        authorImage: parsed.data.authorImage || "",
        authorUrl: typeof body.authorUrl === "string" ? body.authorUrl : "",
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    return NextResponse.json(
      { success: true, message: "Review created successfully", review: withId(savedReview) },
      { status: 201 }
    );
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "Failed to create review";
    return NextResponse.json({ success: false, error: errorMessage }, { status: 400 });
  }
};

export const getReviews = async (req: Request): Promise<NextResponse> => {
  try {
    const db = await dbConnect();

    const url = new URL(req.url);
    const page = parseInt(url.searchParams.get("page") || "1");
    const limit = parseInt(url.searchParams.get("limit") || "10");
    const approved = url.searchParams.get("approved");
    const featured = url.searchParams.get("featured");
    const offset = (page - 1) * limit;

    const conditions: SQL[] = [];
    if (approved === "true") conditions.push(eq(reviewsTable.approved, true));
    if (approved === "false") conditions.push(eq(reviewsTable.approved, false));
    if (featured === "true") conditions.push(eq(reviewsTable.featured, true));

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [rows, totalRows] = await Promise.all([
      whereClause
        ? db.select().from(reviewsTable).where(whereClause).orderBy(desc(reviewsTable.createdAt)).limit(limit).offset(offset)
        : db.select().from(reviewsTable).orderBy(desc(reviewsTable.createdAt)).limit(limit).offset(offset),
      whereClause
        ? db.select({ total: count() }).from(reviewsTable).where(whereClause)
        : db.select({ total: count() }).from(reviewsTable),
    ]);

    const total = Number(totalRows[0]?.total || 0);

    return NextResponse.json(
      {
        success: true,
        reviews: rows.map(withId),
        total,
        totalPages: Math.ceil(total / limit),
        currentPage: page,
      },
      { status: 200 }
    );
  } catch (error) {
    return NextResponse.json({ success: false, error: "Failed to fetch reviews" }, { status: 500 });
  }
};

export const updateReview = async (req: Request): Promise<NextResponse> => {
  try {
    const db = await dbConnect();

    const url = new URL(req.url);
    const id = url.searchParams.get("id");

    if (!id) {
      return NextResponse.json({ success: false, error: "ID missing in URL" }, { status: 400 });
    }

    const body = await req.json();
    const patch: Partial<typeof reviewsTable.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (body.name !== undefined) patch.name = String(body.name).trim();
    if (body.product !== undefined) patch.product = String(body.product).trim();
    if (body.text !== undefined) patch.text = String(body.text).trim();
    if (body.rating !== undefined) patch.rating = Number(body.rating);
    if (body.approved !== undefined) patch.approved = Boolean(body.approved);
    if (body.featured !== undefined) patch.featured = Boolean(body.featured);
    if (body.authorImage !== undefined) patch.authorImage = String(body.authorImage);
    if (body.authorUrl !== undefined) patch.authorUrl = String(body.authorUrl);
    if (body.reviewUrl !== undefined) patch.reviewUrl = String(body.reviewUrl);
    if (body.reviewDate !== undefined) patch.reviewDate = body.reviewDate ? new Date(body.reviewDate) : null;

    const [updatedReview] = await db
      .update(reviewsTable)
      .set(patch)
      .where(eq(reviewsTable.id, id))
      .returning();

    if (!updatedReview) {
      return NextResponse.json({ success: false, error: "Review not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, message: "Review updated", review: withId(updatedReview) }, { status: 200 });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "Failed to update review";
    return NextResponse.json({ success: false, error: errorMessage }, { status: 500 });
  }
};

// Sets the homepage Testimonials section to show exactly this set of reviews —
// anything previously featured but not in `featuredIds` is unfeatured.
export const syncFeaturedReviews = async (req: Request): Promise<NextResponse> => {
  try {
    const db = await dbConnect();

    const body = await req.json();
    const featuredIds: string[] = Array.isArray(body.featuredIds) ? body.featuredIds : [];

    await db.update(reviewsTable).set({ featured: false, updatedAt: new Date() });
    if (featuredIds.length > 0) {
      await db
        .update(reviewsTable)
        .set({ featured: true, updatedAt: new Date() })
        .where(inArray(reviewsTable.id, featuredIds));
    }

    return NextResponse.json(
      { success: true, message: "Homepage reviews updated", count: featuredIds.length },
      { status: 200 }
    );
  } catch (error) {
    return NextResponse.json({ success: false, error: "Failed to update homepage reviews" }, { status: 500 });
  }
};

export const deleteReview = async (req: Request): Promise<NextResponse> => {
  try {
    const db = await dbConnect();

    const url = new URL(req.url);
    const id = url.searchParams.get("id");

    if (!id) {
      return NextResponse.json({ success: false, error: "ID missing in URL" }, { status: 400 });
    }

    const [deletedReview] = await db.delete(reviewsTable).where(eq(reviewsTable.id, id)).returning();

    if (!deletedReview) {
      return NextResponse.json({ success: false, error: "Review not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, message: "Review deleted successfully" }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ success: false, error: "Failed to delete review" }, { status: 500 });
  }
};
