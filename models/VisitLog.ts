import type { visitLogs } from "@/db/schema";

export type IVisitLog = typeof visitLogs.$inferSelect & { _id?: string };
