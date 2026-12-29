import { z } from "zod";
import type { reviews } from "@/db/schema";

export type IReview = typeof reviews.$inferSelect & { _id?: string };

export const ReviewZodSchema = z.object({
  name: z.string().min(2, "Name is required").trim(),
  product: z.string().min(2, "Product is required").trim(),
  text: z.string().min(5, "Review text is required").trim(),
  rating: z.coerce.number().min(1, "Rating must be at least 1").max(5, "Rating must be at most 5"),
  approved: z.boolean().optional().default(false),
  authorImage: z.string().url().optional().or(z.literal("")),
  sourceReviewId: z.string().optional(),
});
