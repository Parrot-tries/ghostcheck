import type { ReactNode } from "react";
import type { ScanStatus, Severity, VerificationStatus } from "@ghostcheck/shared";

const severityStyles: Record<Severity, string> = {
  CRITICAL: "border-red-500/40 bg-red-500/10 text-red-200",
  WARNING: "border-amber-500/40 bg-amber-500/10 text-amber-200",
  NOTICE: "border-sky-500/40 bg-sky-500/10 text-sky-200",
  INFORMATION: "border-slate-500/40 bg-slate-500/10 text-slate-300",
};

const statusStyles: Record<ScanStatus, string> = {
  queued: "border-slate-500/40 bg-slate-500/10 text-slate-300",
  running: "border-indigo-400/40 bg-indigo-400/10 text-indigo-200",
  completed: "border-emerald-500/40 bg-emerald-500/10 text-emerald-200",
  failed: "border-red-500/40 bg-red-500/10 text-red-200",
  cancelled: "border-amber-500/40 bg-amber-500/10 text-amber-200",
};

const verificationStyles: Record<VerificationStatus, string> = {
  unverified: "border-slate-500/40 bg-slate-500/10 text-slate-300",
  accepted: "border-emerald-500/40 bg-emerald-500/10 text-emerald-200",
  rejected: "border-red-500/40 bg-red-500/10 text-red-200",
};

export function SeverityBadge({ severity }: { severity: Severity }): ReactNode {
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold tracking-wide ${severityStyles[severity]}`}>
      {severity}
    </span>
  );
}

export function StatusBadge({ status }: { status: ScanStatus }): ReactNode {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${statusStyles[status]}`}>
      {status === "running" ? <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" aria-hidden="true" /> : null}
      {status}
    </span>
  );
}

export function VerificationBadge({ status }: { status: VerificationStatus }): ReactNode {
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${verificationStyles[status]}`}>
      {status}
    </span>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}): ReactNode {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-ink-700 bg-ink-900/40 px-6 py-12 text-center">
      <h2 className="text-sm font-semibold text-mist-100">{title}</h2>
      <p className="mt-1.5 max-w-md text-sm leading-6 text-mist-400">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
}): ReactNode {
  return (
    <div className="panel p-4">
      <p className="text-xs font-medium uppercase tracking-wider text-mist-400">{label}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-mist-100">{value}</p>
      {hint ? <p className="mt-1 text-xs leading-5 text-mist-400">{hint}</p> : null}
    </div>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}): ReactNode {
  return (
    <div className="mb-7 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        {eyebrow ? <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-signal-soft">{eyebrow}</p> : null}
        <h1 className="text-2xl font-semibold tracking-tight text-mist-100 sm:text-3xl">{title}</h1>
        {description ? <p className="mt-2 max-w-3xl break-words text-sm leading-6 text-mist-300 [overflow-wrap:anywhere]">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("en-GB", { year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "UTC" }) + " UTC";
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function getParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}
