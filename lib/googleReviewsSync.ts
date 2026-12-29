import { createHash } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import dbConnect, { newId } from "@/db/db";
import { reviews as reviewsTable } from "@/db/schema";
import { uploadBuffer } from "@/lib/cloudinaryService";

const DAILY_REVIEW_LIMIT = 15;
const GOOGLE_REVIEW_LOCATION = "Shagunratna Gems & Jewellers, Shivranjani Cross Road, Satellite, Ahmedabad, Gujarat 380015, India";

type OutscraperReview = Record<string, unknown>;

function stringValue(...values: unknown[]): string {
  return values.find((value): value is string => typeof value === "string" && value.trim().length > 0)?.trim() || "";
}

function numberValue(...values: unknown[]): number {
  for (const value of values) {
    const number = typeof value === "number" ? value : Number(value);
    if (Number.isFinite(number)) return number;
  }
  return 0;
}

function dateValue(...values: unknown[]): Date | undefined {
  for (const value of values) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
    if (typeof value !== "string" && typeof value !== "number") continue;

    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date;
  }

  return undefined;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function collectReviews(value: unknown, reviews: OutscraperReview[] = []): OutscraperReview[] {
  if (Array.isArray(value)) {
    value.forEach((item) => collectReviews(item, reviews));
    return reviews;
  }

  if (value && typeof value === "object") {
    const record = value as OutscraperReview;
    const hasReviewFields = [
      "review_text", "review_rating", "review_id", "review_link",
      "reviewText", "rating", "reviewId", "reviewerName",
    ].some((key) => key in record);
    if (hasReviewFields) reviews.push(record);

    Object.values(record).forEach((item) => {
      if (item && typeof item === "object") collectReviews(item, reviews);
    });
  }

  return reviews;
}

function normalizeReview(review: OutscraperReview, placeId: string) {
  const name = stringValue(
    review.reviewerName,
    review.reviewer_name,
    review.author_title,
    review.author_name,
    review.name,
  );
  let text = stringValue(review.reviewText, review.review_text, review.text, review.content);
  const rating = numberValue(review.stars, review.review_rating, review.rating);
  const authorImage = stringValue(
    review.reviewerPhotoUrl,
    review.author_image,
    review.author_photo,
    review.profile_photo,
  );
  const reviewUrl = stringValue(review.reviewUrl, review.review_link);
  const externalId = stringValue(review.reviewId, review.review_id, review.google_id, reviewUrl);
  const reviewDate = dateValue(
    review.publishedAtDate,
    review.publishedAt,
    review.reviewDate,
    review.review_date,
  );

  // If reviewer left stars only without text, assign a clean, compliant summary string
  if (!text && rating >= 1 && rating <= 5) {
    text = `Rated ${rating} stars on Google Reviews`;
  }

  if (!name || !text || rating < 1 || rating > 5) return null;

  const sourceReviewId = externalId || createHash("sha256")
    .update(`${placeId}|${name}|${text}|${rating}`)
    .digest("hex");

  return {
    sourceReviewId,
    name,
    product: "Google Review",
    text,
    rating,
    authorImage,
    reviewDate,
    reviewUrl,
    approved: true,
    featured: false,
  };
}

