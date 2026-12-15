import type { Metadata } from "next";
import { unstable_cache } from "next/cache";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
// Self-hosted: these packages ship the woff2 files in node_modules, so neither
// `next dev` nor `next build` ever reaches fonts.googleapis.com.
import "@fontsource-variable/inter";
import "./globals.css";
import { SiteChrome } from "@/components/SiteChrome";
import { Toaster } from "react-hot-toast";
import { ThemeProvider } from "@/lib/theme-context";
import { buildThemeInitScript } from "@/lib/theme";
import { getMarketingSettings, getStoreBasics } from "@/lib/marketing-settings-server";
import { buildBrandedRootMetadata } from "@/lib/seo/root-metadata";
import { getSiteUrl } from "@/lib/seo/site-config";
import { restaurantSchema } from "@/lib/seo/page-seo";
import { JsonLd } from "@/components/seo/JsonLd";
import { pwaMetadata } from "@/lib/pwa/apps";
import { PwaBootstrap } from "@/components/pwa/PwaBootstrap";

// `geist` exposes the same `variable` contract as next/font, so the CSS variable
// names the rest of the app reads are unchanged.
const geistSans = GeistSans;
const geistMono = GeistMono;

// Cached for 5 minutes so storefront pages stay prerendered (ISR) instead of every
// route re-reading marketing_settings per request. getMarketingSettings never throws.
const getRootMarketingSettings = unstable_cache(getMarketingSettings, ["root-metadata-marketing-settings"], { revalidate: 300, tags: ["marketing-settings"] });

// Opening hours and the address come from store_settings; same 5-minute cache.
const getRootStoreBasics = unstable_cache(getStoreBasics, ["root-store-basics"], { revalidate: 300, tags: ["marketing-settings"] });

export async function generateMetadata(): Promise<Metadata> {
  const [settings, store] = await Promise.all([getRootMarketingSettings(), getRootStoreBasics()]);
  // The customer app's manifest, iOS web-app tags and its own Apple touch icon; /admin,
  // /ops and /driver replace these with their own app's in their layouts.
  return { ...buildBrandedRootMetadata(settings, getSiteUrl(), store.logo_url), ...pwaMetadata("customer", store.logo_url) };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Site-wide FastFoodRestaurant node: real name, address, phone and hours, or the field is omitted.
  const [settings, store] = await Promise.all([getRootMarketingSettings(), getRootStoreBasics()]);
  const restaurant = restaurantSchema({ settings, store, siteUrl: getSiteUrl() });

  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} [--font-inter:'Inter Variable'] h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: buildThemeInitScript() }} />
      </head>
      <body className="min-h-full flex flex-col bg-white text-brand-dark" suppressHydrationWarning>
        <JsonLd data={restaurant} />
        <PwaBootstrap />

        <ThemeProvider>
          <Toaster position="top-center" toastOptions={{ duration: 3000 }} />

          <SiteChrome>{children}</SiteChrome>
        </ThemeProvider>
      </body>
    </html>
  );
}
