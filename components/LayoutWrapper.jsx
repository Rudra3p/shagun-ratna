// components/LayoutWrapper.js
"use client";

import Navbar from "@/components/nav";
import FeedbackForm from "@/components/Feedback";
import Footer from "@/components/Footer";
import { SiteImagesProvider } from "@/components/SiteImagesProvider";
import { SiteTextsProvider } from "@/components/SiteTextsProvider";
import { SurveyProvider } from "@/components/SurveyProvider";
import { SkeletonTheme } from "react-loading-skeleton";
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

const VISIT_STORAGE_KEY = "sr_visit_date";

// Shared shimmer palette so every <Skeleton /> in the app matches the brand
// without needing baseColor/highlightColor passed in at every call site.
const SKELETON_BASE_COLOR = "#EBE3D5";
const SKELETON_HIGHLIGHT_COLOR = "#F8F3E9";

export default function LayoutWrapper({ children }) {
  const pathname = usePathname();
  const isAdminPage = pathname.startsWith('/admin');

  // Lightweight once-per-day storefront visit tracking (keeps public HTML edge-cacheable)
  useEffect(() => {
    if (isAdminPage) return;
    try {
      const todayKey = new Date().toISOString().slice(0, 10);
      if (window.localStorage.getItem(VISIT_STORAGE_KEY) === todayKey) return;
      window.localStorage.setItem(VISIT_STORAGE_KEY, todayKey);
      fetch('/api/visit', { method: 'POST', keepalive: true }).catch(() => {});
    } catch {
      // Ignore storage/network errors so storefront rendering is never affected
    }
  }, [isAdminPage]);

  // If we are in the admin section, render ONLY children.
  // The AdminLayoutWrapper will handle the Sidebar and its own <main> tag.
  if (isAdminPage) {
    return (
      <SkeletonTheme baseColor={SKELETON_BASE_COLOR} highlightColor={SKELETON_HIGHLIGHT_COLOR}>
        {children}
      </SkeletonTheme>
    );
  }

  // Otherwise, render the standard public site layout
  return (
    <SkeletonTheme baseColor={SKELETON_BASE_COLOR} highlightColor={SKELETON_HIGHLIGHT_COLOR}>
      <SiteImagesProvider>
        <SiteTextsProvider>
          <SurveyProvider>
          <Navbar />
          <main className="pt-16">
            {children}
          </main>
          <Footer />
          <FeedbackForm />
        </SurveyProvider>
        </SiteTextsProvider>
      </SiteImagesProvider>
    </SkeletonTheme>
  );
}
