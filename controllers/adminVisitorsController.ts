import { NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { asc, eq, gte } from "drizzle-orm";
import dbConnect, { newId, type AppDatabase } from "@/db/db";
import { clarityStats } from "@/db/schema";

const CLOUDFLARE_GRAPHQL_ENDPOINT = "https://api.cloudflare.com/client/v4/graphql";

// Clarity's Data Export API allows ~10 requests/day/project. Syncing at most
// once every 3 hours keeps us at 8 calls/day, safely under that cap.
const CLARITY_MIN_SYNC_INTERVAL_MS = 3 * 60 * 60 * 1000;
// Show a full 30-day visitor graph on /admin (powered by Cloudflare GraphQL API)
const HISTORY_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const toDateKey = (d: Date): string => d.toISOString().slice(0, 10);

interface TrafficPoint {
  date: string;
  visitors: number;
  sessions: number;
}

interface ClarityTotals {
  sessions: number;
  visitors: number;
  botSessions: number;
}

async function getRuntimeEnv(name: string): Promise<string | undefined> {
  const fromProcess = process.env[name];
  if (fromProcess && fromProcess.trim().length > 0) return fromProcess.trim();

  try {
    const { env } = await getCloudflareContext({ async: true });
    const val = (env as unknown as Record<string, unknown> | undefined)?.[name];
    if (typeof val === "string" && val.trim().length > 0) return val.trim();
  } catch {
    // Fallback to undefined when outside Worker context
  }

  return undefined;
}

function buildDateRange(days: number): string[] {
  const now = Date.now();
  const keys: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    keys.push(toDateKey(new Date(now - i * DAY_MS)));
  }
  return keys;
}

async function fetchCloudflareAnalytics(): Promise<TrafficPoint[] | null> {
  const zoneId = await getRuntimeEnv("CLOUDFLARE_ZONE_ID");
  const token = await getRuntimeEnv("CLOUDFLARE_ANALYTICS_TOKEN");

  if (!zoneId || !token) {
    return null;
  }

  if (!/^[a-f0-9]{32}$/i.test(zoneId)) {
    console.warn("Cloudflare Analytics skipped: CLOUDFLARE_ZONE_ID format is invalid");
    return null;
  }

  const dayKeys = buildDateRange(HISTORY_DAYS);
  const since = dayKeys[0];
  const until = dayKeys[dayKeys.length - 1];

  const query = `
    query {
      viewer {
        zones(filter: { zoneTag: "${zoneId}" }) {
          httpRequests1dGroups(
            limit: ${HISTORY_DAYS}
            filter: { date_geq: "${since}", date_leq: "${until}" }
            orderBy: [date_ASC]
          ) {
            dimensions { date }
            sum { pageViews requests }
            uniq { uniques }
          }
        }
      }
    }
  `;

  const res = await fetch(CLOUDFLARE_GRAPHQL_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query }),
    cache: "no-store",
  });

  if (!res.ok) {
    console.error("Cloudflare GraphQL Analytics failed:", res.status, await res.text());
    return null;
  }

  const json = (await res.json()) as {
    data?: {
      viewer?: {
        zones?: Array<{
          httpRequests1dGroups?: Array<{
            dimensions?: { date?: string };
            sum?: { pageViews?: number; requests?: number };
            uniq?: { uniques?: number };
          }>;
        }>;
      };
    };
    errors?: Array<{ message?: string }>;
  };

  if (json.errors?.length) {
    console.error("Cloudflare GraphQL errors:", json.errors.map((e) => e.message).join("; "));
    return null;
  }

  const groups = json.data?.viewer?.zones?.[0]?.httpRequests1dGroups || [];
  const byDate = new Map<string, TrafficPoint>();
  for (const row of groups) {
    const date = row.dimensions?.date;
    if (!date) continue;
    byDate.set(date, {
      date,
      visitors: Number(row.uniq?.uniques) || 0,
      sessions: Number(row.sum?.pageViews) || Number(row.sum?.requests) || 0,
    });
  }

  return dayKeys.map((date) => byDate.get(date) || { date, visitors: 0, sessions: 0 });
}

