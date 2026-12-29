import { NextResponse } from "next/server";
import dbConnect from "@/db/db";
import {
  getProducts,
  addProduct,
  searchProducts,
  updateProduct,
  deleteProduct,
  syncFeaturedProducts
} from "@/controllers/productController";
import { generateUploadSignature } from "@/lib/cloudinaryService";

const ensureDB = async () => await dbConnect();

// 1. GET ROUTE: Handles default catalog loading AND active query string searches
export async function GET(req: Request) { 
  await ensureDB();
  
  const url = new URL(req.url);
  const searchParam = url.searchParams.get("search");

  // 🧠 FIX: If the URL string contains a '?search=' parameter, pipe the request to searchProducts!
  if (searchParam !== null) {
    return await searchProducts(req);
  }

  // Otherwise, fallback to the standard paginated catalog view
  const page = parseInt(url.searchParams.get("page") || "1");
  const limit = parseInt(url.searchParams.get("limit") || "10");
  return await getProducts(null, 0, page, 0, limit);
}

// 2. POST ROUTE: Handles R2 image uploading operations and data asset insertions
export async function POST(req: Request) {
  // Read and parse the request stream once here at the entrypoint
  const body = await req.json();

  // Handle Signed Cloudinary Upload Signature Requests
  if (body.action === 'get-upload-url') {
    const folder = body.folder || 'shagun_ratna/products';
    const signatureData = await generateUploadSignature(folder);
    return NextResponse.json(signatureData);
  }

  // Ensure database initialization for downstream operations
  await ensureDB();
  
  // Handle Add Product Entry Tasks (Cleaned up the old dead POST search check)
  return await addProduct(new Request(req.url, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: req.headers
  }));
}

// 3. PUT ROUTE: Handles inventory updates, or (with no ?id=) syncing the homepage grid selection
export async function PUT(req: Request) {
  await ensureDB();

  const url = new URL(req.url);
  if (!url.searchParams.get("id")) {
    return await syncFeaturedProducts(req);
  }

  return await updateProduct(req);
}

// 4. DELETE ROUTE: Handles inventory entry deletions
export async function DELETE(req: Request) { 
  await ensureDB();
  return await deleteProduct(req); 
}