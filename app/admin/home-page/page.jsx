"use client";

import HeroSection from '@/sections/home/Hero';
import PageDivider from '@/components/PageDivider';
import StorySection from '@/sections/home/Story';
import AuthenticitySection from '@/sections/home/Authenticity';
import FeaturedCollections from '@/sections/home/FeaturedCollections';
import ProductGrid from '@/sections/home/ProductGrid';
import Testimonials from '@/sections/home/Testimonials';
import { LayoutGrid } from 'lucide-react';
import { SiteImagesProvider } from '@/components/SiteImagesProvider';
import { SiteTextsProvider } from '@/components/SiteTextsProvider';
import { AdminEditorProvider, useAdminEditor } from '@/components/admin/AdminEditorContext';
import { AdminEditToggle } from '@/components/admin/AdminEditToggle';
import { AdminEditModals } from '@/components/admin/AdminEditModals';

function AdminHomeGridShortcut() {
  const { editMode, openGridPicker } = useAdminEditor();
  if (!editMode) return null;

  return (
    <button
      type="button"
      onClick={openGridPicker}
      className="fixed top-3 right-32 lg:top-6 lg:right-32 z-40 h-10 px-3.5 inline-flex items-center gap-2 rounded-md bg-[#90060c] text-[#faf3e5] border border-[#C5A059] shadow-lg hover:bg-[#730509] transition-all text-xs font-sans font-semibold tracking-wider uppercase cursor-pointer"
      title="Select the 6 featured products for the homepage grid"
    >
      <LayoutGrid size={15} className="text-[#C5A059]" />
      <span className="hidden sm:inline">6-Grid</span>
    </button>
  );
}

export default function AdminHomePage() {
  return (
    <SiteImagesProvider>
      <SiteTextsProvider>
        <AdminEditorProvider page="Home">
          <AdminHomeGridShortcut />
          <AdminEditToggle />
          <main>
            <HeroSection />
            <PageDivider />
            <StorySection />
            <AuthenticitySection />
            <PageDivider />
            <ProductGrid />
            <FeaturedCollections />
            <PageDivider />
            <Testimonials />
          </main>
          <AdminEditModals />
        </AdminEditorProvider>
      </SiteTextsProvider>
    </SiteImagesProvider>
  );
}
