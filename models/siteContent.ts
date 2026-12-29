import type { siteContents } from "@/db/schema";

export type ISiteContent = typeof siteContents.$inferSelect & { _id?: string };
