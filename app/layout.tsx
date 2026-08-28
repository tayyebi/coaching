import type { Metadata, Viewport } from "next";
import "./globals.css";
import { fa } from "@/lib/i18n/fa";

export const metadata: Metadata = {
  title: fa.app.name,
  description: fa.app.tagline,
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f8f8" },
    { media: "(prefers-color-scheme: dark)", color: "#0d1413" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // `dir="rtl"` is set once, here. Everything below uses logical properties (ms-/me-/ps-/pe-)
  // so the layout follows the direction rather than hardcoding left and right.
  return (
    <html lang="fa" dir="rtl" className="h-full">
      <body className="min-h-full bg-bg text-text antialiased">{children}</body>
    </html>
  );
}
