import { NextResponse } from "next/server";
import { getPublicSiteImages } from "@/controllers/siteImageController";
import { withPublicCache } from "@/lib/cacheHeaders";

// PUBLIC GET ROUTE: Inside /api/user/site-images
export async function GET(): Promise<NextResponse> {
  return withPublicCache(await getPublicSiteImages());
}
