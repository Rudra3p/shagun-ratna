// Where "write a review" sends visitors. Reviews are left on the Google Business listing.
export const GOOGLE_REVIEW_URL =
  process.env.NEXT_PUBLIC_GOOGLE_REVIEW_PLACE_URL ||
  process.env.GOOGLE_REVIEW_PLACE_URL ||
  '';