function extractTrafficTotals(payload: unknown): ClarityTotals {
  const totals: ClarityTotals = { sessions: 0, visitors: 0, botSessions: 0 };
  const metrics = Array.isArray(payload) ? payload : [];

  const traffic = metrics.find(
    (m) => typeof m?.metricName === "string" && m.metricName.toLowerCase() === "traffic"
  );

  for (const row of traffic?.information || []) {
    totals.sessions += Number(row.totalSessionCount) || 0;
    totals.visitors += Number(row.distinctUserCount) || 0;
    totals.botSessions += Number(row.totalBotSessionCount) || 0;
  }

  return totals;
}

async function syncClarityStats(db: AppDatabase): Promise<void> {
  const endpoint = await getRuntimeEnv("CLARITY_API_ENDPOINT");
  const token = await getRuntimeEnv("CLARITY_API_TOKEN");

  if (!endpoint || !token) {
    console.warn("Clarity sync skipped: CLARITY_API_ENDPOINT/CLARITY_API_TOKEN not configured");
    return;
  }

  const todayKey = toDateKey(new Date());
  const [existing] = await db
    .select()
    .from(clarityStats)
    .where(eq(clarityStats.date, todayKey))
    .limit(1);

  if (existing?.lastSyncedAt && Date.now() - existing.lastSyncedAt.getTime() < CLARITY_MIN_SYNC_INTERVAL_MS) {
    return;
  }

  const res = await fetch(`${endpoint}?numOfDays=1`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });

  if (!res.ok) {
    console.error("Clarity API request failed:", res.status, await res.text());
    return;
  }

  const payload = await res.json();
  const totals = extractTrafficTotals(payload);
  const now = new Date();

  await db
    .insert(clarityStats)
    .values({
      id: newId(),
      date: todayKey,
      sessions: totals.sessions,
      visitors: totals.visitors,
      botSessions: totals.botSessions,
      lastSyncedAt: now,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: clarityStats.date,
      set: {
        sessions: totals.sessions,
        visitors: totals.visitors,
        botSessions: totals.botSessions,
        lastSyncedAt: now,
        updatedAt: now,
      },
    });
}

function buildResponse(chart: TrafficPoint[], source: "cloudflare" | "clarity") {
  const today = chart[chart.length - 1] || { date: toDateKey(new Date()), visitors: 0, sessions: 0 };
  const yesterday = chart.length > 1 ? chart[chart.length - 2] : null;

  const changePercent = yesterday && yesterday.visitors > 0
    ? Number((((today.visitors - yesterday.visitors) / yesterday.visitors) * 100).toFixed(1))
    : null;

  return NextResponse.json(
    { success: true, source, today, changePercent, chart },
    { status: 200 }
  );
}

export const getVisitorStats = async (): Promise<NextResponse> => {
  try {
    // 1. Primary: Cloudflare GraphQL Analytics API (free 30-day history across all routes)
    try {
      const cfChart = await fetchCloudflareAnalytics();
      if (cfChart) {
        return buildResponse(cfChart, "cloudflare");
      }
    } catch (cfError) {
      console.error("Cloudflare Analytics failed, falling back to Clarity/D1:", cfError);
    }

    // 2. Fallback: Microsoft Clarity daily snapshots stored in D1
    const db = await dbConnect();

    try {
      await syncClarityStats(db);
    } catch (error) {
      console.error("Clarity sync failed, serving cached data:", error);
    }

    const since = toDateKey(new Date(Date.now() - (HISTORY_DAYS - 1) * DAY_MS));
    const rows = await db
      .select({
        date: clarityStats.date,
        sessions: clarityStats.sessions,
        visitors: clarityStats.visitors,
      })
      .from(clarityStats)
      .where(gte(clarityStats.date, since))
      .orderBy(asc(clarityStats.date));

    const chart = rows.map((r) => ({ date: r.date, visitors: r.visitors, sessions: r.sessions }));
    return buildResponse(chart, "clarity");
  } catch (error) {
    console.error("Visitor Stats API Error:", error);
    return NextResponse.json(
      { success: false, message: "Failed to fetch visitor stats" },
      { status: 500 }
    );
  }
};
