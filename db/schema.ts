import { sqliteTable, text, integer, real, index } from "drizzle-orm/sqlite-core";

// ==========================================
// 1. ADMINS
// ==========================================
export const admins = sqliteTable("admins", {
  id: text("id").primaryKey(),
  username: text("username").notNull().unique(),
  email: text("email").notNull().unique(),
  password: text("password").notNull(),
  mobile: integer("mobile").notNull(),
  loginAttempts: integer("login_attempts").notNull().default(0),
  lockUntil: integer("lock_until", { mode: "timestamp_ms" }),
  lastOtpSentAt: integer("last_otp_sent_at", { mode: "timestamp_ms" }),
  refreshToken: text("refresh_token"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

// ==========================================
// 2. OTPS (5-minute TTL enforced in queries)
// ==========================================
export const otps = sqliteTable(
  "otps",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    code: text("code").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("otps_email_idx").on(table.email)]
);

// ==========================================
// 3. PRODUCTS
// ==========================================
export const products = sqliteTable(
  "products",
  {
    id: text("id").primaryKey(),
    productName: text("product_name").notNull(),
    price: real("price").notNull(),
    category: text("category", { mode: "json" }).$type<string[]>().notNull(),
    purity: text("purity"),
    description: text("description").notNull(),
    discount: real("discount").notNull().default(0),
    offerPrice: real("offer_price").notNull().default(0),
    offertime: integer("offertime", { mode: "timestamp_ms" }),
    imageUrl: text("image_url").notNull(),
    featured: integer("featured", { mode: "boolean" }).notNull().default(false),
    pricingMode: text("pricing_mode").$type<"manual" | "formula">().notNull().default("manual"),
    metal: text("metal").$type<"Gold" | "Silver" | "Platinum" | "">().notNull().default(""),
    metalWeight: real("metal_weight").notNull().default(0),
    labourCost: real("labour_cost").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("products_created_at_idx").on(table.createdAt),
    index("products_featured_idx").on(table.featured),
    index("products_pricing_metal_idx").on(table.pricingMode, table.metal),
  ]
);

// ==========================================
// 4. SEARCH INDEX (Dual-write companion to products)
// ==========================================
export const searchIndex = sqliteTable(
  "search_index",
  {
    id: text("id").primaryKey(),
    keyword: text("keyword").notNull(),
    category: text("category", { mode: "json" }).$type<string[]>().notNull(),
    productRefId: text("product_ref_id")
      .notNull()
      .unique()
      .references(() => products.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("search_index_keyword_idx").on(table.keyword)]
);

// ==========================================
// 5. METAL RATES (singleton row: singleton = 'current')
// ==========================================
export const metalRates = sqliteTable("metal_rates", {
  id: text("id").primaryKey(),
  singleton: text("singleton").notNull().unique().default("current"),
  goldRatePerGram: real("gold_rate_per_gram").notNull().default(0),
  silverRatePerGram: real("silver_rate_per_gram").notNull().default(0),
  platinumRatePerGram: real("platinum_rate_per_gram").notNull().default(0),
  source: text("source").default("goldapi"),
  updatedBy: text("updated_by"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

// ==========================================
// 6. REVIEWS
// ==========================================
export const reviews = sqliteTable(
  "reviews",
  {
    id: text("id").primaryKey(),
    userId: text("user_id"),
    name: text("name").notNull(),
    product: text("product").notNull(),
    text: text("text").notNull(),
    rating: real("rating").notNull(),
    approved: integer("approved", { mode: "boolean" }).notNull().default(false),
    featured: integer("featured", { mode: "boolean" }).notNull().default(false),
    sourceReviewId: text("source_review_id").unique(),
    authorImage: text("author_image"),
    authorUrl: text("author_url"),
    reviewDate: integer("review_date", { mode: "timestamp_ms" }),
    reviewUrl: text("review_url"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("reviews_approved_idx").on(table.approved),
    index("reviews_featured_idx").on(table.featured),
    index("reviews_created_at_idx").on(table.createdAt),
  ]
);

// ==========================================
// 7. SHOWCASES (Homepage Featured Collections / Folders)
// ==========================================
export const showcases = sqliteTable(
  "showcases",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    gender: text("gender").notNull().default("All"),
    minAge: integer("min_age").notNull().default(18),
    maxAge: integer("max_age").notNull().default(60),
    homepageZone: text("homepage_zone").notNull().default("None"),
    description: text("description"),
    productIds: text("product_ids", { mode: "json" }).$type<string[]>().notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("showcases_homepage_zone_idx").on(table.homepageZone)]
);

// ==========================================
// 8. SITE CONTENT (CMS Copy Overrides)
// ==========================================
export const siteContents = sqliteTable("site_contents", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  value: text("value").notNull(),
  page: text("page"),
  section: text("section"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

// ==========================================
// 9. SITE IMAGES (CMS Media Slot Overrides)
// ==========================================
export const siteImages = sqliteTable("site_images", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  imageUrl: text("image_url").notNull(),
  mediaType: text("media_type").$type<"image" | "video">().notNull().default("image"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

// ==========================================
// 10. INQUIRIES
// ==========================================
export const inquiries = sqliteTable(
  "inquiries",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    phone: text("phone").notNull(),
    productName: text("product_name").notNull(),
    customizationNotes: text("customization_notes").notNull().default(""),
    status: text("status").$type<"pending" | "done">().notNull().default("pending"),
    ip: text("ip").notNull().default("unknown"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("inquiries_status_idx").on(table.status),
    index("inquiries_ip_created_idx").on(table.ip, table.createdAt),
  ]
);

// ==========================================
// 11. CLARITY STATS
// ==========================================
export const clarityStats = sqliteTable("clarity_stats", {
  id: text("id").primaryKey(),
  date: text("date").notNull().unique(),
  sessions: integer("sessions").notNull().default(0),
  visitors: integer("visitors").notNull().default(0),
  botSessions: integer("bot_sessions").notNull().default(0),
  lastSyncedAt: integer("last_synced_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

// ==========================================
// 12. VISIT LOGS
// ==========================================
export const visitLogs = sqliteTable("visit_logs", {
  id: text("id").primaryKey(),
  date: text("date").notNull().unique(),
  count: integer("count").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});
