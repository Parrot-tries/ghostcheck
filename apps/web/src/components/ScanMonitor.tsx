"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ScanRecord } from "@ghostcheck/shared";
import { StatusBadge } from "./ui";

export function ScanMonitor({ initialScan }: { initialScan: ScanRecord }): ReactNode {
  const router = useRouter();
  const [scan, setScan] = useState<ScanRecord>(initialScan);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  const terminalRef = useRef(initialScan.status !== "queued" && initialScan.status !== "running");

  const active = scan.status === "queued" || scan.status === "running";

  useEffect(() => {
    if (!active) {
      if (!terminalRef.current) {
        terminalRef.current = true;
        router.refresh();
      }
      return;
    }
    let stopped = false;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async (): Promise<void> => {
      try {
        const response = await fetch(`/api/scans/${encodeURIComponent(initialScan.id)}`, { cache: "no-store", signal: controller.signal });
        if (response.ok) {
          const payload = (await response.json()) as { scan?: ScanRecord };
          if (payload.scan && !stopped) {
            setScan(payload.scan);
            if (payload.scan.status !== "queued" && payload.scan.status !== "running") {
              return;
            }
          }
        }
      } catch {
        // Network hiccup: keep polling while the scan is still active.
      }
      if (!stopped) timer = setTimeout(() => void poll(), 800);
    };
    timer = setTimeout(() => void poll(), 600);
    return () => {
      stopped = true;
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [active, initialScan.id, router]);

  async function cancel(): Promise<void> {
    setCancelBusy(true);
    setCancelError(null);
    try {
      const response = await fetch(`/api/scans/${encodeURIComponent(scan.id)}/cancel`, { method: "POST" });
      const payload = (await response.json()) as { scan?: ScanRecord; error?: string };
      if (!response.ok) {
        setCancelError(payload.error ?? `Cancel request failed with status ${response.status}.`);
      } else if (payload.scan) {
        setScan(payload.scan);
      }
    } catch (cause) {
      setCancelError(cause instanceof Error ? cause.message : "Network request failed.");
    } finally {
      setCancelBusy(false);
    }
  }

  const progress = Math.max(0, Math.min(100, scan.progress));

  return (
    <section className="panel p-5 sm:p-6" aria-label="Scan execution status">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <StatusBadge status={scan.status} />
          <p className="text-sm text-mist-200" aria-live="polite">
            {active ? scan.stage ?? "Working…" : scan.status === "completed" ? "Scan completed" : scan.status === "failed" ? "Scan failed" : "Scan cancelled"}
          </p>
        </div>
        {active ? (
          <button type="button" className="btn-danger" onClick={cancel} disabled={cancelBusy || scan.cancelRequested}>
            {scan.cancelRequested ? "Cancellation requested…" : cancelBusy ? "Requesting cancel…" : "Cancel scan"}
          </button>
        ) : null}
      </div>
      <div className="mt-4">
        <div className="mb-1.5 flex items-center justify-between text-xs text-mist-400">
          <span>Progress reported by server</span>
          <span className="font-mono tabular-nums text-mist-200">{progress.toFixed(0)}%</span>
        </div>
        <div
          className="h-2 overflow-hidden rounded-full bg-ink-800"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress)}
          aria-label="Scan progress"
        >
          <div
            className={`h-full rounded-full transition-[width] duration-500 ${scan.status === "failed" ? "bg-red-400" : scan.status === "cancelled" ? "bg-amber-400" : "bg-signal"}`}
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>
      {scan.error ? (
        <p role="alert" className="mt-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-200">
          {scan.error}
        </p>
      ) : null}
      {cancelError ? (
        <p role="alert" className="mt-3 text-sm text-red-300">
          {cancelError}
        </p>
      ) : null}
      {scan.startedAt ? (
        <p className="mt-3 text-xs text-mist-400">
          Started {scan.startedAt}
          {scan.completedAt ? ` · Finished ${scan.completedAt}` : ""}
        </p>
      ) : null}
    </section>
  );
}
