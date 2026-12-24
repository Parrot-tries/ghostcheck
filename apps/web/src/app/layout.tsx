import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import "./globals.css";
import { Nav } from "@/components/Nav";

export const metadata: Metadata = {
  title: {
    default: "GHOSTCHECK — Your AI deserves accurate instructions",
    template: "%s · GHOSTCHECK",
  },
  description:
    "Repository intelligence that checks whether instructions for AI coding agents still match the repository they describe.",
};

export default function RootLayout({ children }: { children: ReactNode }): ReactNode {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col font-sans antialiased">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-signal focus:px-3 focus:py-2 focus:text-ink-950"
        >
          Skip to content
        </a>
        <Nav />
        <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
          {children}
        </main>
        <footer className="border-t border-ink-800/80">
          <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-5 text-xs text-mist-400 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
            <p>GHOSTCHECK · Your AI deserves accurate instructions. Deterministic analysis over the scanned snapshot; no repository code is executed.</p>
            <div className="flex items-center gap-4">
              <Link href="/docs" className="hover:text-mist-200">
                Documentation
              </Link>
              <a
                href="https://github.com/Parrot-tries/ghostcheck/blob/main/COMMERCIAL.md"
                className="hover:text-mist-200"
                rel="noreferrer"
              >
                Plans &amp; support
              </a>
              <a href="https://github.com/Parrot-tries/ghostcheck" className="hover:text-mist-200" rel="noreferrer">
                Source
              </a>
              <a href="/api/health" className="hover:text-mist-200">
                API health
              </a>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
