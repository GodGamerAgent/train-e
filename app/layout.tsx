import "../features/code-workbench/workbench.css";

import type { Metadata, Viewport } from "next";
import Link from "next/link";
import Script from "next/script";
import type { ReactNode } from "react";
import { restoreTheme } from "@/lib/theme";
import { SkipLink } from "../components/skip-link";
import { SiteNavigation } from "../components/site-navigation";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Train-e", template: "%s | Train-e" },
  description: "Train-e is a college internship training platform.",
};

export const viewport: Viewport = {
  colorScheme: "dark light",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <Script id="train-e-theme" strategy="beforeInteractive">
          {restoreTheme}
        </Script>
        <SkipLink />
        <header className="site-header">
          <div className="site-header-inner page-width">
            <Link className="brand" href="/">
              <span className="brand-mark" aria-hidden="true" />
              Train-e
            </Link>
            <SiteNavigation />
          </div>
        </header>
        <main className="page-width main-content" id="main-content" tabIndex={-1}>
          {children}
        </main>
      </body>
    </html>
  );
}
