import { NextResponse } from "next/server";
import { getPublicSiteTexts } from "@/controllers/siteContentController";
import { withPublicCache } from "@/lib/cacheHeaders";

// PUBLIC GET ROUTE: Inside /api/user/site-texts
export async function GET(): Promise<NextResponse> {
  return withPublicCache(await getPublicSiteTexts());
}

