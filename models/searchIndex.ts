import { z } from "zod";
import type { searchIndex } from "@/db/schema";

export type ISearchIndex = typeof searchIndex.$inferSelect & { _id?: string };

// 1. ZOD VALIDATION SCHEMA (For Runtime Type Safety)
export const SearchIndexZodSchema = z.object({
  keyword: z.string().min(1, "Keyword is required").trim().toLowerCase(),
  category: z.array(z.string()).default(["General"]).optional(),
  productRefId: z.string().min(1, "Product reference ID is required"),
});
