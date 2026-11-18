import cloudinary from './cloudinary';

/**
 * Generates a signed signature for secure, direct client-to-Cloudinary upload.
 * Avoids passing media files through the Next.js server memory.
 */
export function generateUploadSignature(folder: string = 'shagun_ratna/products') {
  const timestamp = Math.round(new Date().getTime() / 1000);
  const params: Record<string, any> = {
    folder,
    timestamp,
  };

  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!apiSecret) {
    throw new Error('CLOUDINARY_API_SECRET is missing from environment');
  }

  const signature = cloudinary.utils.api_sign_request(params, apiSecret);

  return {
    signature,
    timestamp,
    folder,
    apiKey: process.env.CLOUDINARY_API_KEY,
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    uploadUrl: `https://api.cloudinary.com/v1_1/${process.env.CLOUDINARY_CLOUD_NAME}/auto/upload`,
  };
}

/**
 * Uploads an in-memory buffer (e.g. from Google Reviews avatar fetch) directly to Cloudinary.
 */
export async function uploadBuffer(
  buffer: Buffer,
  folder: string = 'shagun_ratna/reviews',
  filename?: string
): Promise<string> {
  return new Promise((resolve, reject) => {
    const uploadOptions: Record<string, any> = {
      folder,
      resource_type: 'auto',
    };
    if (filename) {
      uploadOptions.public_id = filename.replace(/\.[^/.]+$/, '');
    }

    const stream = cloudinary.uploader.upload_stream(uploadOptions, (error, result) => {
      if (error) return reject(error);
      if (!result?.secure_url) return reject(new Error('No secure_url returned by Cloudinary'));
      resolve(result.secure_url);
    });

    stream.end(buffer);
  });
}

/**
 * Uploads a local file from disk directly to Cloudinary.
 */
export async function uploadLocalFile(
  filePath: string,
  folder: string = 'shagun_ratna/products'
): Promise<string> {
  const result = await cloudinary.uploader.upload(filePath, {
    folder,
    resource_type: 'auto',
  });
  return result.secure_url;
}
