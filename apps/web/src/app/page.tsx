import type { ReactNode } from "react";
import Link from "next/link";
import { RULES } from "@ghostcheck/shared";
import { SeverityBadge } from "@/components/ui";

const REPO_URL = "https://github.com/Parrot-tries/ghostcheck";

const previewFindings = [
  {
    severity: "CRITICAL" as const,
    title: "Contradictory documented requirements",
    rule: "contradictory-requirement",
    location: "AGENTS.md · line 15",
  },
  {
    severity: "WARNING" as const,
    title: "Package-manager requirement conflicts with repository evidence",
    rule: "package-manager-mismatch",
    location: "AGENTS.md · line 3",
  },
  {
    severity: "NOTICE" as const,
    title: "Documented command cannot be recognized with detected tooling",
    rule: "unknown-command",
    location: "CLAUDE.md · line 12",
  },
];

const layers = [
  {
    title: "Instructions, parsed",
    body: "AGENTS.md, CLAUDE.md, README files, and contributor docs are read as structured directives: paths, commands, package managers, versions, and prohibitions, each with its source location.",
  },
  {
    title: "Repository, inspected",
    body: "The local snapshot supplies files, manifests, lockfiles, scripts, frameworks, runtimes, and Git metadata. Paths and commands are checked against what is actually present — not what the docs assume.",
  },
  {
    title: "Findings, evidenced",
    body: "Every conflict cites the instruction location, the repository evidence, a confidence basis, and a suggested correction. Nothing is surfaced without a traceable reason.",
  },
  {
    title: "Corrections, reviewable",
    body: "Accept a finding to include its safe rename edit in a downloadable unified patch. The scan itself is read-only; no repository code is executed.",
  },
];

const steps = [
  {
    number: "01",
    title: "Point it at a repository",
    body: "Use a local directory or upload a ZIP. The workspace stores a snapshot so results stay reproducible.",
    code: "ghostcheck scan ./your-repo --out report.json",
  },
  {
    number: "02",
    title: "Read the evidence",
    body: "Filter findings by severity and rule, open the instruction explorer, and follow each claim back to a file and line.",
    code: "ghostcheck findings scan-1a2b3c",
  },
  {
    number: "03",
    title: "Ship the correction",
    body: "Accept reviewable fixes, export a unified patch, and gate CI on the severity you choose.",
    code: "ghostcheck scan ./your-repo --fail-on warning",
  },
];

