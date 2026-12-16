import type { ReactNode } from "react";
import { PageHeader } from "@/components/ui";
import { ScanLauncher } from "@/components/ScanLauncher";

export const metadata = { title: "New scan" };

export default function OnboardingPage(): ReactNode {
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="Onboarding"
        title="Scan a repository"
        description="Point GHOSTCHECK at a local repository directory on this machine, or upload a ZIP archive. Uploaded archives are extracted with path and size checks and never inspect Git history."
      />
      <ScanLauncher />
      <div className="panel mt-6 p-5 text-sm leading-6 text-mist-300">
        <h2 className="font-semibold text-mist-100">What happens next</h2>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-mist-300">
          <li>The repository is added to the local SQLite store and a queued scan record is created.</li>
          <li>The scanner ingests files, extracts instructions, inspects optional Git metadata, computes repository facts, and runs the deterministic rule engine.</li>
          <li>The scan page polls the server for real progress and lets you cancel before completion.</li>
          <li>Completed scans expose findings, instruction explorer, graph, JSON report, review actions, and patch export.</li>
        </ol>
        <p className="mt-3 text-xs text-mist-400">
          The server never executes repository scripts or build commands. A local directory scan reads files only. The browser does not send local paths to
          any third-party service.
        </p>
      </div>
    </div>
  );
}
