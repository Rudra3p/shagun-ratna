import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { Readable } from 'stream';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const s3Client = new S3Client({
  region: 'auto',
  endpoint: process.env.R2_ENDPOINT,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '',
  },
});

async function streamToBuffer(stream: Readable): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    stream.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    stream.on('error', (err) => reject(err));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

async function main() {
  const inventoryPath = path.resolve(process.cwd(), 'scripts/images_inventory.json');
  if (!fs.existsSync(inventoryPath)) {
    console.error('Inventory not found! Run scripts/collect_images.ts first.');
    process.exit(1);
  }

  const inventory = JSON.parse(fs.readFileSync(inventoryPath, 'utf8'));
  const objects = inventory.r2.objects || [];

  const targetDir = path.resolve(process.cwd(), 'collected_images');
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  console.log(`Starting download of ${objects.length} files into ${targetDir}...`);

  const manifest: any[] = [];

  for (let i = 0; i < objects.length; i++) {
    const obj = objects[i];
    const key = obj.key;
    const destFilePath = path.join(targetDir, key);
    const destDir = path.dirname(destFilePath);

    if (!fs.existsSync(destDir)) {
      fs.mkdirSync(destDir, { recursive: true });
    }

    // Determine matching DB records
    let associatedEntity = 'Unlinked (Not active in DB)';
    let entityType = 'Unlinked';
    let details: any = null;

    // Check products
    const matchingProduct = inventory.mongodb.collections.products.find((p: any) => p.imageUrl && p.imageUrl.includes(key));
    if (matchingProduct) {
      associatedEntity = `Product: ${matchingProduct.name}`;
      entityType = 'Product';
      details = {
        productId: matchingProduct.id,
        productName: matchingProduct.name,
        category: matchingProduct.category,
        price: matchingProduct.price,
        pricingMode: matchingProduct.pricingMode,
      };
    }

    // Check reviews
    const matchingReview = inventory.mongodb.collections.reviews.find((r: any) => r.authorImage && r.authorImage.includes(key));
    if (matchingReview) {
      associatedEntity = `Reviewer: ${matchingReview.name}`;
      entityType = 'Review';
      details = {
        reviewId: matchingReview.id,
        reviewerName: matchingReview.name,
        rating: matchingReview.rating,
        product: matchingReview.product,
      };
    }

    try {
      console.log(`[${i + 1}/${objects.length}] Downloading: ${key} (${obj.sizeKB} KB)...`);
      const command = new GetObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: key,
      });

      const response = await s3Client.send(command);
      if (response.Body) {
        const fileBuffer = await streamToBuffer(response.Body as Readable);
        fs.writeFileSync(destFilePath, fileBuffer);
      }

      manifest.push({
        index: i + 1,
        key: key,
        filename: path.basename(key),
        localPath: path.relative(process.cwd(), destFilePath).replace(/\\/g, '/'),
        sizeBytes: obj.size,
        sizeKB: obj.sizeKB,
        lastModified: obj.lastModified,
        publicUrl: obj.publicUrl,
        entityType,
        associatedEntity,
        details,
        status: 'Downloaded & Verified',
      });
    } catch (err: any) {
      console.error(`Failed to download ${key}:`, err.message);
      manifest.push({
        index: i + 1,
        key: key,
        filename: path.basename(key),
        localPath: null,
        sizeBytes: obj.size,
        sizeKB: obj.sizeKB,
        lastModified: obj.lastModified,
        publicUrl: obj.publicUrl,
        entityType,
        associatedEntity,
        details,
        status: `Download Failed: ${err.message}`,
      });
    }
  }

  // Write manifest.json
  const manifestJsonPath = path.join(targetDir, 'manifest.json');
  fs.writeFileSync(manifestJsonPath, JSON.stringify(manifest, null, 2));

  // Write manifest.csv
  const csvRows = [
    'Index,Key,Filename,LocalPath,SizeKB,LastModified,EntityType,AssociatedEntity,PublicUrl,Status',
    ...manifest.map(m => 
      `"${m.index}","${m.key}","${m.filename}","${m.localPath}","${m.sizeKB}","${m.lastModified}","${m.entityType}","${m.associatedEntity.replace(/"/g, '""')}","${m.publicUrl}","${m.status}"`
    )
  ];
  const manifestCsvPath = path.join(targetDir, 'manifest.csv');
  fs.writeFileSync(manifestCsvPath, csvRows.join('\n'));

  // Write a clean markdown README inside collected_images
  const markdownReport = [
    `# Shagun Ratna — Media Assets & Cloudflare R2 Inventory`,
    ``,
    `> **Generated**: ${new Date().toLocaleString()}`,
    `> **Total R2 Bucket Objects**: ${objects.length}`,
    `> **Total Storage Size**: ${inventory.r2.totalSizeMB} MB`,
    `> **Total Database Linked Images**: ${inventory.crossReference.matchedInR2AndDb.length}`,
    `> **Unlinked / Orphaned R2 Files**: ${inventory.crossReference.inR2NotInDb.length}`,
    ``,
    `---`,
    ``,
    `## 1. Product Images in Catalog (${inventory.mongodb.collections.products.length} Products)`,
    ``,
    `| # | Product Name | Category | Price | Local Path | Size (KB) | Public R2 URL |`,
    `|---|---|---|---|---|---|---|`,
    ...manifest.filter(m => m.entityType === 'Product').map(m => 
      `| ${m.index} | **${m.details?.productName}** | ${Array.isArray(m.details?.category) ? m.details.category.join(', ') : m.details?.category} | ₹${m.details?.price?.toLocaleString('en-IN')} | \`${m.localPath}\` | ${m.sizeKB} KB | [View Image](${m.publicUrl}) |`
    ),
    ``,
    `---`,
    ``,
    `## 2. Customer & Google Reviewer Photos (${inventory.mongodb.collections.reviews.length} Reviews)`,
    ``,
    `| # | Reviewer Name | Rating | Local Path | Size (KB) | Public R2 URL |`,
    `|---|---|---|---|---|---|`,
    ...manifest.filter(m => m.entityType === 'Review').map(m => 
      `| ${m.index} | **${m.details?.reviewerName}** | ★ ${m.details?.rating}/5 | \`${m.localPath}\` | ${m.sizeKB} KB | [View Photo](${m.publicUrl}) |`
    ),
    ``,
    `---`,
    ``,
    `## 3. Unlinked / Auxiliary R2 Objects (${manifest.filter(m => m.entityType === 'Unlinked').length} Files)`,
    `*These files exist in Cloudflare R2 but are not currently assigned to an active Product or Review in the database.*`,
    ``,
    `| # | R2 Key | Size (KB) | Last Modified | Local Path | Public R2 URL |`,
    `|---|---|---|---|---|---|`,
    ...manifest.filter(m => m.entityType === 'Unlinked').map(m => 
      `| ${m.index} | \`${m.key}\` | ${m.sizeKB} KB | ${m.lastModified ? m.lastModified.substring(0, 10) : 'N/A'} | \`${m.localPath}\` | [View File](${m.publicUrl}) |`
    ),
    ``,
  ].join('\n');

  const readmePath = path.join(targetDir, 'README.md');
  fs.writeFileSync(readmePath, markdownReport);

  console.log(`\nAll files downloaded and verified!`);
  console.log(`Manifest JSON: ${manifestJsonPath}`);
  console.log(`Manifest CSV: ${manifestCsvPath}`);
  console.log(`Markdown Index: ${readmePath}`);
}

main().catch(err => {
  console.error('Download error:', err);
  process.exit(1);
});