export default function LandingPage(): ReactNode {
  return (
    <div className="space-y-16 pb-4 sm:space-y-20">
      <section className="grid gap-10 pt-2 lg:grid-cols-[1.05fr_0.95fr] lg:items-center">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full border border-ink-700 bg-ink-900/80 px-3 py-1 text-xs font-medium text-mist-300">
            <span className="h-1.5 w-1.5 rounded-full bg-signal" aria-hidden="true" />
            Open-source repository intelligence · MIT
          </p>
          <h1 className="mt-5 text-4xl font-semibold leading-[1.06] tracking-tight text-mist-100 sm:text-5xl lg:text-6xl">
            Your AI deserves <span className="text-signal-soft">accurate instructions.</span>
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-7 text-mist-300">
            GHOSTCHECK compares the instructions in <code className="font-mono text-sm text-mist-200">AGENTS.md</code>,{" "}
            <code className="font-mono text-sm text-mist-200">CLAUDE.md</code>, README files and contributor docs against
            what actually exists in your repository: files, manifests, lockfiles, frameworks, scripts and Git history.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Link href="/overview" className="btn-primary px-4 py-2.5">
              Open the workspace
            </Link>
            <a href={REPO_URL} className="btn-ghost px-4 py-2.5" rel="noreferrer">
              View source on GitHub
              <span aria-hidden="true">↗</span>
            </a>
            <Link href="/docs" className="px-1 py-2.5 text-sm font-medium text-mist-300 underline decoration-ink-700 underline-offset-4 hover:text-mist-100">
              How it works
            </Link>
          </div>
          <dl className="mt-9 grid max-w-xl grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            {[
              { label: "Rules", value: RULES.length },
              { label: "Severities", value: 4 },
              { label: "Analysis", value: "Read-only" },
              { label: "License", value: "MIT" },
            ].map((item) => (
              <div key={item.label} className="panel-subtle px-3 py-3">
                <dt className="text-[11px] uppercase tracking-[0.14em] text-mist-400">{item.label}</dt>
                <dd className="mt-1 font-mono text-sm font-semibold text-mist-100">{item.value}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="panel overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-800 px-4 py-3">
            <span className="font-mono text-xs text-mist-400">findings · sample-repo</span>
            <span className="chip">14 findings · 2 critical</span>
          </div>
          <div className="divide-y divide-ink-800">
            {previewFindings.map((finding) => (
              <div key={finding.rule} className="flex items-start gap-3 px-4 py-3.5">
                <SeverityBadge severity={finding.severity} />
                <div className="min-w-0">
                  <p className="text-sm font-medium leading-5 text-mist-100">{finding.title}</p>
                  <p className="mt-1 font-mono text-[11px] text-mist-400">
                    {finding.rule} · {finding.location}
                  </p>
                </div>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-px border-t border-ink-800 bg-ink-800 text-center">
            {[
              { label: "Files scanned", value: "8" },
              { label: "Instructions", value: "22" },
              { label: "Duration", value: "107 ms" },
            ].map((item) => (
              <div key={item.label} className="bg-ink-900 px-3 py-3">
                <p className="font-mono text-sm font-semibold text-mist-100">{item.value}</p>
                <p className="text-[11px] uppercase tracking-wider text-mist-400">{item.label}</p>
              </div>
            ))}
          </div>
          <p className="border-t border-ink-800 px-4 py-3 text-[11px] leading-5 text-mist-400">
            Representative findings from the bundled sample repository. Every claim links to a file and line in the real
            workspace.
          </p>
        </div>
      </section>

      <section aria-label="Product principles" className="grid gap-px overflow-hidden rounded-xl border border-ink-800 bg-ink-800 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Deterministic", "Rule-based checks. No model decides whether a claim is true."],
          ["Read-only", "Repository files are parsed as untrusted text; scripts are never executed."],
          ["Local-first", "SQLite on your machine. No account, no upload to a service."],
          ["CI-ready", "Stable exit codes and JSON reports for pipelines."],
        ].map(([title, body]) => (
          <div key={title} className="bg-ink-900 px-5 py-4">
            <p className="text-sm font-semibold text-mist-100">{title}</p>
            <p className="mt-1 text-xs leading-5 text-mist-400">{body}</p>
          </div>
        ))}
      </section>

      <section aria-labelledby="layers-heading">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-signal-soft">What it does</p>
          <h2 id="layers-heading" className="mt-2 text-2xl font-semibold tracking-tight text-mist-100 sm:text-3xl">
            Four layers, one question: is this instruction still true?
          </h2>
          <p className="mt-3 text-sm leading-6 text-mist-300">
            Documentation drifts silently. Files move, package managers change, scripts disappear, and the agent keeps
            following the old map. GHOSTCHECK turns that drift into reviewable evidence.
          </p>
        </div>
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {layers.map((layer, index) => (
            <article key={layer.title} className="panel p-5">
              <span className="font-mono text-[11px] font-semibold text-signal-soft">
                {String(index + 1).padStart(2, "0")}
              </span>
              <h3 className="mt-2 text-base font-semibold text-mist-100">{layer.title}</h3>
              <p className="mt-2 text-sm leading-6 text-mist-300">{layer.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="flow-heading">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-signal-soft">How it works</p>
            <h2 id="flow-heading" className="mt-2 text-2xl font-semibold tracking-tight text-mist-100 sm:text-3xl">
              From repository to reviewable patch
            </h2>
          </div>
          <Link href="/docs" className="link text-sm">
            Full documentation
          </Link>
        </div>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {steps.map((step) => (
            <article key={step.number} className="panel flex flex-col p-5">
              <span className="font-mono text-xs text-mist-400">{step.number}</span>
              <h3 className="mt-2 text-base font-semibold text-mist-100">{step.title}</h3>
              <p className="mt-2 flex-1 text-sm leading-6 text-mist-300">{step.body}</p>
              <pre className="code-block mt-4 text-[11px]">
                <code>{step.code}</code>
              </pre>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="shots-heading">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-signal-soft">The workspace</p>
            <h2 id="shots-heading" className="mt-2 text-2xl font-semibold tracking-tight text-mist-100 sm:text-3xl">
              Built for reading evidence, not vibes
            </h2>
          </div>
          <Link href="/overview" className="link text-sm">
            Open the workspace
          </Link>
        </div>
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <figure className="panel overflow-hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/screenshots/findings.png"
              alt="GHOSTCHECK findings dashboard showing severity filters and evidence columns"
              width={1360}
              height={900}
              loading="lazy"
              className="h-auto w-full border-b border-ink-800"
            />
            <figcaption className="px-4 py-3 text-xs leading-5 text-mist-400">
              Findings dashboard: severity, rule, location, confidence, and review state for every claim.
            </figcaption>
          </figure>
          <figure className="panel overflow-hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/screenshots/scan-report.png"
              alt="GHOSTCHECK scan overview with progress, counters, and pipeline steps"
              width={1360}
              height={900}
              loading="lazy"
              className="h-auto w-full border-b border-ink-800"
            />
            <figcaption className="px-4 py-3 text-xs leading-5 text-mist-400">
              Scan overview: files, extracted instructions, findings by severity, and the pipeline stages that ran.
            </figcaption>
          </figure>
        </div>
      </section>

      <section className="panel overflow-hidden">
        <div className="grid gap-8 p-6 sm:p-8 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-signal-soft">Also a CLI</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-mist-100">Gate CI on accurate instructions</h2>
            <p className="mt-3 max-w-md text-sm leading-6 text-mist-300">
              The same deterministic pipeline runs headless. Reports are JSON, exit codes are stable, and nothing is
              written back without an accepted correction.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <span className="chip">exit 0 · clean</span>
              <span className="chip">exit 2 · findings</span>
              <span className="chip">report.json</span>
            </div>
          </div>
          <pre className="code-block text-xs">
            <code>{`npm install
npm run build
npm run cli -- scan ./your-repo \\
  --fail-on warning \\
  --out report.json`}</code>
          </pre>
        </div>
      </section>

      <section className="rounded-xl border border-signal/30 bg-signal/5 p-6 sm:p-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-mist-100">Point it at a repository.</h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-mist-300">
              Runs locally, needs no account, and produces the same report every time. Start with the bundled sample or
              your own checkout.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-3">
            <Link href="/onboarding" className="btn-primary px-4 py-2.5">
              Start a scan
            </Link>
            <a href={REPO_URL} className="btn-ghost px-4 py-2.5" rel="noreferrer">
              GitHub
              <span aria-hidden="true">↗</span>
            </a>
            <a
              href={`${REPO_URL}/blob/main/COMMERCIAL.md`}
              className="px-1 py-2.5 text-sm font-medium text-mist-300 underline decoration-ink-700 underline-offset-4 hover:text-mist-100"
              rel="noreferrer"
            >
              Plans &amp; support
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}
