import { NextResponse } from "next/server";

// Edge-cache policy for public, non-personalized storefront API responses:
//   max-age=0            -> browser always revalidates so admin updates show promptly
//   s-maxage=300         -> Cloudflare / CDN edge serves cached response for 5 min
//   stale-while-revalidate=3600 -> serves stale copy while refreshing in background
export const PUBLIC_API_CACHE = "public, max-age=0, s-maxage=300, stale-while-revalidate=3600";

// Shorter edge TTL for the curated 6-piece homepage grid so saves appear quickly.
export const HOMEPAGE_API_CACHE = "public, max-age=0, s-maxage=60, stale-while-revalidate=300";

// Explicit no-cache header for authenticated admin, auth, and cron endpoints.
export const PRIVATE_NO_STORE = "private, no-store, no-cache, must-revalidate";

/**
 * Attaches Cloudflare-friendly edge cache headers on successful (2xx) public responses.
 * Errors (4xx/5xx) are never cached at the edge.
 */
export function withPublicCache(
  res: NextResponse,
  policy: string = PUBLIC_API_CACHE
): NextResponse {
  if (!res.ok) return res;
  res.headers.set("Cache-Control", policy);
  res.headers.set("CDN-Cache-Control", policy);
  return res;
}
