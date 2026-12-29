import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import dbConnect, { newId, withId } from "@/db/db";
import { siteContents } from "@/db/schema";

// PUBLIC: returns key -> value dictionary of all active copy overrides.
// Client components fall back to their default hardcoded copy when a key is absent.
export const getPublicSiteTexts = async (): Promise<NextResponse> => {
  try {
    const db = await dbConnect();
    const docs = await db
      .select({ key: siteContents.key, value: siteContents.value })
      .from(siteContents);

    const texts: Record<string, string> = {};
    for (const doc of docs) {
      texts[doc.key] = doc.value;
    }

    return NextResponse.json({ texts }, { status: 200 });
  } catch (error) {
    // The storefront should never fail if this feed is unavailable
    return NextResponse.json({ texts: {} }, { status: 200 });
  }
};

// ADMIN: returns all stored copy records with metadata
export const getAdminSiteTexts = async (): Promise<NextResponse> => {
  try {
    const db = await dbConnect();
    const rows = await db.select().from(siteContents).orderBy(asc(siteContents.key));
    return NextResponse.json({ texts: rows.map(withId) }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ error: "Failed to load site texts" }, { status: 500 });
  }
};

// ADMIN: upsert a copy item
export const upsertSiteText = async (body: {
  key?: string;
  value?: string;
  page?: string;
  section?: string;
}): Promise<NextResponse> => {
  try {
    const db = await dbConnect();
    const { key, value, page, section } = body;

    if (!key || typeof value !== "string") {
      return NextResponse.json({ error: "key and value are required" }, { status: 400 });
    }

    const now = new Date();
    const [updated] = await db
      .insert(siteContents)
      .values({
        id: newId(),
        key: key.trim(),
        value,
        page: page || "",
        section: section || "",
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: siteContents.key,
        set: {
          value,
          page: page || "",
          section: section || "",
          updatedAt: now,
        },
      })
      .returning();

    return NextResponse.json({ success: true, text: withId(updated) }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ error: "Failed to save text content" }, { status: 500 });
  }
};

// ADMIN: delete an override so it falls back to the default copy
export const deleteSiteText = async (req: Request): Promise<NextResponse> => {
  try {
    const db = await dbConnect();
    const url = new URL(req.url);
    const key = url.searchParams.get("key");

    if (!key) {
      return NextResponse.json({ error: "Missing key parameter" }, { status: 400 });
    }

    await db.delete(siteContents).where(eq(siteContents.key, key));
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ error: "Failed to reset text content" }, { status: 500 });
  }
};
