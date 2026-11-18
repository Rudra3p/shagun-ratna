import dotenv from 'dotenv';
import path from 'path';
import mongoose from 'mongoose';
import { S3Client, ListObjectsV2Command } from '@aws-sdk/client-s3';
import fs from 'fs';

// Load .env.local first, then .env
dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

console.log('MongoDB URI present:', !!process.env.MONGODB_URI);
console.log('R2 Endpoint:', process.env.R2_ENDPOINT);
console.log('R2 Bucket:', process.env.R2_BUCKET_NAME);
console.log('R2 Public Domain:', process.env.R2_PUBLIC_DOMAIN);

// Initialize S3 / R2 client
const s3Client = new S3Client({
  region: 'auto',
  endpoint: process.env.R2_ENDPOINT,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '',
  },
});

async function main() {
  const report = {
    generatedAt: new Date().toISOString(),
    r2: {
      bucket: process.env.R2_BUCKET_NAME,
      publicDomain: process.env.R2_PUBLIC_DOMAIN,
      totalObjects: 0,
      totalSizeBytes: 0,
      totalSizeMB: "0",
      objects: [] as any[],
      error: null as any,
    },
    mongodb: {
      connected: false,
      collections: {} as Record<string, any>,
      summary: {
        productsWithImages: 0,
        siteImages: 0,
        reviewsWithImages: 0,
        totalDbImages: 0,
      },
      error: null as any,
    },
    crossReference: {
      matchedInR2AndDb: [] as any[],
      inR2NotInDb: [] as any[],
      inDbNotInR2: [] as any[],
    }
  };

  // 1. Fetch from R2
  try {
    console.log('\n--- Fetching R2 Objects ---');
    let isTruncated = true;
    let continuationToken: string | undefined = undefined;
    let allObjects: any[] = [];

    while (isTruncated) {
      const command: any = new ListObjectsV2Command({
        Bucket: process.env.R2_BUCKET_NAME,
        ContinuationToken: continuationToken,
      });
      const response: any = await s3Client.send(command);
      const contents = response.Contents || [];
      allObjects.push(...contents);

      isTruncated = response.IsTruncated || false;
      continuationToken = response.NextContinuationToken;
    }

    report.r2.totalObjects = allObjects.length;
    let totalSize = 0;
    report.r2.objects = allObjects.map(obj => {
      totalSize += obj.Size || 0;
      const key = obj.Key;
      const publicUrl = process.env.R2_PUBLIC_DOMAIN ? `${process.env.R2_PUBLIC_DOMAIN.replace(/\/$/, '')}/${key}` : null;
      return {
        key,
        size: obj.Size,
        sizeKB: ((obj.Size || 0) / 1024).toFixed(2),
        lastModified: obj.LastModified,
        storageClass: obj.StorageClass,
        publicUrl,
      };
    });
    report.r2.totalSizeBytes = totalSize;
    report.r2.totalSizeMB = (totalSize / (1024 * 1024)).toFixed(2);
    console.log(`Found ${allObjects.length} objects in R2 (${report.r2.totalSizeMB} MB)`);
  } catch (err: any) {
    console.error('Error fetching R2 objects:', err.message);
    report.r2.error = err.message;
  }

  // 2. Fetch from MongoDB
  try {
    console.log('\n--- Connecting to MongoDB ---');
    if (!process.env.MONGODB_URI) {
      throw new Error('MONGODB_URI is not defined in env');
    }
    await mongoose.connect(process.env.MONGODB_URI);
    report.mongodb.connected = true;
    console.log('MongoDB connected successfully');

    const db = mongoose.connection.db!;
    const collectionsList = await db.listCollections().toArray();
    console.log('Collections in DB:', collectionsList.map(c => c.name));

    // Products
    if (collectionsList.some(c => c.name === 'products')) {
      const products = await db.collection('products').find({}).toArray();
      report.mongodb.collections.products = products.map(p => ({
        id: p._id.toString(),
        name: p.productName,
        category: p.category,
        price: p.price,
        imageUrl: p.imageUrl,
        pricingMode: p.pricingMode,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      }));
      report.mongodb.summary.productsWithImages = products.filter(p => !!p.imageUrl).length;
      console.log(`Found ${products.length} products in DB`);
    }

    // Site Images
    if (collectionsList.some(c => c.name === 'siteimages')) {
      const siteImages = await db.collection('siteimages').find({}).toArray();
      report.mongodb.collections.siteImages = siteImages.map(img => ({
        id: img._id.toString(),
        key: img.key,
        imageUrl: img.imageUrl,
        mediaType: img.mediaType,
        createdAt: img.createdAt,
        updatedAt: img.updatedAt,
      }));
      report.mongodb.summary.siteImages = siteImages.length;
      console.log(`Found ${siteImages.length} site images in DB`);
    }

    // Reviews
    if (collectionsList.some(c => c.name === 'reviews')) {
      const reviews = await db.collection('reviews').find({}).toArray();
      const reviewsWithImg = reviews.filter(r => !!r.authorImage);
      report.mongodb.collections.reviews = reviewsWithImg.map(r => ({
        id: r._id.toString(),
        name: r.name,
        rating: r.rating,
        authorImage: r.authorImage,
        product: r.product,
        reviewDate: r.reviewDate,
      }));
      report.mongodb.summary.reviewsWithImages = reviewsWithImg.length;
      console.log(`Found ${reviews.length} reviews (${reviewsWithImg.length} with photos) in DB`);
    }

    report.mongodb.summary.totalDbImages = 
      report.mongodb.summary.productsWithImages + 
      report.mongodb.summary.siteImages + 
      report.mongodb.summary.reviewsWithImages;

    // Cross-reference R2 objects with DB
    const dbImageUrls = new Set<string>();
    const dbImageSources: Record<string, string[]> = {};

    const registerUrl = (url: string, source: string) => {
      if (!url) return;
      dbImageUrls.add(url);
      if (!dbImageSources[url]) dbImageSources[url] = [];
      dbImageSources[url].push(source);
    };

    (report.mongodb.collections.products || []).forEach((p: any) => registerUrl(p.imageUrl, `Product: ${p.name} (${p.id})`));
    (report.mongodb.collections.siteImages || []).forEach((s: any) => registerUrl(s.imageUrl, `SiteImage slot: ${s.key}`));
    (report.mongodb.collections.reviews || []).forEach((r: any) => registerUrl(r.authorImage, `Reviewer: ${r.name}`));

    const r2Keys = new Set(report.r2.objects.map(o => o.key));

    report.r2.objects.forEach(r2Obj => {
      const key = r2Obj.key;
      // Check if any DB URL contains this key
      let matchedSources: string[] = [];
      for (const [url, sources] of Object.entries(dbImageSources)) {
        if (url.includes(key)) {
          matchedSources.push(...sources);
        }
      }

      if (matchedSources.length > 0) {
        report.crossReference.matchedInR2AndDb.push({
          key,
          r2Url: r2Obj.publicUrl,
          sizeKB: r2Obj.sizeKB,
          lastModified: r2Obj.lastModified,
          usedIn: matchedSources,
        });
      } else {
        report.crossReference.inR2NotInDb.push({
          key,
          r2Url: r2Obj.publicUrl,
          sizeKB: r2Obj.sizeKB,
          lastModified: r2Obj.lastModified,
        });
      }
    });

    for (const [url, sources] of Object.entries(dbImageSources)) {
      const matchesR2 = report.r2.objects.some(o => url.includes(o.key));
      if (!matchesR2) {
        report.crossReference.inDbNotInR2.push({
          url,
          usedIn: sources,
          isExternal: !url.includes('r2.dev') && !url.includes('cloudflarestorage'),
        });
      }
    }

    await mongoose.disconnect();
  } catch (err: any) {
    console.error('Error fetching MongoDB data:', err.message);
    report.mongodb.error = err.message;
  }

  // Save JSON report in project root or scripts
  const outputPath = path.resolve(process.cwd(), 'scripts/images_inventory.json');
  fs.writeFileSync(outputPath, JSON.stringify(report, null, 2));
  console.log(`\nInventory successfully written to ${outputPath}`);
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
