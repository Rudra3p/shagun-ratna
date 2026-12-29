import type { metalRates } from "@/db/schema";

// Single shared row holding the shop's current metal rates. The scheduled
// scraper updates these values and formula-priced products read them live.
export type IMetalRate = typeof metalRates.$inferSelect & { _id?: string };
