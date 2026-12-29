import { z } from "zod";
import type { admins } from "@/db/schema";

export type IAdmin = typeof admins.$inferSelect & { _id?: string };

export const AdminZodSchema = z.object({
  username: z.string().min(3).trim(),
  email: z.string().email(),
  password: z.string().min(8),
  mobile: z.number(), // Match type here
  loginAttempts: z.number().default(0),
  lockUntil: z.date().nullable().optional(),
  lastOtpSentAt: z.date().nullable().optional(),
  refreshToken: z.string().nullable().optional(),
});
