import type { siteImages } from "@/db/schema";

export type ISiteImage = typeof siteImages.$inferSelect & { _id?: string };
