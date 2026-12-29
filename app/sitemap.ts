import type { MetadataRoute } from "next";
import dbConnect from "@/db/db";
import { products as productsTable } from "@/db/schema";

export const dynamic = "force-dynamic";

const BASE_URL = "https://shagunratna.com";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const db = await dbConnect();
  const rows = await db
    .select({ id: productsTable.id, updatedAt: productsTable.updatedAt })
    .from(productsTable);

  const productEntries: MetadataRoute.Sitemap = rows.map((product) => ({
    url: `${BASE_URL}/collection/${product.id}`,
    lastModified: product.updatedAt,
    changeFrequency: "weekly",
    priority: 0.8,
  }));

  const staticEntries: MetadataRoute.Sitemap = [
    { url: BASE_URL, changeFrequency: "weekly", priority: 1.0 },
    { url: `${BASE_URL}/collection`, changeFrequency: "daily", priority: 0.9 },
    { url: `${BASE_URL}/about`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${BASE_URL}/contact`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${BASE_URL}/reviews`, changeFrequency: "weekly", priority: 0.7 },
  ];

  return [...staticEntries, ...productEntries];
}
