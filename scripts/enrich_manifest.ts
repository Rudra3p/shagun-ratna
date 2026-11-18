import dotenv from 'dotenv';
import path from 'path';
import mongoose from 'mongoose';
import fs from 'fs';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

async function enrich() {
  await mongoose.connect(process.env.MONGODB_URI!);
  const db = mongoose.connection.db!;

  const products = await db.collection('products').find({}).toArray();
  const reviews = await db.collection('reviews').find({}).toArray();

  const manifestPath = path.resolve(process.cwd(), 'collected_images/manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  for (const item of manifest) {
    const key = item.key;

    // Check if matches product
    const prod = products.find(p => p.imageUrl && p.imageUrl.includes(key));
    if (prod) {
      item.entityType = 'Product';
      item.associatedEntity = `Product: ${prod.productName}`;
      item.details = {
        productId: prod._id.toString(),
        productName: prod.productName,
        category: prod.category,
        price: prod.price,
        purity: prod.purity || null,
        metal: prod.metal || null,
        metalWeight: prod.metalWeight ?? null,
        labourCost: prod.labourCost ?? null,
        pricingMode: prod.pricingMode || 'manual',
        description: prod.description || '',
        discount: prod.discount ?? 0,
        offerPrice: prod.offerPrice ?? 0,
        createdAt: prod.createdAt,
        updatedAt: prod.updatedAt,
      };
    }

    // Check if matches review
    const rev = reviews.find(r => r.authorImage && r.authorImage.includes(key));
    if (rev) {
      item.entityType = 'Review';
      item.associatedEntity = `Reviewer: ${rev.name}`;
      item.details = {
        reviewId: rev._id.toString(),
        reviewerName: rev.name,
        rating: rev.rating,
        reviewText: rev.text || '',
        reviewDate: rev.reviewDate || rev.createdAt,
        reviewUrl: rev.reviewUrl || '',
        sourceReviewId: rev.sourceReviewId || '',
        product: rev.product,
      };
    }
  }

  // Save enriched JSON
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

  // Save enriched CSV
  const csvRows = [
    'Index,Key,Filename,LocalPath,SizeKB,LastModified,EntityType,AssociatedName,CategoryOrRating,Price,PublicUrl',
    ...manifest.map((m: any) => {
      const name = (m.details?.productName || m.details?.reviewerName || 'Unlinked').replace(/"/g, '""');
      const catOrRating = (
        Array.isArray(m.details?.category) 
          ? m.details.category.join('; ') 
          : (m.details?.category || (m.details?.rating ? `${m.details.rating} Stars` : 'N/A'))
      ).replace(/"/g, '""');
      const price = m.details?.price ? `₹${m.details.price}` : 'N/A';
      return `"${m.index}","${m.key}","${m.filename}","${m.localPath}","${m.sizeKB}","${m.lastModified}","${m.entityType}","${name}","${catOrRating}","${price}","${m.publicUrl}"`;
    })
  ];
  fs.writeFileSync(path.resolve(process.cwd(), 'collected_images/manifest.csv'), csvRows.join('\n'));

  // Save updated README.md
  const readmeContent = [
    `# Shagun Ratna — Media Assets & Database Records`,
    ``,
    `> **Generated**: ${new Date().toLocaleString()}`,
    `> **Total R2 Bucket Objects Downloaded**: ${manifest.length}`,
    `> **Total Linked to Database**: ${manifest.filter((m: any) => m.entityType !== 'Unlinked').length}`,
    ``,
    `---`,
    ``,
    `## 1. Product Images in Catalog (${manifest.filter((m: any) => m.entityType === 'Product').length} Products)`,
    ``,
    `| # | Product Name | Category | Purity / Metal | Price | Local Path | Size (KB) | Description |`,
    `|---|---|---|---|---|---|---|---|`,
    ...manifest.filter((m: any) => m.entityType === 'Product').map((m: any) => {
      const p = m.details;
      const cat = Array.isArray(p.category) ? p.category.join(', ') : p.category;
      const metalInfo = [p.purity, p.metal].filter(Boolean).join(' ') || 'N/A';
      const cleanDesc = (p.description || '').replace(/\n/g, ' ').slice(0, 60) + '...';
      return `| ${m.index} | **${p.productName}** | ${cat} | ${metalInfo} | ₹${p.price?.toLocaleString('en-IN')} | \`${m.localPath}\` | ${m.sizeKB} KB | ${cleanDesc} |`;
    }),
    ``,
    `---`,
    ``,
    `## 2. Customer Reviews & Google Photos (${manifest.filter((m: any) => m.entityType === 'Review').length} Reviews)`,
    ``,
    `| # | Reviewer Name | Rating | Date | Local Path | Size (KB) | Review Excerpt |`,
    `|---|---|---|---|---|---|---|`,
    ...manifest.filter((m: any) => m.entityType === 'Review').map((m: any) => {
      const r = m.details;
      const d = r.reviewDate ? new Date(r.reviewDate).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : 'N/A';
      const cleanQuote = (r.reviewText || '').replace(/\n/g, ' ').slice(0, 70) + '...';
      return `| ${m.index} | **${r.reviewerName}** | ★ ${r.rating}/5 | ${d} | \`${m.localPath}\` | ${m.sizeKB} KB | "${cleanQuote}" |`;
    }),
    ``,
    `---`,
    ``,
    `## 3. Unlinked / Historical R2 Uploads (${manifest.filter((m: any) => m.entityType === 'Unlinked').length} Files)`,
    `*These files exist in Cloudflare R2 but are not actively assigned to a product or review in the database.*`,
    ``,
    `| # | R2 Key | Size (KB) | Last Modified | Local Path | Public R2 URL |`,
    `|---|---|---|---|---|---|`,
    ...manifest.filter((m: any) => m.entityType === 'Unlinked').map((m: any) => 
      `| ${m.index} | \`${m.key}\` | ${m.sizeKB} KB | ${m.lastModified ? m.lastModified.substring(0, 10) : 'N/A'} | \`${m.localPath}\` | [View File](${m.publicUrl}) |`
    ),
    ``,
  ].join('\n');

  fs.writeFileSync(path.resolve(process.cwd(), 'collected_images/README.md'), readmeContent);

  console.log('Manifest enriched with full database attributes successfully!');
  await mongoose.disconnect();
}

enrich().catch(console.error);
