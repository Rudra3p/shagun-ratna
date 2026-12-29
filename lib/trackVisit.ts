import { sql } from "drizzle-orm";
import dbConnect, { newId } from "@/db/db";
import { visitLogs } from "@/db/schema";

export async function trackVisit(dateKey: string): Promise<void> {
  try {
    const db = await dbConnect();
    const now = new Date();
    await db
      .insert(visitLogs)
      .values({
        id: newId(),
        date: dateKey,
        count: 1,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: visitLogs.date,
        set: {
          count: sql`${visitLogs.count} + 1`,
          updatedAt: now,
        },
      });
  } catch (error) {
    console.error("Visit tracking failed:", error);
  }
}
