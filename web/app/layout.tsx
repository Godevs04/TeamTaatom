import type { Metadata, Viewport } from "next";
import { Fraunces, Inter } from "next/font/google";
import "./globals.css";
import AppProviders from "../providers/app-providers";
import { SiteHeader } from "../components/layout/site-header";
import { ConditionalSiteFooter } from "../components/layout/conditional-site-footer";
import { Analytics } from "../components/analytics";
import { AdSenseScript } from "../components/ads/adsense-script";
import { PwaRegister } from "../components/pwa/pwa-register";
import { PublicPageSchema } from "../components/content/public-page-schema";
import { createMetadata, DEFAULT_SEO_TITLE, getSeoBaseUrl } from "../lib/seo";

const inter = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
  display: "swap",
});

const fraunces = Fraunces({
  variable: "--font-display",
  subsets: ["latin"],
  display: "swap",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  themeColor: "#2563eb",
  viewportFit: "cover",
};

export const metadata: Metadata = {
  ...createMetadata({ omitCanonical: true }),
  title: {
    default: DEFAULT_SEO_TITLE,
    template: "%s · Taatom",
  },
  icons: {
    icon: "/icon.png?v=2",
    apple: "/icon.png?v=2",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Taatom",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${inter.variable} ${fraunces.variable} font-sans antialiased`} suppressHydrationWarning>
        <div suppressHydrationWarning className="min-h-screen">
          <AppProviders>
            <PwaRegister />
            <SiteHeader />
            <PublicPageSchema base={getSeoBaseUrl()} />
            <main className="min-h-[calc(100vh-3.5rem)] w-full">{children}</main>
            <ConditionalSiteFooter />
          </AppProviders>
          <AdSenseScript />
          <Analytics />
        </div>
      </body>
    </html>
  );
}
