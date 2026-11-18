import adminApi from './adminApi';

/**
 * Universal media uploader for Admin panel.
 * Signs the request securely on the backend, then uploads the file directly
 * to Cloudinary so no heavy media buffers pass through the Next.js server.
 *
 * @param {File} file - The file to upload
 * @param {string} folder - Cloudinary folder (e.g. 'shagun_ratna/products')
 * @param {string} endpoint - API route to request signature from (e.g. '/products')
 * @returns {Promise<string>} The public HTTPS Cloudinary secure URL
 */
export async function uploadMedia(file, folder = 'shagun_ratna/products', endpoint = '/products') {
  // 1. Request secure signature from backend
  const { data } = await adminApi.post(endpoint, {
    action: 'get-upload-url',
    fileName: file.name,
    fileType: file.type,
    folder,
  });

  // 2. Prepare FormData for direct Cloudinary upload
  const formData = new FormData();
  formData.append('file', file);
  formData.append('api_key', data.apiKey);
  formData.append('timestamp', String(data.timestamp));
  formData.append('signature', data.signature);
  formData.append('folder', data.folder);

  // 3. Upload directly to Cloudinary
  const response = await fetch(data.uploadUrl, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error?.message || 'Cloudinary upload failed');
  }

  const result = await response.json();
  return result.secure_url;
}
