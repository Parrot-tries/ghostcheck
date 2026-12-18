"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";

interface PrunedScan {
  id: string;
  repoId: string;
  repoName: string;
  status: string;
  createdAt: string;
}

interface PruneResponse {
  keepPerRepo: number;
  dryRun: boolean;
  deletedCount: number;
  matchedCount: number;
  scans: PrunedScan[];
  error?: string;
}

export function RetentionPanel(): ReactNode {
  const router = useRouter();
  const [keep, setKeep] = useState("20");
  const [busy, setBusy] = useState<"preview" | "prune" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [result, setResult] = useState<PruneResponse | null>(null);

  async function run(dryRun: boolean): Promise<void> {
    const keepValue = Number(keep);
    if (!Number.isInteger(keepValue) || keepValue < 0 || keepValue > 10_000) {
      setError("Keep must be a whole number between 0 and 10000.");
      setResult(null);
      setStatus(null);
      return;
    }
    if (!dryRun && !window.confirm(`Delete all but the newest ${keepValue} terminal scan(s) per repository? This also removes their reports, snapshots and review history.`)) {
      return;
    }
    setBusy(dryRun ? "preview" : "prune");
    setError(null);
    setStatus(null);
    try {
      const response = await fetch("/api/maintenance/prune", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keepPerRepo: keepValue, dryRun }),
      });
      const payload = (await response.json()) as PruneResponse;
      if (!response.ok) throw new Error(payload.error ?? `Request failed with status ${response.status}.`);
      setResult(payload);
      if (dryRun) {
        setStatus(
          payload.matchedCount === 0
            ? `Nothing to remove: every repository already has at most ${keepValue} terminal scan(s).`
            : `Preview: ${payload.matchedCount} scan(s) would be removed.`,
        );
      } else {
        setStatus(`Removed ${payload.deletedCount} scan(s).`);
        router.refresh();
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Retention request failed.");
    } finally {
      setBusy(null);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void run(true);
  }

  return (
    <section className="panel mb-6 p-5">
      <h2 className="text-base font-semibold text-mist-100">Retention and cleanup</h2>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-mist-300">
        Keep a bounded number of terminal scans per repository. Older completed, failed and cancelled scans are removed together with their report JSON, instruction snapshots, findings and review audit rows. Queued or running scans are never counted or removed; cancel them before pruning.
      </p>
      <form onSubmit={onSubmit} className="mt-4 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="retention-keep" className="label">
            Keep newest terminal scans per repository
          </label>
          <input
            id="retention-keep"
            type="number"
            min={0}
            max={10_000}
            step={1}
            value={keep}
            onChange={(event) => setKeep(event.target.value)}
            className="input w-40 font-mono text-sm"
            disabled={busy !== null}
          />
        </div>
        <button type="submit" className="btn-ghost" disabled={busy !== null}>
          {busy === "preview" ? "Previewing..." : "Preview removal"}
        </button>
        <button type="button" className="btn-primary" disabled={busy !== null} onClick={() => void run(false)}>
          {busy === "prune" ? "Pruning..." : "Prune old scans"}
        </button>
      </form>
      <div className="mt-3 space-y-2 text-sm" aria-live="polite">
        {error ? (
          <p role="alert" className="text-red-300">
            {error}
          </p>
        ) : null}
        {status ? <p className="text-mist-200">{status}</p> : null}
        {result && result.scans.length > 0 ? (
          <ul className="max-h-48 space-y-1 overflow-auto rounded-md border border-ink-800 bg-ink-950/60 p-3 font-mono text-xs text-mist-300">
            {result.scans.slice(0, 50).map((scan) => (
              <li key={scan.id}>
                {scan.id} · {scan.repoName} · [{scan.status}] · {scan.createdAt}
              </li>
            ))}
            {result.scans.length > 50 ? <li>... {result.scans.length - 50} more</li> : null}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
