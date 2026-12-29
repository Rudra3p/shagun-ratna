import { getCloudflareContext } from "@opennextjs/cloudflare";
import { drizzle, type DrizzleD1Database } from "drizzle-orm/d1";
import * as schema from "./schema";

export type AppDatabase = DrizzleD1Database<typeof schema>;

/**
 * Returns a Drizzle ORM client bound to Cloudflare D1 (`env.DB`).
 * Uses `getCloudflareContext({ async: true })` so it works seamlessly in:
 * - Cloudflare Workers production runtime
 * - Local `next dev` (via `initOpenNextCloudflareForDev()`)
 * - Static generation / revalidation contexts
 */
export async function getDb(): Promise<AppDatabase> {
  const { env } = await getCloudflareContext({ async: true });
  if (!env?.DB) {
    throw new Error(
      "Cloudflare D1 binding `DB` is missing. Check wrangler.jsonc and initOpenNextCloudflareForDev()."
    );
  }
  return drizzle(env.DB, { schema });
}

/**
 * Compatibility wrapper matching the legacy `await dbConnect()` call pattern.
 */
export default async function dbConnect(): Promise<AppDatabase> {
  return getDb();
}

/**
 * Generates a unique string primary key compatible with Workers Web Crypto.
 */
export function newId(): string {
  return crypto.randomUUID();
}

/**
 * Attaches `_id` alongside `id` so existing frontend components and API
 * contracts expecting MongoDB-style `_id` fields require zero changes.
 */
export function withId<T extends { id: string }>(row: T): T & { _id: string } {
  return { ...row, _id: row.id };
}
