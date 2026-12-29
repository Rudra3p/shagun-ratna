import { NextResponse } from "next/server";
import {
  getAdminSiteImages,
  upsertSiteImage,
  deleteSiteImage,
} from "@/controllers/siteImageController";
import { generateUploadSignature } from "@/lib/cloudinaryService";

// GET /api/admin/site-images
export async function GET(): Promise<NextResponse> {
  return getAdminSiteImages();
}

// POST /api/admin/site-images
// action: 'get-upload-url' -> presigned R2 upload URL, same flow as product images
// otherwise -> upsert { key, imageUrl }
export async function POST(req: Request): Promise<NextResponse> {
  const body = await req.json();

  if (body.action === "get-upload-url") {
    const { fileType, key } = body;
    const isImage = typeof fileType === "string" && fileType.startsWith("image/");
    const isStoryVideo = key === "home-story" && fileType === "video/mp4";

    if (!isImage && !isStoryVideo) {
      return NextResponse.json({ error: "Only images are supported here; Our Story also supports MP4 video" }, { status: 400 });
    }

    const folder = body.folder || "shagun_ratna/site";
    const signatureData = await generateUploadSignature(folder);
    return NextResponse.json(signatureData);
  }

  return upsertSiteImage(body);
}

// DELETE /api/admin/site-images?key=home-hero
export async function DELETE(req: Request): Promise<NextResponse> {
  return deleteSiteImage(req);
}
