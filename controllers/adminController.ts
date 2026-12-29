import { NextResponse } from "next/server";
import { and, eq, gte } from "drizzle-orm";
import { Resend } from "resend";
import dbConnect, { newId } from "@/db/db";
import { admins, otps } from "@/db/schema";
import { LoginSchema, OtpVerifySchema, UpdateProfileSchema } from "@/schemas/authAdminSchemas";
import {
  hashPassword,
  verifyPassword,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from "@/lib/edgeAuth";

// Lazy-initialized at request time so `next build` on CI does not fail when
// runtime secrets are absent, and Cloudflare Workers always reads live secrets.
function getResendClient() {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    throw new Error("Configuration Error: process.env.RESEND_API_KEY is missing.");
  }
  return new Resend(apiKey);
}

// Who the login code appears to come from.
//
// The default, onboarding@resend.dev, is Resend's shared sandbox sender: it delivers
// ONLY to the address that owns the Resend account, and silently drops everything
// else. That's fine while testing, and a lockout waiting to happen in production —
// an admin whose email isn't the account owner never receives their code.
//
// The fix is to verify shagunratna.com in Resend (Domains -> Add Domain, then the
// DNS records it gives you), and set MAIL_FROM=no-reply@shagunratna.com. After that
// codes reach any address.
function getMailSender() {
  const mailFrom = process.env.MAIL_FROM;
  const mailFromName = process.env.MAIL_FROM_NAME;
  return mailFrom && mailFromName ? `${mailFromName} <${mailFrom}>` : (mailFrom || "");
}

// Fallback to 2 minutes (120000ms) if ENV is missing
const OTP_COOLDOWN = Number(process.env.OTP_COOLDOWN_MS) || 120000;
// Match previous MongoDB TTL index (300 seconds = 5 minutes)
const OTP_TTL_MS = 300 * 1000;

// ==========================================
// UTILITY FUNCTIONS
// ==========================================

const generateAlphanumericOTP = (length: number) => {
  const chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  return Array.from({ length }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
};

// Core helper to read the refresh token and extract the admin ID directly
const getAdminIdFromRefreshToken = async (req: Request): Promise<string | null> => {
  try {
    const cookieHeader = req.headers.get("cookie") || "";

    // Parse out the refresh token cookie string value
    const refreshToken = cookieHeader
      .split(";")
      .find((c) => c.trim().startsWith("shagun_admin_refresh="))
      ?.split("=")[1];

    if (!refreshToken) return null;

    // Protection logic: prevents an unhandled 500 error if environment loading drops out
    if (!process.env.JWT_REFRESH_SECRET) {
      console.error("❌ Configuration Error: process.env.JWT_REFRESH_SECRET is missing.");
      return null;
    }

    // Verify the refresh token signature directly using your refresh secret
    const decoded = await verifyRefreshToken(refreshToken);
    return decoded.id;
  } catch (error) {
    console.error("🔐 Session Token Error:", error);
    return null; // Safe fallback return to prevent runtime crashes
  }
};

// ==========================================
// AUTHENTICATION CONTROLLERS
// ==========================================

export const adminLogin = async (req: Request) => {
  try {
    const db = await dbConnect();
    const body = await req.json();

    // 1. Zod Validation (The Gatekeeper)
    const validation = LoginSchema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json({ error: validation.error.issues[0].message }, { status: 400 });
    }

    // 2. Data is already trimmed and lowercased by Zod
    const { email, password } = validation.data;
    const [admin] = await db.select().from(admins).where(eq(admins.email, email)).limit(1);

    if (!admin) return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });

    const isMatch = await verifyPassword(password, admin.password);

    if (!isMatch) {
      const nextAttempts = admin.loginAttempts + 1;
      const now = new Date();
      await db
        .update(admins)
        .set({ loginAttempts: nextAttempts, updatedAt: now })
        .where(eq(admins.id, admin.id));

      if (nextAttempts >= 5) {
        if (admin.lastOtpSentAt && (now.getTime() - admin.lastOtpSentAt.getTime() < OTP_COOLDOWN)) {
          const remainingSeconds = Math.ceil((OTP_COOLDOWN - (now.getTime() - admin.lastOtpSentAt.getTime())) / 1000);
          return NextResponse.json(
            { error: `Too many attempts. Please wait ${remainingSeconds} seconds before requesting a new code.` },
            { status: 429 }
          );
        }

        const directOTP = generateAlphanumericOTP(6);
        await db.delete(otps).where(eq(otps.email, email));
        await db.insert(otps).values({
          id: newId(),
          email,
          code: directOTP,
          createdAt: now,
        });

        await db
          .update(admins)
          .set({ lastOtpSentAt: now, updatedAt: now })
          .where(eq(admins.id, admin.id));

        await getResendClient().emails.send({
          from: getMailSender(),
          to: email,
          subject: "Security Alert: Verification Code",
          html: `Your security code is: <strong>${directOTP}</strong>`,
        });

        return NextResponse.json({ message: "OTP sent to your email.", step: "AWAITING_OTP" }, { status: 423 });
      }

      return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
    }

    // 3. SUCCESS: Reset all security tracking
    const now = new Date();
    const accessToken = await signAccessToken(admin.id);
    const refreshToken = await signRefreshToken(admin.id);

    await db
      .update(admins)
      .set({
        loginAttempts: 0,
        lastOtpSentAt: null,
        refreshToken,
        updatedAt: now,
      })
      .where(eq(admins.id, admin.id));

    const response = NextResponse.json({ message: "Login successful" }, { status: 200 });
    response.cookies.set("shagun_admin_access", accessToken, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 900 });
    response.cookies.set("shagun_admin_refresh", refreshToken, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 604800 });
    return response;
  } catch (error) {
    console.error("Login Error:", error);
    return NextResponse.json({ error: "Server Error" }, { status: 500 });
  }
};

