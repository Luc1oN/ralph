import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/fraunces";
import "./globals.css";
import { Providers } from "@/components/shell/providers";
import { THEME_BOOT_SCRIPT } from "@/lib/theme-boot";

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export const metadata: Metadata = {
  title: { default: "RALPH", template: "%s · RALPH" },
  description: "Every little milestone matters. Ralph's shared puppy journal.",
  applicationName: "RALPH",
  manifest: `${base}/manifest.webmanifest`,
  appleWebApp: { capable: true, title: "RALPH", statusBarStyle: "default" },
  formatDetection: { telephone: false, email: false, address: false },
  icons: {
    // Source art for all of these: docs/icons/ (ralph-icon.svg, icon-1024.png).
    icon: [
      { url: `${base}/favicon.ico`, sizes: "16x16 32x32" },
      { url: `${base}/icons/favicon-16.png`, sizes: "16x16", type: "image/png" },
      { url: `${base}/icons/favicon-32.png`, sizes: "32x32", type: "image/png" },
      { url: `${base}/icons/icon-192.png`, sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: `${base}/icons/apple-touch-icon.png`, sizes: "180x180" }],
  },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // Updated by lib/theme.ts when night mode is on.
  themeColor: "#f4efe7",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The boot script sets data-theme before React loads, so React must not complain about it.
    <html lang="en-IE" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
