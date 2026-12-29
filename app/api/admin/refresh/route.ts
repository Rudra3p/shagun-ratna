import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import dbConnect from "@/db/db";
import { admins } from "@/db/schema";
import { signAccessToken, verifyRefreshToken } from "@/lib/edgeAuth";

export async function POST(req: Request) {
  try {
    const db = await dbConnect();

    // 1. Get the Refresh Token from admin cookies
    const refreshToken = req.headers.get("cookie")
      ?.split(";")
      .find((c) => c.trim().startsWith("shagun_admin_refresh="))
      ?.split("=")[1];

    if (!refreshToken) {
      return NextResponse.json({ error: "Session expired" }, { status: 401 });
    }

    // 2. Verify the token signature
    const decoded = await verifyRefreshToken(refreshToken);

    // 3. DB CHECK: Ensure the token in cookie matches the one in the Admin row
    const [admin] = await db.select().from(admins).where(eq(admins.id, decoded.id)).limit(1);

    if (!admin || admin.refreshToken !== refreshToken) {
      return NextResponse.json({ error: "Invalid session" }, { status: 401 });
    }

    // 4. Generate new Access Token (15 minutes)
    const newAccessToken = await signAccessToken(admin.id);

    const response = NextResponse.json({ success: true });

    // 5. Update the Admin Access Cookie
    response.cookies.set("shagun_admin_access", newAccessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: 15 * 60,
    });

    return response;
  } catch (error) {
    console.error("Refresh Error:", error); // Helpful for logs
    return NextResponse.json({ error: "Authentication failed" }, { status: 401 });
  }
}
