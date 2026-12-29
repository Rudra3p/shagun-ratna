import { NextResponse } from "next/server";
import { count, eq, gte, sql } from "drizzle-orm";
import dbConnect from "@/db/db";
import { inquiries, products, reviews, visitLogs } from "@/db/schema";

const DAY_MS = 24 * 60 * 60 * 1000;

export const getDashboardStats = async (): Promise<NextResponse> => {
  try {
    const db = await dbConnect();

    // No user accounts on the site any more (visitors answer a local-only survey
    // instead of registering), so there is no registered-user count to report.
    // Rolling 30 days, inclusive of today — visit_logs.date keys are "YYYY-MM-DD"
    // strings, so a lexicographic >= is the same as a date comparison.
    const monthStartKey = new Date(Date.now() - 29 * DAY_MS).toISOString().slice(0, 10);

    const [productCountRows, inquiryCountRows, reviewStatsRows, visitLogRows] = await Promise.all([
      db.select({ total: count() }).from(products),
      // Only the ones still awaiting a reply. This used to count every inquiry ever
      // received, under a card headed "Pending" — the client would chase enquiries
      // they had already dealt with.
      db.select({ total: count() }).from(inquiries).where(eq(inquiries.status, "pending")),
      db
        .select({
          totalReviews: count(),
          avgRating: sql<number>`coalesce(avg(${reviews.rating}), 0)`,
        })
        .from(reviews),
      db
        .select({ count: visitLogs.count })
        .from(visitLogs)
        .where(gte(visitLogs.date, monthStartKey)),
    ]);

    const totalProducts = Number(productCountRows[0]?.total || 0);
    const pendingInquiries = Number(inquiryCountRows[0]?.total || 0);
    const totalReviews = Number(reviewStatsRows[0]?.totalReviews || 0);
    const avgRating = Number(reviewStatsRows[0]?.avgRating || 0);
    const monthlyVisitors = visitLogRows.reduce((sum, log) => sum + (log.count || 0), 0);

    const dashboardData = {
      totalProducts,
      pendingInquiries,
      totalReviews,
      avgRating: Number(avgRating.toFixed(1)),
      monthlyVisitors,
    };

    return NextResponse.json({ success: true, data: dashboardData }, { status: 200 });
  } catch (error) {
    console.error("Dashboard API Error:", error);
    return NextResponse.json(
      { success: false, message: "Failed to fetch dashboard data" },
      { status: 500 }
    );
  }
};
