import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import mongoose from 'mongoose';
import { v2 as cloudinary } from 'cloudinary';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
const apiKey = process.env.CLOUDINARY_API_KEY;
const apiSecret = process.env.CLOUDINARY_API_SECRET;

console.log('--- Cloudinary Migration Pre-Check ---');
console.log('Cloud Name:', cloudName || 'MISSING');
console.log('API Key:', apiKey ? 'Present' : 'MISSING');
console.log('API Secret:', apiSecret ? 'Present' : 'MISSING');

if (!cloudName || !apiKey || !apiSecret) {
  console.error('\n❌ ERROR: Cloudinary configuration is incomplete!');
  console.error('Please ensure CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET are set.');
  process.exit(1);
}

cloudinary.config({
  cloud_name: cloudName,
  api_key: apiKey,
  api_secret: apiSecret,
  secure: true,
});

async function main() {
  // Test connection to Cloudinary first
  console.log('\nValidating Cloudinary credentials with ping...');
  try {
    const pingResult = await cloudinary.api.ping();
    console.log('✅ Cloudinary Ping Successful:', pingResult);
  } catch (err: any) {
    console.error('❌ Cloudinary Authentication Failed:', err.message);
    process.exit(1);
  }

  // Connect to MongoDB
  console.log('\nConnecting to MongoDB...');
  await mongoose.connect(process.env.MONGODB_URI!);
  const db = mongoose.connection.db!;
  console.log('✅ MongoDB connected');

  const manifestPath = path.resolve(process.cwd(), 'collected_images/manifest.json');
  if (!fs.existsSync(manifestPath)) {
    console.error('❌ collected_images/manifest.json not found!');
    process.exit(1);
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  console.log(`\nFound ${manifest.length} images to migrate to Cloudinary...\n`);

  let successCount = 0;
  let errorCount = 0;

  for (let i = 0; i < manifest.length; i++) {
    const item = manifest[i];
    const localFilePath = path.resolve(process.cwd(), item.localPath);

    if (!fs.existsSync(localFilePath)) {
      console.warn(`[${i + 1}/${manifest.length}] File missing locally: ${localFilePath}`);
      errorCount++;
      continue;
    }

    let folder = 'shagun_ratna/misc';
    if (item.entityType === 'Product') {
      folder = 'shagun_ratna/products';
    } else if (item.entityType === 'Review') {
      folder = 'shagun_ratna/reviews';
    } else if (item.entityType === 'Site') {
      folder = 'shagun_ratna/site';
    }

    try {
      console.log(`[${i + 1}/${manifest.length}] Uploading to Cloudinary: ${item.filename} (${item.sizeKB} KB)...`);
      
      const uploadResult = await cloudinary.uploader.upload(localFilePath, {
        folder,
        resource_type: 'auto',
        use_filename: true,
        unique_filename: false,
      });

      const newCloudinaryUrl = uploadResult.secure_url;
      item.cloudinaryUrl = newCloudinaryUrl;
      item.migrationStatus = 'Uploaded to Cloudinary';

      // Update in MongoDB
      if (item.entityType === 'Product' && item.details?.productId) {
        await db.collection('products').updateOne(
          { _id: new mongoose.Types.ObjectId(item.details.productId) },
          { $set: { imageUrl: newCloudinaryUrl } }
        );
        console.log(`   ↳ Updated DB Product "${item.details.productName}" -> ${newCloudinaryUrl}`);
      } else if (item.entityType === 'Review' && item.details?.reviewId) {
        await db.collection('reviews').updateOne(
          { _id: new mongoose.Types.ObjectId(item.details.reviewId) },
          { $set: { authorImage: newCloudinaryUrl } }
        );
        console.log(`   ↳ Updated DB Review "${item.details.reviewerName}" -> ${newCloudinaryUrl}`);
      }

      successCount++;
    } catch (err: any) {
      console.error(`❌ Failed to migrate ${item.filename}:`, err.message);
      item.migrationError = err.message;
      errorCount++;
    }
  }

  // Update manifest with new Cloudinary URLs
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

  console.log('\n--- Migration Finished ---');
  console.log(`✅ Successfully uploaded & updated: ${successCount}`);
  if (errorCount > 0) {
    console.log(`⚠️ Errors: ${errorCount}`);
  }

  await mongoose.disconnect();
}

main().catch(err => {
  console.error('Fatal error during migration:', err);
  process.exit(1);
});