async function uploadAuthorImage(imageUrl: string, sourceReviewId: string): Promise<string> {
  if (!imageUrl) return "";

  // Already uploaded to Cloudinary
  if (imageUrl.includes("res.cloudinary.com")) {
    return imageUrl;
  }

  try {
    const response = await fetch(imageUrl, {
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return imageUrl;

    const contentType = response.headers.get("content-type")?.split(";")[0] || "image/jpeg";
    if (!contentType.startsWith("image/")) return imageUrl;

    const buffer = Buffer.from(await response.arrayBuffer());
    const secureUrl = await uploadBuffer(buffer, "shagun_ratna/reviews", sourceReviewId);
    return secureUrl;
  } catch (err) {
    console.warn(`[Review Sync] Could not mirror avatar to Cloudinary for ${sourceReviewId}, retaining original URL:`, err);
    return imageUrl;
  }
}

async function removeExistingExactDuplicates(): Promise<number> {
  const db = await dbConnect();
  const allReviews = await db.select().from(reviewsTable);

  const byName = new Map<string, (typeof allReviews)>();
  for (const row of allReviews) {
    const existing = byName.get(row.name) || [];
    existing.push(row);
    byName.set(row.name, existing);
  }

  let removed = 0;
  for (const docs of byName.values()) {
    if (docs.length <= 1) continue;
    docs.sort((a, b) => {
      const aScore = a.sourceReviewId && a.sourceReviewId !== "NONE" ? 1 : 0;
      const bScore = b.sourceReviewId && b.sourceReviewId !== "NONE" ? 1 : 0;
      return bScore - aScore;
    });

    const toDelete = docs.slice(1).map((d) => d.id);
    if (toDelete.length > 0) {
      await db.delete(reviewsTable).where(inArray(reviewsTable.id, toDelete));
      removed += toDelete.length;
    }
  }

  return removed;
}

export async function syncGoogleReviews(limit = DAILY_REVIEW_LIMIT) {
  const apiKey = process.env.APIFY_API_KEY?.trim();
  const placeId = process.env.GOOGLE_REVIEW_PLACE_ID?.trim() || "";
  const actorId = process.env.APIFY_GOOGLE_REVIEWS_ACTOR?.trim();
  const placeUrl = process.env.GOOGLE_REVIEW_PLACE_URL?.trim();

  if (!apiKey) {
    throw new Error("APIFY_API_KEY must be configured in environment variables");
  }
  if (!actorId) {
    throw new Error("APIFY_GOOGLE_REVIEWS_ACTOR must be configured in environment variables");
  }
  if (!placeUrl) {
    throw new Error("GOOGLE_REVIEW_PLACE_URL must be configured in environment variables");
  }

  const actorSlug = actorId.replace(/\//g, "~");
  const comparisonKey = placeId || GOOGLE_REVIEW_LOCATION;

  const runResponse = await fetch(
    `https://api.apify.com/v2/acts/${encodeURIComponent(actorSlug)}/runs?token=${encodeURIComponent(apiKey)}&waitForFinish=45`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        startUrls: [{ url: placeUrl }],
        maxReviews: limit,
        reviewsSort: "newest",
        reviewsOrigin: "google",
      }),
      cache: "no-store",
    }
  );

  if (!runResponse.ok) {
    const errPayload = await runResponse.json().catch(() => null);
    const errDetail = errPayload?.error?.message || runResponse.statusText;
    throw new Error(`Apify start run failed (${runResponse.status}): ${errDetail}`);
  }

  const runJson = await runResponse.json();
  let runData = runJson?.data;
  if (!runData?.id || !runData?.defaultDatasetId) {
    throw new Error("Apify did not return a valid run ID or dataset ID");
  }

  if (runData.status === "READY" || runData.status === "RUNNING") {
    const pollResponse = await fetch(
      `https://api.apify.com/v2/actor-runs/${encodeURIComponent(runData.id)}?token=${encodeURIComponent(apiKey)}&waitForFinish=15`,
      { cache: "no-store" }
    );
    if (pollResponse.ok) {
      const pollJson = await pollResponse.json();
      if (pollJson?.data) runData = pollJson.data;
    }
  }

  if (runData.status !== "SUCCEEDED") {
    throw new Error(`Apify scrape did not finish in time (status: ${runData.status})`);
  }

  const datasetResponse = await fetch(
    `https://api.apify.com/v2/datasets/${encodeURIComponent(runData.defaultDatasetId)}/items?token=${encodeURIComponent(apiKey)}&format=json`,
    { cache: "no-store" }
  );

  if (!datasetResponse.ok) {
    throw new Error(`Failed to fetch Apify dataset items (${datasetResponse.status})`);
  }

  const datasetItems = await datasetResponse.json();
  const rawReviews = collectReviews(datasetItems);
  const reviews = rawReviews
    .map((review) => normalizeReview(review, comparisonKey))
    .filter((review): review is NonNullable<typeof review> => review !== null)
    .slice(0, limit);

  const db = await dbConnect();
  const duplicatesRemoved = await removeExistingExactDuplicates();
  let inserted = 0;
  let updated = 0;

  // Cache existing rows for case-insensitive reviewer name matching
  const existingRows = await db.select().from(reviewsTable);
  const byNameLower = new Map(existingRows.map((row) => [row.name.trim().toLowerCase(), row]));

  for (const review of reviews) {
    try {
      // 1. Check if a review with this exact sourceReviewId exists
      const [existingById] = await db
        .select()
        .from(reviewsTable)
        .where(eq(reviewsTable.sourceReviewId, review.sourceReviewId))
        .limit(1);

      if (existingById) {
        const existingAvatar = existingById.authorImage || "";
        const authorImage = existingAvatar.includes("res.cloudinary.com")
          ? existingAvatar
          : (review.authorImage ? await uploadAuthorImage(review.authorImage, review.sourceReviewId) : existingAvatar);

        const now = new Date();
        await db
          .update(reviewsTable)
          .set({
            rating: review.rating,
            reviewDate: review.reviewDate || existingById.reviewDate,
            reviewUrl: review.reviewUrl || existingById.reviewUrl,
            authorImage,
            text: review.text,
            approved: true,
            updatedAt: now,
          })
          .where(eq(reviewsTable.id, existingById.id));
        updated++;
        continue;
      }

      // 2. Check if an existing review matches the reviewer's name (case-insensitive)
      const existingByName = byNameLower.get(review.name.trim().toLowerCase());

      if (existingByName) {
        const existingAvatar = existingByName.authorImage || "";
        const authorImage = existingAvatar.includes("res.cloudinary.com")
          ? existingAvatar
          : (review.authorImage ? await uploadAuthorImage(review.authorImage, review.sourceReviewId) : existingAvatar);

        const now = new Date();
        // Connect existing review to this sourceReviewId and update its metadata
        await db
          .update(reviewsTable)
          .set({
            sourceReviewId: review.sourceReviewId,
            rating: review.rating,
            reviewDate: review.reviewDate || existingByName.reviewDate,
            reviewUrl: review.reviewUrl || existingByName.reviewUrl,
            authorImage,
            text: review.text,
            approved: true,
            updatedAt: now,
          })
          .where(eq(reviewsTable.id, existingByName.id));
        updated++;
        continue;
      }

      // 3. Brand new review: upload avatar once and insert
      const uploadedImage = review.authorImage ? await uploadAuthorImage(review.authorImage, review.sourceReviewId) : "";
      const safeName = review.name.length >= 2 ? review.name : `${review.name} Patron`;
      const safeText = review.text.length >= 5 ? review.text : `Rated ${review.rating} stars on Google Reviews`;
      const now = new Date();
      const [created] = await db
        .insert(reviewsTable)
        .values({
          id: newId(),
          name: safeName,
          product: review.product || "Google Review",
          text: safeText,
          rating: review.rating,
          approved: true,
          featured: false,
          sourceReviewId: review.sourceReviewId,
          authorImage: uploadedImage,
          reviewDate: review.reviewDate ?? null,
          reviewUrl: review.reviewUrl ?? null,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      byNameLower.set(safeName.trim().toLowerCase(), created);
      inserted++;
    } catch (itemErr) {
      console.warn(`[Review Sync] Skipped review ${review.sourceReviewId}:`, itemErr);
    }
  }

  // Deduplicate any remaining duplicate names
  const postDuplicatesRemoved = await removeExistingExactDuplicates();

  return {
    fetched: reviews.length,
    inserted,
    updated,
    duplicatesRemoved: duplicatesRemoved + postDuplicatesRemoved,
  };
}
