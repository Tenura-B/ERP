import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { env } from "@/lib/env";
import { ErpProvider } from "@/store/erp-store";
import { ErpShell } from "@/components/layout/erp-shell";
import "@fontsource-variable/inter";
import "./globals.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  title: `${env.appName} — Beverage Distribution ERP`,
  description:
    "Wholesale beverage distribution ERP for inventory, sales orders, deliveries, invoicing, and accounting.",
  icons: {
    icon: [{ url: "/images/favicon.jpg", type: "image/jpeg" }],
    apple: "/images/favicon.jpg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full">
        <ErpProvider>
          <ErpShell>{children}</ErpShell>
        </ErpProvider>
      </body>
    </html>
  );
}
