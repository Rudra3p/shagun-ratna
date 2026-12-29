import { z } from "zod";
import type { otps } from "@/db/schema";

export type IOtp = typeof otps.$inferSelect & { _id?: string };

// 1. Zod Schema
export const OtpZodSchema = z.object({
  email: z.string().email(),
  code: z.string().length(6, "OTP must be 6 digits"),
});
