import { NextResponse } from "next/server";
import { trackVisit } from "@/lib/trackVisit";

// Lightweight once-per-day client-triggered visit counter so public HTML pages
// can remain Set-Cookie-free and fully edge-cacheable by Cloudflare.
export async function POST() {
  const todayKey = new Date().toISOString().slice(0, 10);
  await trackVisit(todayKey);

  return NextResponse.json(
    { success: true },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}
