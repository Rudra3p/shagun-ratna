import type { showcases } from "@/db/schema";

export type IShowcase = typeof showcases.$inferSelect & { _id?: string };
