// Custom Cloudflare Worker entrypoint wrapping OpenNext's build output.
// Adds an hourly Cron Trigger (`scheduled()`) to refresh metal rates in D1
// without running external scrapers during storefront visitor requests.

import type { ExportedHandler } from "@cloudflare/workers-types";
// @ts-ignore: .open-next/worker.js is generated at build time by `opennextjs-cloudflare build`
import { default as handler } from "./.open-next/worker.js";
import { drizzle } from "drizzle-orm/d1";
import { metalRates } from "./db/schema";
import { scrapeDailyMetalRates } from "./lib/metalRateScraper";

const worker: ExportedHandler<CloudflareEnv> = {
  // Delegate all standard HTTP requests to OpenNext / Next.js
  fetch: handler.fetch,

  // Hourly Cron Trigger: `"0 * * * *"`
  async scheduled(controller, env, ctx) {
    console.log(`[Cron] Trigger fired: ${controller.cron}`);

    const refreshMetalRates = async () => {
      try {
        const scraped = await scrapeDailyMetalRates();
        const db = drizzle(env.DB);
        const now = new Date();

        await db
          .insert(metalRates)
          .values({
            id: crypto.randomUUID(),
            singleton: "current",
            goldRatePerGram: scraped.goldRatePerGram,
            silverRatePerGram: scraped.silverRatePerGram,
            platinumRatePerGram: scraped.platinumRatePerGram,
            source: scraped.source,
            updatedBy: "Cloudflare Cron Trigger",
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: metalRates.singleton,
            set: {
              goldRatePerGram: scraped.goldRatePerGram,
              silverRatePerGram: scraped.silverRatePerGram,
              platinumRatePerGram: scraped.platinumRatePerGram,
              source: scraped.source,
              updatedBy: "Cloudflare Cron Trigger",
              updatedAt: now,
            },
          });

        console.log(
          `[Cron] Metal rates updated (gold=${scraped.goldRatePerGram}, silver=${scraped.silverRatePerGram}, platinum=${scraped.platinumRatePerGram})`
        );
      } catch (err) {
        console.error("[Cron] Metal rate refresh failed:", err);
      }
    };

    ctx.waitUntil(refreshMetalRates());
  },
};

export default worker;
