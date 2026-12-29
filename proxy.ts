import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { adminMiddleware } from "./middlewares/adminMiddleware";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // 1. SECURE ADMIN APIs (LOCKED)
  if (pathname.startsWith("/api/admin")) {
    console.log("Admin API Access Attempted:", pathname);
    // These specific admin routes are FREE (Public)
    if (pathname === "/api/admin/login" || pathname === "/api/admin/refresh") {
      return NextResponse.next();
    }
    // All other /api/admin/* routes are PROTECTED
    return await adminMiddleware(request);
  }

  // 2. OTHER APIS (FREE)
  if (pathname.startsWith("/api")) {
    return NextResponse.next();
  }

  // 3. ADMIN UI PROTECTION (internal traffic — not counted as a storefront visit)
  if (pathname.startsWith("/admin")) {
    if (pathname === "/admin/login") return NextResponse.next();
    const adminResponse = await adminMiddleware(request);
    return adminResponse || NextResponse.next();
  }

  // 4. Public storefront pages: no Set-Cookie or DB write here so Cloudflare
  // edge-caches HTML cleanly. Daily visit tracking runs client-side via POST /api/visit.
  return NextResponse.next();
}

export const config = {
  // Protects admin routes and skips static assets, public media files, and Next.js internals.
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico$|robots\\.txt$|sitemap\\.xml$|.*\\.(?:webp|png|jpg|jpeg|gif|svg|ico|woff|woff2|css|js|map|txt|xml)$).*)",
  ],
};
