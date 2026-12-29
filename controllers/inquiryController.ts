import { NextResponse } from "next/server";
import { and, count, desc, eq, gte } from "drizzle-orm";
import dbConnect, { newId, withId } from "@/db/db";
import { inquiries } from "@/db/schema";
import { InquiryZodSchema } from "@/models/Inquiry";

const ONE_HOUR_MS = 60 * 60 * 1000;
const MAX_INQUIRIES_PER_IP_PER_HOUR = 5;

const getClientIp = (req: Request): string => {
  const cfConnectingIp = req.headers.get("cf-connecting-ip");
  if (cfConnectingIp) return cfConnectingIp.trim();
  const forwardedFor = req.headers.get("x-forwarded-for");
  if (forwardedFor) return forwardedFor.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "unknown";
};

export const addInquiry = async (req: Request): Promise<NextResponse> => {
  try {
    const db = await dbConnect();
    const body = await req.json();

    // Honeypot: a hidden field real visitors never see or fill, that bots tend to
    // auto-fill anyway. Pretend success so scripted submitters don't learn they
    // were caught, without ever writing their spam to the database.
    if (body.companyWebsite) {
      return NextResponse.json(
        { success: true, message: "Inquiry submitted successfully" },
        { status: 201 }
      );
    }

    const parsed = InquiryZodSchema.safeParse(body);
    if (!parsed.success) {
      const errorDetails = parsed.error.issues.map((issue) => `${issue.path}: ${issue.message}`).join(", ");
      throw new Error(`Validation Error: ${errorDetails}`);
    }

    const ip = getClientIp(req);
    const since = new Date(Date.now() - ONE_HOUR_MS);

    const [recent] = await db
      .select({ total: count() })
      .from(inquiries)
      .where(and(eq(inquiries.ip, ip), gte(inquiries.createdAt, since)));

    if (Number(recent?.total || 0) >= MAX_INQUIRIES_PER_IP_PER_HOUR) {
      return NextResponse.json(
        { success: false, error: "Too many inquiries submitted. Please try again in a bit." },
        { status: 429 }
      );
    }

    const now = new Date();
    const [savedInquiry] = await db
      .insert(inquiries)
      .values({
        id: newId(),
        name: parsed.data.name,
        phone: parsed.data.phone,
        productName: parsed.data.productName,
        customizationNotes: parsed.data.customizationNotes,
        status: "pending",
        ip,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    return NextResponse.json(
      { success: true, message: "Inquiry submitted successfully", inquiry: withId(savedInquiry) },
      { status: 201 }
    );
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "Failed to submit inquiry";
    return NextResponse.json({ success: false, error: errorMessage }, { status: 400 });
  }
};

export const getInquiries = async (req: Request): Promise<NextResponse> => {
  try {
    const db = await dbConnect();

    const url = new URL(req.url);
    const page = parseInt(url.searchParams.get("page") || "1");
    const limit = parseInt(url.searchParams.get("limit") || "10");
    // Defaults to "pending" so the admin inbox only shows inquiries still
    // awaiting review; pass status=all to see everything, including done ones.
    const status = url.searchParams.get("status") || "pending";
    const offset = (page - 1) * limit;

    const whereClause = status === "all" ? undefined : eq(inquiries.status, status as "pending" | "done");

    const [rows, totalRows] = await Promise.all([
      whereClause
        ? db.select().from(inquiries).where(whereClause).orderBy(desc(inquiries.createdAt)).limit(limit).offset(offset)
        : db.select().from(inquiries).orderBy(desc(inquiries.createdAt)).limit(limit).offset(offset),
      whereClause
        ? db.select({ total: count() }).from(inquiries).where(whereClause)
        : db.select({ total: count() }).from(inquiries),
    ]);

    const total = Number(totalRows[0]?.total || 0);

    return NextResponse.json(
      {
        success: true,
        inquiries: rows.map(withId),
        totalPages: Math.ceil(total / limit),
        currentPage: page,
      },
      { status: 200 }
    );
  } catch (error) {
    return NextResponse.json({ success: false, error: "Failed to fetch inquiries" }, { status: 500 });
  }
};

export const markInquiryDone = async (req: Request): Promise<NextResponse> => {
  try {
    const db = await dbConnect();

    const url = new URL(req.url);
    const id = url.searchParams.get("id");

    if (!id) {
      return NextResponse.json({ success: false, error: "ID missing in URL" }, { status: 400 });
    }

    const [updatedInquiry] = await db
      .update(inquiries)
      .set({ status: "done", updatedAt: new Date() })
      .where(eq(inquiries.id, id))
      .returning();

    if (!updatedInquiry) {
      return NextResponse.json({ success: false, error: "Inquiry not found" }, { status: 404 });
    }

    return NextResponse.json(
      { success: true, message: "Inquiry marked as done", inquiry: withId(updatedInquiry) },
      { status: 200 }
    );
  } catch (error) {
    return NextResponse.json({ success: false, error: "Failed to update inquiry" }, { status: 500 });
  }
};

export const deleteInquiry = async (req: Request): Promise<NextResponse> => {
  try {
    const db = await dbConnect();

    const url = new URL(req.url);
    const id = url.searchParams.get("id");

    if (!id) {
      return NextResponse.json({ success: false, error: "ID missing in URL" }, { status: 400 });
    }

    const [deletedInquiry] = await db.delete(inquiries).where(eq(inquiries.id, id)).returning();

    if (!deletedInquiry) {
      return NextResponse.json({ success: false, error: "Inquiry not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, message: "Inquiry deleted successfully" }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ success: false, error: "Failed to delete inquiry" }, { status: 500 });
  }
};
