import type { ReactNode } from "react";
import Link from "next/link";

export default function NotFound(): ReactNode {
  return (
    <div className="mx-auto max-w-lg py-20 text-center">
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-signal-soft">404</p>
      <h1 className="mt-3 text-2xl font-semibold text-mist-100">That page could not be found</h1>
      <p className="mt-2 text-sm leading-6 text-mist-300">The repository, scan, or finding you requested does not exist in the local database.</p>
      <Link href="/" className="btn-primary mt-6">
        Back to overview
      </Link>
    </div>
  );
}
