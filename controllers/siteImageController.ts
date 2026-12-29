import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import dbConnect, { newId, withId } from "@/db/db";
import { siteImages } from "@/db/schema";

// PUBLIC: returns only the slots an admin has overridden, as a flat { key: imageUrl } map.
// Components fall back to their own default asset when a key is absent.
export const getPublicSiteImages = async (): Promise<NextResponse> => {
  try {
    const db = await dbConnect();
    const docs = await db
      .select({
        key: siteImages.key,
        imageUrl: siteImages.imageUrl,
        mediaType: siteImages.mediaType,
      })
      .from(siteImages);

    const images: Record<string, string> = {};
    const mediaTypes: Record<string, "image" | "video"> = {};
    for (const doc of docs) {
      images[doc.key] = doc.imageUrl;
      mediaTypes[doc.key] = doc.mediaType === "video" ? "video" : "image";
    }

    return NextResponse.json({ images, mediaTypes }, { status: 200 });
  } catch (error) {
    // The homepage/about page should never break because this feed failed
    return NextResponse.json({ images: {}, mediaTypes: {} }, { status: 200 });
  }
};

// ADMIN: full list of overrides currently stored
export const getAdminSiteImages = async (): Promise<NextResponse> => {
  try {
    const db = await dbConnect();
    const rows = await db.select().from(siteImages).orderBy(asc(siteImages.key));
    return NextResponse.json({ images: rows.map(withId) }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ error: "Failed to load site images" }, { status: 500 });
  }
};

// ADMIN: upsert a single slot's image
export const upsertSiteImage = async (body: {
  key?: string;
  imageUrl?: string;
  mediaType?: "image" | "video";
}): Promise<NextResponse> => {
  try {
    const db = await dbConnect();
    const { key, imageUrl } = body;
    const mediaType = body.mediaType || "image";

    if (!key || !imageUrl) {
      return NextResponse.json({ error: "key and imageUrl are required" }, { status: 400 });
    }
    if (!["image", "video"].includes(mediaType) || (mediaType === "video" && key !== "home-story")) {
      return NextResponse.json({ error: "This media type is not allowed for the selected slot" }, { status: 400 });
    }

    const now = new Date();
    const [updated] = await db
      .insert(siteImages)
      .values({
        id: newId(),
        key: key.trim(),
        imageUrl,
        mediaType,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: siteImages.key,
        set: {
          imageUrl,
          mediaType,
          updatedAt: now,
        },
      })
      .returning();

    return NextResponse.json({ success: true, image: withId(updated) }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ error: "Failed to save image" }, { status: 500 });
  }
};

// ADMIN: clear an override so the slot falls back to its default asset again
export const deleteSiteImage = async (req: Request): Promise<NextResponse> => {
  try {
    const db = await dbConnect();
    const url = new URL(req.url);
    const key = url.searchParams.get("key");
    if (!key) return NextResponse.json({ error: "Missing key" }, { status: 400 });

    await db.delete(siteImages).where(eq(siteImages.key, key));
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ error: "Failed to reset image" }, { status: 500 });
  }
};
