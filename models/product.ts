import { z } from "zod";
import type { products } from "@/db/schema";

export type IProduct = typeof products.$inferSelect & { _id?: string };

// Define the Schema
export const ProductZodSchema = z.object({
  productName: z.string().min(1, "Name is required").trim(),
  price: z.number().positive("Price must be greater than 0"),
  imageUrl: z.string().url("A valid product image is required"),
  category: z.array(z.string().trim().min(1)).min(1, "At least one category is required"),
  purity: z.string().trim().nullable().optional(),
  description: z.string().min(1, "Details are required").trim(),
  discount: z.number().default(0).optional(),
  offerPrice: z.number().default(0).optional(),
  offertime: z.coerce.date().nullable().optional(),
  // Formula pricing (see lib/pricing.ts)
  pricingMode: z.enum(["manual", "formula"]).default("manual").optional(),
  metal: z.enum(["Gold", "Silver", "Platinum", ""]).optional(),
  metalWeight: z.number().min(0).default(0).optional(),
  labourCost: z.number().min(0).default(0).optional(),
});
