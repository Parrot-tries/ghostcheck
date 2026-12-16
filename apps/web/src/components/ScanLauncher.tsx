"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";

type Mode = "local" | "zip";

export function ScanLauncher(): ReactNode {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("local");
  const [path, setPath] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submitLocal(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    if (!path.trim()) {
      setError("Enter an absolute or working-directory-relative path to a repository folder.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/scans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: path.trim() }),
      });
      const payload = (await response.json()) as { scanId?: string; error?: string };
      if (!response.ok || !payload.scanId) {
        setError(payload.error ?? `Request failed with status ${response.status}.`);
        setBusy(false);
        return;
      }
      router.push(`/scans/${payload.scanId}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Network request failed.");
      setBusy(false);
    }
  }

  async function submitZip(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    if (!file) {
      setError("Choose a .zip archive to upload.");
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch("/api/scans", { method: "POST", body: form });
      const payload = (await response.json()) as { scanId?: string; error?: string };
      if (!response.ok || !payload.scanId) {
        setError(payload.error ?? `Upload failed with status ${response.status}.`);
        setBusy(false);
        return;
      }
      router.push(`/scans/${payload.scanId}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Network request failed.");
      setBusy(false);
    }
  }

  return (
    <div className="panel p-5 sm:p-6">
      <div role="tablist" aria-label="Repository source" className="mb-5 inline-flex rounded-lg border border-ink-700 bg-ink-950/70 p-1">
        <button
          type="button"
          role="tab"
          id="tab-local"
          aria-selected={mode === "local"}
          aria-controls="panel-local"
          onClick={() => {
            setMode("local");
            setError(null);
          }}
          className={`rounded-md px-3.5 py-2 text-sm font-medium ${mode === "local" ? "bg-ink-800 text-mist-100" : "text-mist-400 hover:text-mist-100"}`}
        >
          Local repository
        </button>
        <button
          type="button"
          role="tab"
          id="tab-zip"
          aria-selected={mode === "zip"}
          aria-controls="panel-zip"
          onClick={() => {
            setMode("zip");
            setError(null);
          }}
          className={`rounded-md px-3.5 py-2 text-sm font-medium ${mode === "zip" ? "bg-ink-800 text-mist-100" : "text-mist-400 hover:text-mist-100"}`}
        >
          Upload ZIP archive
        </button>
      </div>

      {error ? (
        <div role="alert" className="mb-4 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      ) : null}

      {mode === "local" ? (
        <form id="panel-local" role="tabpanel" aria-labelledby="tab-local" onSubmit={submitLocal} className="space-y-4">
          <div>
            <label htmlFor="repo-path" className="label">
              Repository directory path
            </label>
            <input
              id="repo-path"
              name="path"
              type="text"
              autoComplete="off"
              spellCheck={false}
              placeholder="e.g. C:\work\my-project or ./fixtures/sample-repo"
              value={path}
              onChange={(event) => setPath(event.target.value)}
              disabled={busy}
              className="input font-mono"
              aria-describedby="repo-path-help"
            />
            <p id="repo-path-help" className="mt-1.5 text-xs leading-5 text-mist-400">
              Relative paths resolve from the web server&apos;s working directory. The directory must exist on the machine running GHOSTCHECK. Git history is
              inspected when the folder is inside a Git repository.
            </p>
          </div>
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? "Creating scan…" : "Start local scan"}
          </button>
        </form>
      ) : (
        <form id="panel-zip" role="tabpanel" aria-labelledby="tab-zip" onSubmit={submitZip} className="space-y-4">
          <div>
            <label htmlFor="repo-zip" className="label">
              ZIP archive (maximum 100 MiB compressed)
            </label>
            <input
              id="repo-zip"
              name="file"
              type="file"
              accept=".zip,application/zip"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              disabled={busy}
              className="block w-full cursor-pointer rounded-lg border border-ink-700 bg-ink-950/70 px-3 py-2 text-sm text-mist-200 file:mr-3 file:rounded-md file:border-0 file:bg-ink-800 file:px-3 file:py-1.5 file:text-sm file:text-mist-100 hover:file:bg-ink-700"
              aria-describedby="repo-zip-help"
            />
            <p id="repo-zip-help" className="mt-1.5 text-xs leading-5 text-mist-400">
              Every entry is validated before extraction: absolute paths, traversal, symlinks, encrypted entries, duplicates and oversized archives are rejected.
              The archive is scanned as read-only input and deleted from server storage when the scan ends.
            </p>
          </div>
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? "Uploading & creating scan…" : "Upload and scan archive"}
          </button>
        </form>
      )}
    </div>
  );
}
