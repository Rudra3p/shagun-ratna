import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// No R2 bucket required: images/videos are served from Cloudinary, and public
// pages/APIs are cached at the edge via Cache-Control / CDN-Cache-Control headers.
export default defineCloudflareConfig({});
