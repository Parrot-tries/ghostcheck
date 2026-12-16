"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const LINKS = [
  { href: "/overview", label: "Overview", exact: true },
  { href: "/repos", label: "Repositories", exact: false },
  { href: "/onboarding", label: "New scan", exact: true },
  { href: "/history", label: "History", exact: true },
  { href: "/compare", label: "Compare", exact: true },
  { href: "/config", label: "Configuration", exact: true },
  { href: "/docs", label: "Docs", exact: true },
];

export function Nav(): ReactNode {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-40 border-b border-ink-800/80 bg-ink-950/85 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6 lg:px-8">
        <Link href="/" className="flex items-center gap-2.5 rounded-md" aria-label="GHOSTCHECK home">
          <span className="grid h-7 w-7 place-items-center rounded-md border border-signal/40 bg-signal/10 font-mono text-sm font-bold text-signal-soft">
            G
          </span>
          <span className="text-sm font-semibold tracking-[0.14em] text-mist-100">GHOSTCHECK</span>
        </Link>
        <nav aria-label="Primary" className="order-3 flex w-full flex-wrap items-center gap-1 text-sm xl:order-none xl:w-auto xl:flex-1">
          {LINKS.map((link) => {
            const active = link.exact ? pathname === link.href : pathname === link.href || pathname.startsWith(link.href + "/");
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={`rounded-md px-2.5 py-1.5 transition-colors ${
                  active ? "bg-ink-800 text-mist-100" : "text-mist-400 hover:bg-ink-850 hover:text-mist-100"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>
        <a
          href="https://github.com/Parrot-tries/ghostcheck"
          className="rounded-md border border-ink-700 px-2.5 py-1.5 text-xs font-medium text-mist-300 transition-colors hover:border-ink-600 hover:text-mist-100"
          rel="noreferrer"
        >
          Source <span aria-hidden="true">↗</span>
        </a>
        <Link href="/onboarding" className="btn-primary ml-auto hidden sm:inline-flex xl:ml-0">
          Scan repository
        </Link>
      </div>
    </header>
  );
}
