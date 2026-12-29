import { z } from "zod";
import type { inquiries } from "@/db/schema";

export type IInquiry = typeof inquiries.$inferSelect & { _id?: string };

export const InquiryZodSchema = z.object({
  name: z.string().min(2, "Name is required").trim(),
  phone: z.string().min(5, "Phone is required").trim(),
  productName: z.string().min(2, "Product name is required").trim(),
  customizationNotes: z.string().trim().optional().default(""),
});
