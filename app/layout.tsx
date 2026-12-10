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
import { getMarketingSettings } from "@/lib/marketing-settings-server";
import { buildRootMetadata } from "@/lib/seo/root-metadata";
import { getSiteUrl } from "@/lib/seo/site-config";

// `geist` exposes the same `variable` contract as next/font, so the CSS variable
// names the rest of the app reads are unchanged.
const geistSans = GeistSans;
const geistMono = GeistMono;

// Cached for 5 minutes so storefront pages stay prerendered (ISR) instead of every
// route re-reading marketing_settings per request. getMarketingSettings never throws.
const getRootMarketingSettings = unstable_cache(getMarketingSettings, ["root-metadata-marketing-settings"], { revalidate: 300, tags: ["marketing-settings"] });

export async function generateMetadata(): Promise<Metadata> {
  return buildRootMetadata(await getRootMarketingSettings(), getSiteUrl());
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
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

        <ThemeProvider>
          <Toaster position="top-center" toastOptions={{ duration: 3000 }} />

          <SiteChrome>{children}</SiteChrome>
        </ThemeProvider>
      </body>
    </html>
  );
}
