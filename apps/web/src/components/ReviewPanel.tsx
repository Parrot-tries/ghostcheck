"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import type { VerificationStatus } from "@ghostcheck/shared";
import { VerificationBadge } from "./ui";

type Action = "accepted" | "rejected" | "reset";

export function ReviewPanel({
  scanId,
  findingId,
  initialStatus,
  initialNote,
  automaticPatchAvailable,
}: {
  scanId: string;
  findingId: string;
  initialStatus: VerificationStatus;
  initialNote: string;
  automaticPatchAvailable: boolean;
}): ReactNode {
  const router = useRouter();
  const [status, setStatus] = useState<VerificationStatus>(initialStatus);
  const [note, setNote] = useState(initialNote);
  const [savedNote, setSavedNote] = useState(initialNote);
  const [busy, setBusy] = useState<Action | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(action: Action): Promise<void> {
    setBusy(action);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch(`/api/scans/${encodeURIComponent(scanId)}/findings/${encodeURIComponent(findingId)}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, note }),
      });
      const payload = (await response.json()) as { finding?: { verificationStatus: VerificationStatus }; error?: string };
      if (!response.ok || !payload.finding) {
        setError(payload.error ?? `Review action failed with status ${response.status}.`);
        return;
      }
      setStatus(payload.finding.verificationStatus);
      setSavedNote(action === "reset" ? "" : note);
      if (action === "reset") setNote("");
      setMessage(
        action === "accepted"
          ? automaticPatchAvailable
            ? "Finding accepted. Its automatic correction is now included in the exported patch."
            : "Finding accepted. The suggested correction is manual, so the patch export will not modify this file."
          : action === "rejected"
            ? "Finding rejected and recorded in the review audit trail."
            : "Review reset to unverified.",
      );
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Network request failed.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="panel p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-mist-100">Review decision</h2>
        <VerificationBadge status={status} />
      </div>
      <p className="mt-2 text-sm leading-6 text-mist-300">
        Review actions are stored in SQLite with an audit trail. Accepting a finding with an automatic correction adds it to the unified patch export; nothing is
        written to the repository by GHOSTCHECK.
      </p>
      <label htmlFor="review-note" className="label mt-4">
        Review note (optional, stored with the action)
      </label>
      <textarea
        id="review-note"
        value={note}
        onChange={(event) => setNote(event.target.value)}
        rows={3}
        maxLength={500}
        disabled={busy !== null}
        placeholder="Why are you accepting or rejecting this finding?"
        className="input resize-y"
      />
      {savedNote && savedNote !== note ? <p className="mt-1 text-xs text-mist-400">Last saved note: {savedNote}</p> : null}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="btn-primary" onClick={() => void submit("accepted")} disabled={busy !== null || status === "accepted"}>
          {busy === "accepted" ? "Saving…" : "Accept finding"}
        </button>
        <button type="button" className="btn-danger" onClick={() => void submit("rejected")} disabled={busy !== null || status === "rejected"}>
          {busy === "rejected" ? "Saving…" : "Reject finding"}
        </button>
        <button type="button" className="btn-ghost" onClick={() => void submit("reset")} disabled={busy !== null || status === "unverified"}>
          {busy === "reset" ? "Saving…" : "Reset review"}
        </button>
        {status === "accepted" ? (
          <a href={`/api/scans/${encodeURIComponent(scanId)}/patch`} className="btn-ghost">
            Download patch
          </a>
        ) : null}
      </div>
      {message ? <p role="status" className="mt-3 text-sm text-emerald-200">{message}</p> : null}
      {error ? <p role="alert" className="mt-3 text-sm text-red-300">{error}</p> : null}
    </div>
  );
}
