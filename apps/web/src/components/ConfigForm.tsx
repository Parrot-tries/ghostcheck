"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import type { GhostcheckConfig, Severity } from "@ghostcheck/shared";
import type { RuleDefinition } from "@ghostcheck/shared";

const SEVERITIES: Severity[] = ["CRITICAL", "WARNING", "NOTICE", "INFORMATION"];

interface Limits {
  maxFiles: { min: number; max: number };
  maxTotalBytes: { min: number; max: number };
  maxFileBytes: { min: number; max: number };
  maxDurationMs: { min: number; max: number };
}

export function ConfigForm({
  initialConfig,
  rules,
  limits,
}: {
  initialConfig: GhostcheckConfig;
  rules: readonly RuleDefinition[];
  limits: Limits;
}): ReactNode {
  const [config, setConfig] = useState<GhostcheckConfig>(initialConfig);
  const [ignoreText, setIgnoreText] = useState(initialConfig.ignore.join("\n"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  const disabled = new Set(config.disabledRules);

  function toggleRule(ruleId: string, enabled: boolean): void {
    setConfig((previous) => {
      const next = new Set(previous.disabledRules);
      if (enabled) next.delete(ruleId);
      else next.add(ruleId);
      return { ...previous, disabledRules: Array.from(next).sort() };
    });
  }

  function setOverride(ruleId: string, value: string): void {
    setConfig((previous) => {
      const next = { ...previous.severityOverrides };
      if (!value) delete next[ruleId];
      else next[ruleId] = value as Severity;
      return { ...previous, severityOverrides: next };
    });
  }

  function setNumber(field: "maxFiles" | "maxTotalBytes" | "maxFileBytes" | "maxDurationMs", value: number): void {
    setConfig((previous) => ({ ...previous, [field]: Number.isFinite(value) ? Math.trunc(value) : 0 }));
  }

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setSavedAt(null);
    try {
      const payload = { ...config, ignore: ignoreText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean) };
      const response = await fetch("/api/config", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const body = (await response.json()) as { config?: GhostcheckConfig; error?: string };
      if (!response.ok || !body.config) {
        setError(body.error ?? `Saving configuration failed with status ${response.status}.`);
        return;
      }
      setConfig(body.config);
      setIgnoreText(body.config.ignore.join("\n"));
      setSavedAt(new Date().toISOString());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Network request failed.");
    } finally {
      setBusy(false);
    }
  }

  async function reset(): Promise<void> {
    setBusy(true);
    setError(null);
    setSavedAt(null);
    try {
      const response = await fetch("/api/config", { method: "DELETE" });
      const body = (await response.json()) as { config?: GhostcheckConfig; error?: string };
      if (!response.ok || !body.config) {
        setError(body.error ?? `Resetting configuration failed with status ${response.status}.`);
        return;
      }
      setConfig(body.config);
      setIgnoreText(body.config.ignore.join("\n"));
      setSavedAt(new Date().toISOString());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Network request failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-6">
      {error ? (
        <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/16 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      ) : null}
      {savedAt ? (
        <div role="status" className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          Configuration saved at {savedAt}. New scans started from the dashboard will use these settings.
        </div>
      ) : null}

      <section className="panel p-5">
        <h2 className="text-base font-semibold text-mist-100">Scan limits and Git history</h2>
        <p className="mt-1 text-xs leading-5 text-mist-400">
          Limits clamp to the supported ranges {limits.maxFiles.min}–{limits.maxFiles.max} files, {limits.maxTotalBytes.min}–{limits.maxTotalBytes.max} total bytes,{" "}
          {limits.maxFileBytes.min}–{limits.maxFileBytes.max} bytes per text file, and {limits.maxDurationMs.min}–{limits.maxDurationMs.max} ms duration.
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="maxFiles" className="label">
              Maximum files
            </label>
            <input id="maxFiles" type="number" min={limits.maxFiles.min} max={limits.maxFiles.max} value={config.maxFiles} onChange={(event) => setNumber("maxFiles", Number(event.target.value))} className="input tabular-nums" disabled={busy} />
          </div>
          <div>
            <label htmlFor="maxTotalBytes" className="label">
              Maximum total bytes listed
            </label>
            <input id="maxTotalBytes" type="number" min={limits.maxTotalBytes.min} max={limits.maxTotalBytes.max} value={config.maxTotalBytes} onChange={(event) => setNumber("maxTotalBytes", Number(event.target.value))} className="input tabular-nums" disabled={busy} />
          </div>
          <div>
            <label htmlFor="maxFileBytes" className="label">
              Maximum bytes per text file
            </label>
            <input id="maxFileBytes" type="number" min={limits.maxFileBytes.min} max={limits.maxFileBytes.max} value={config.maxFileBytes} onChange={(event) => setNumber("maxFileBytes", Number(event.target.value))} className="input tabular-nums" disabled={busy} />
          </div>
          <div>
            <label htmlFor="maxDurationMs" className="label">
              Maximum scan duration (ms)
            </label>
            <input id="maxDurationMs" type="number" min={limits.maxDurationMs.min} max={limits.maxDurationMs.max} value={config.maxDurationMs} onChange={(event) => setNumber("maxDurationMs", Number(event.target.value))} className="input tabular-nums" disabled={busy} />
          </div>
        </div>
        <label className="mt-4 flex items-start gap-3 rounded-lg border border-ink-700 bg-ink-950/50 p-3 text-sm text-mist-200">
          <input type="checkbox" checked={config.gitHistory} onChange={(event) => setConfig((previous) => ({ ...previous, gitHistory: event.target.checked }))} className="mt-0.5 h-4 w-4 accent-[#7c8cff]" disabled={busy} />
          <span>
            Inspect local Git history when available
            <span className="mt-0.5 block text-xs leading-5 text-mist-400">
              Supports removed/renamed component findings and outdated-documentation checks. Uploaded ZIP archives never inspect Git history regardless of this setting.
            </span>
          </span>
        </label>
      </section>

      <section className="panel p-5">
        <h2 className="text-base font-semibold text-mist-100">Ignore patterns</h2>
        <label htmlFor="ignore" className="label mt-3">
          One gitignore-style pattern per line
        </label>
        <textarea id="ignore" value={ignoreText} onChange={(event) => setIgnoreText(event.target.value)} rows={4} className="input font-mono text-xs leading-6" placeholder="e.g. vendor/&#10;docs/generated/**" disabled={busy} />
        <p className="mt-1.5 text-xs leading-5 text-mist-400">
          Combined with built-in ignored directories, <code className="font-mono">.gitignore</code>, and <code className="font-mono">.ghostcheckignore</code> files. Saving with only defaults still overrides selected scalar fields of a repository&apos;s{" "}
          <code className="font-mono">.ghostcheck.json</code> for web scans; the CLI reads <code className="font-mono">.ghostcheck.json</code> directly unless you pass <code className="font-mono">--config</code>.
        </p>
      </section>

      <section className="panel p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-mist-100">Rules and severity overrides</h2>
            <p className="mt-1 text-xs leading-5 text-mist-400">Disable a rule to suppress it on future scans, or override its default severity for this instance.</p>
          </div>
          <span className="chip">{rules.length - config.disabledRules.filter((id) => rules.some((rule) => rule.id === id)).length} of {rules.length} enabled</span>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Enabled</th>
                <th>Rule</th>
                <th>Default</th>
                <th>Severity override</th>
              </tr>
            </thead>
            <tbody>
              {rules.map((rule) => (
                <tr key={rule.id}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Enable rule ${rule.id}`}
                      checked={!disabled.has(rule.id)}
                      onChange={(event) => toggleRule(rule.id, event.target.checked)}
                      className="h-4 w-4 accent-[#7c8cff]"
                      disabled={busy}
                    />
                  </td>
                  <td>
                    <p className="font-medium text-mist-100">{rule.title}</p>
                    <p className="mt-0.5 font-mono text-xs text-signal-soft">{rule.id}</p>
                    <p className="mt-1 max-w-2xl text-xs leading-5 text-mist-400">{rule.description}</p>
                  </td>
                  <td>
                    <span className="chip">{rule.defaultSeverity}</span>
                  </td>
                  <td>
                    <label htmlFor={`severity-${rule.id}`} className="sr-only">
                      Severity override for {rule.id}
                    </label>
                    <select
                      id={`severity-${rule.id}`}
                      value={config.severityOverrides[rule.id] ?? ""}
                      onChange={(event) => setOverride(rule.id, event.target.value)}
                      className="input min-w-[150px]"
                      disabled={busy}
                    >
                      <option value="">Use default ({rule.defaultSeverity})</option>
                      {SEVERITIES.map((severity) => (
                        <option key={severity} value={severity}>
                          {severity}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? "Saving…" : "Save configuration"}
        </button>
        <button type="button" className="btn-ghost" onClick={() => void reset()} disabled={busy}>
          Reset to defaults
        </button>
        <p className="text-xs text-mist-400">Stored in the local SQLite settings table. Existing scan reports keep the configuration they were produced with.</p>
      </div>
    </form>
  );
}
