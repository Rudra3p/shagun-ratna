import type { clarityStats } from "@/db/schema";

export type IClarityStat = typeof clarityStats.$inferSelect & { _id?: string };
