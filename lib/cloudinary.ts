// Edge-safe Cloudinary compatibility module (no Node SDK).
// Re-exports REST helpers from `lib/cloudinaryService.ts`.
export {
  signCloudinaryParams,
  generateUploadSignature,
  parseCloudinaryUrl,
  deleteAsset,
  uploadBuffer,
} from "./cloudinaryService";
