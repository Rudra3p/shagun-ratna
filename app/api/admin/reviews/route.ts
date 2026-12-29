import { NextResponse } from "next/server";
import dbConnect from "@/db/db";
import {
  getReviews,
  addReview,
  updateReview,
  deleteReview,
  syncFeaturedReviews,
} from "@/controllers/reviewsController";
import { generateUploadSignature } from "@/lib/cloudinaryService";
import { syncGoogleReviews } from "@/lib/googleReviewsSync";

export const runtime = "nodejs";
export const maxDuration = 60;

const ensureDB = async () => await dbConnect();

export async function GET(req: Request) {
  await ensureDB();
  return await getReviews(req);
}

// POST does multiple jobs, told apart by `action`:
//   'get-upload-url'      -> presigned R2 URL for a reviewer photo
//   'sync-google-reviews' -> trigger live scrape and synchronization of Google reviews
//   (no action)           -> save a review typed into the admin panel
export async function POST(req: Request) {
  try {
    await ensureDB();

    const body = await req.json().catch(() => ({}));

    if (body.action === "get-upload-url") {
      const folder = body.folder || "shagun_ratna/reviews";
      const signatureData = await generateUploadSignature(folder);
      return NextResponse.json(signatureData);
    }

    if (body.action === "sync-google-reviews") {
      const result = await syncGoogleReviews();
      return NextResponse.json({ success: true, ...result });
    }

    return await addReview(body);
  } catch (error: any) {
    console.error("Admin reviews POST failed:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to process review request" },
      { status: 500 }
    );
  }
}

export async function PUT(req: Request) {
  await ensureDB();
  return await syncFeaturedReviews(req);
}

// PATCH /api/admin/reviews?id=<id> — edit one review in place. Used for setting or
// replacing the reviewer's photo after the review already exists; PUT is taken by the
// homepage featuring sync, so the single-review edit lives here.
export async function PATCH(req: Request) {
  await ensureDB();
  return await updateReview(req);
}

export async function DELETE(req: Request) {
  await ensureDB();
  return await deleteReview(req);
}