export const verifyOTP = async (req: Request) => {
  try {
    const db = await dbConnect();
    const body = await req.json();

    // 1. Zod Validation
    const validation = OtpVerifySchema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json({ error: validation.error.issues[0].message }, { status: 400 });
    }

    // 2. Data is already processed by Zod
    const { email, token } = validation.data;
    const minCreatedAt = new Date(Date.now() - OTP_TTL_MS);

    const [otpRecord] = await db
      .select()
      .from(otps)
      .where(and(eq(otps.email, email), eq(otps.code, token), gte(otps.createdAt, minCreatedAt)))
      .limit(1);

    if (!otpRecord) return NextResponse.json({ error: "Invalid or expired code" }, { status: 401 });

    // Consume OTP atomically (delete matching email rows)
    await db.delete(otps).where(eq(otps.id, otpRecord.id));

    const [admin] = await db.select().from(admins).where(eq(admins.email, email)).limit(1);
    if (!admin) return NextResponse.json({ error: "Access Denied" }, { status: 404 });

    const accessToken = await signAccessToken(admin.id);
    const refreshToken = await signRefreshToken(admin.id);

    // Reset attempts on successful OTP verification
    await db
      .update(admins)
      .set({ loginAttempts: 0, refreshToken, updatedAt: new Date() })
      .where(eq(admins.id, admin.id));

    const response = NextResponse.json({ message: "Verified successfully" }, { status: 200 });
    response.cookies.set("shagun_admin_access", accessToken, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 900 });
    response.cookies.set("shagun_admin_refresh", refreshToken, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 604800 });
    return response;
  } catch (error) {
    return NextResponse.json({ error: "Verification Failed" }, { status: 500 });
  }
};

export const refreshAccessToken = async (req: Request) => {
  try {
    const cookieHeader = req.headers.get("cookie") || "";
    const refreshToken = cookieHeader
      .split(";")
      .find((c) => c.trim().startsWith("shagun_admin_refresh="))
      ?.split("=")[1];

    if (!refreshToken) {
      return NextResponse.json({ error: "Unauthorized: No refresh token" }, { status: 401 });
    }

    const decoded = await verifyRefreshToken(refreshToken);

    const newAccessToken = await signAccessToken(decoded.id);

    const response = NextResponse.json({ message: "Token refreshed successfully" }, { status: 200 });

    response.cookies.set("shagun_admin_access", newAccessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 900,
    });

    return response;
  } catch (error) {
    return NextResponse.json({ error: "Session expired, please login again" }, { status: 403 });
  }
};

export const adminLogout = async () => {
  const response = NextResponse.json({ message: "Logged out" }, { status: 200 });

  // Clear cookies by setting maxAge to 0
  response.cookies.set("shagun_admin_access", "", { maxAge: 0, path: "/" });
  response.cookies.set("shagun_admin_refresh", "", { maxAge: 0, path: "/" });

  return response;
};

// ==========================================
// PROFILE MANAGEMENT CONTROLLERS
// ==========================================

// FETCH PROFILE DATA
export const getAdminProfile = async (req: Request) => {
  try {
    const db = await dbConnect();
    const adminId = await getAdminIdFromRefreshToken(req);
    if (!adminId) {
      return NextResponse.json({ error: "Unauthorized: Session expired" }, { status: 401 });
    }

    const [admin] = await db
      .select({
        id: admins.id,
        username: admins.username,
        email: admins.email,
        mobile: admins.mobile,
        loginAttempts: admins.loginAttempts,
        lockUntil: admins.lockUntil,
        lastOtpSentAt: admins.lastOtpSentAt,
        createdAt: admins.createdAt,
        updatedAt: admins.updatedAt,
      })
      .from(admins)
      .where(eq(admins.id, adminId))
      .limit(1);

    if (!admin) return NextResponse.json({ error: "Admin not found" }, { status: 404 });

    return NextResponse.json({ ...admin, _id: admin.id }, { status: 200 });
  } catch (error) {
    console.error("Fetch Profile Error:", error);
    return NextResponse.json({ error: "Server Error" }, { status: 500 });
  }
};

// UPDATE PROFILE DATA
export const updateAdminProfile = async (req: Request) => {
  try {
    const db = await dbConnect();
    const adminId = await getAdminIdFromRefreshToken(req);
    if (!adminId) {
      return NextResponse.json({ error: "Unauthorized: Session expired" }, { status: 401 });
    }

    const body = await req.json();
    const validation = UpdateProfileSchema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json({ error: validation.error.issues[0].message }, { status: 400 });
    }

    const { username, email, mobile, password } = validation.data;
    const [admin] = await db.select().from(admins).where(eq(admins.id, adminId)).limit(1);
    if (!admin) return NextResponse.json({ error: "Admin not found" }, { status: 404 });

    if (email !== admin.email) {
      const [existingEmail] = await db.select({ id: admins.id }).from(admins).where(eq(admins.email, email)).limit(1);
      if (existingEmail) return NextResponse.json({ error: "Email already in use" }, { status: 400 });
    }

    const patch: {
      username: string;
      email: string;
      mobile: number;
      password?: string;
      updatedAt: Date;
    } = {
      username,
      email,
      mobile: Number(mobile),
      updatedAt: new Date(),
    };

    if (password && password.trim() !== "") {
      patch.password = await hashPassword(password);
    }

    await db.update(admins).set(patch).where(eq(admins.id, admin.id));

    return NextResponse.json(
      {
        message: "Profile updated successfully",
        admin: { username: patch.username, email: patch.email, mobile: patch.mobile },
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Update Profile Error:", error);
    return NextResponse.json({ error: "Server Error" }, { status: 500 });
  }
};
