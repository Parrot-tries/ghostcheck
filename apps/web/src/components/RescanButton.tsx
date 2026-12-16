"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

export function RescanButton({ repoId, disabled }: { repoId: string; disabled?: boolean }): ReactNode {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function rescan(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/repos/${encodeURIComponent(repoId)}/scan`, { method: "POST" });
      const payload = (await response.json()) as { scanId?: string; error?: string };
      if (!response.ok || !payload.scanId) {
        setError(payload.error ?? `Rescan failed with status ${response.status}.`);
        setBusy(false);
        return;
      }
      router.push(`/scans/${payload.scanId}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Network request failed.");
      setBusy(false);
    }
  }

  if (disabled) {
    return <span className="text-xs text-mist-400">Upload the archive again to run a new scan.</span>;
  }
  return (
    <div className="flex flex-col items-end gap-1">
      <button type="button" className="btn-primary" onClick={rescan} disabled={busy}>
        {busy ? "Starting scan…" : "Rescan repository"}
      </button>
      {error ? (
        <p role="alert" className="text-xs text-red-300">
          {error}
        </p>
      ) : null}
    </div>
  );
}
