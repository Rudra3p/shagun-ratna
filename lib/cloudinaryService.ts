// Edge-native Cloudinary REST API integration (zero Node SDK dependencies).
// Uses Web Crypto SHA-1 (`crypto.subtle.digest`) and standard `fetch()`.

const textEncoder = new TextEncoder();

function getCloudinaryConfig() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error(
      "Cloudinary environment variables (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET) are required"
    );
  }

  return { cloudName, apiKey, apiSecret };
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Computes a Cloudinary REST API SHA-1 signature using Web Crypto (`crypto.subtle`).
 * Parameters are sorted alphabetically, joined with `&`, suffixed with `apiSecret`,
 * and hashed with SHA-1 as lowercase hex.
 */
export async function signCloudinaryParams(
  params: Record<string, string | number>,
  apiSecret: string
): Promise<string> {
  const serialized = Object.keys(params)
    .sort()
    .filter((key) => params[key] !== undefined && params[key] !== "")
    .map((key) => `${key}=${params[key]}`)
    .join("&");

  const digest = await crypto.subtle.digest(
    "SHA-1",
    textEncoder.encode(`${serialized}${apiSecret}`)
  );

  return bytesToHex(new Uint8Array(digest));
}

/**
 * Generates a signed signature for secure, direct client-to-Cloudinary upload.
 * Avoids passing media files through the Worker server memory.
 */
export async function generateUploadSignature(folder: string = "shagun_ratna/products") {
  const { cloudName, apiKey, apiSecret } = getCloudinaryConfig();
  const timestamp = Math.round(Date.now() / 1000);
  const signature = await signCloudinaryParams({ folder, timestamp }, apiSecret);

  return {
    signature,
    timestamp,
    folder,
    apiKey,
    cloudName,
    uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/auto/upload`,
  };
}

/**
 * Extracts the Cloudinary `public_id` and `resource_type` from a `res.cloudinary.com` URL.
 */
export function parseCloudinaryUrl(
  url: string
): { publicId: string; resourceType: "image" | "video" | "raw" } | null {
  if (!url || !url.includes("res.cloudinary.com")) return null;
  const resourceType: "image" | "video" | "raw" = url.includes("/video/upload/")
    ? "video"
    : url.includes("/raw/upload/")
      ? "raw"
      : "image";
  const match = url.match(/\/upload\/(?:v\d+\/)?(.+?)(?:\.[^.]+)?$/);
  if (!match?.[1]) return null;
  return { publicId: match[1], resourceType };
}

/**
 * Deletes an asset from Cloudinary via the signed REST `destroy` endpoint.
 */
export async function deleteAsset(
  publicId: string,
  resourceType: "image" | "video" | "raw" = "image"
): Promise<{ result?: string; [key: string]: unknown }> {
  const { cloudName, apiKey, apiSecret } = getCloudinaryConfig();
  const timestamp = Math.round(Date.now() / 1000);
  const signature = await signCloudinaryParams({ public_id: publicId, timestamp }, apiSecret);

  const formData = new FormData();
  formData.append("public_id", publicId);
  formData.append("api_key", apiKey);
  formData.append("timestamp", String(timestamp));
  formData.append("signature", signature);

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/destroy`,
    {
      method: "POST",
      body: formData,
    }
  );

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Cloudinary destroy failed (${response.status}): ${text}`);
  }

  return (await response.json()) as { result?: string; [key: string]: unknown };
}

/**
 * Uploads an in-memory buffer (e.g. from Google Reviews avatar fetch) directly
 * to Cloudinary using signed REST `fetch()`.
 */
export async function uploadBuffer(
  buffer: Uint8Array | ArrayBuffer,
  folder: string = "shagun_ratna/reviews",
  filename?: string
): Promise<string> {
  const { cloudName, apiKey, apiSecret } = getCloudinaryConfig();
  const timestamp = Math.round(Date.now() / 1000);

  const paramsToSign: Record<string, string | number> = {
    folder,
    timestamp,
  };
  let publicId: string | undefined;
  if (filename) {
    publicId = filename.replace(/\.[^/.]+$/, "");
    paramsToSign.public_id = publicId;
  }

  const signature = await signCloudinaryParams(paramsToSign, apiSecret);

  const bytes = buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : new Uint8Array(buffer);
  const blob = new Blob([bytes.buffer]);

  const formData = new FormData();
  formData.append("file", blob, filename || "upload");
  formData.append("api_key", apiKey);
  formData.append("timestamp", String(timestamp));
  formData.append("signature", signature);
  formData.append("folder", folder);
  if (publicId) {
    formData.append("public_id", publicId);
  }

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${cloudName}/auto/upload`,
    {
      method: "POST",
      body: formData,
    }
  );

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`Cloudinary upload failed (${response.status}): ${errText}`);
  }

  const result = (await response.json()) as { secure_url?: string };
  if (!result?.secure_url) {
    throw new Error("No secure_url returned by Cloudinary");
  }
  return result.secure_url;
}
