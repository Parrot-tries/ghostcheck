import type { ReactNode } from "react";
import { RULES } from "@ghostcheck/shared";
import { CONFIG_LIMITS } from "@ghostcheck/core";
import { getStoredConfig } from "@/lib/server";
import { PageHeader } from "@/components/ui";
import { ConfigForm } from "@/components/ConfigForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Configuration" };

export default function ConfigPage(): ReactNode {
  const config = getStoredConfig();
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        eyebrow="Configuration"
        title="Scan defaults for this instance"
        description="These settings are persisted in SQLite and passed to newly started dashboard scans. Each generated report embeds the effective configuration used at scan time."
      />
      <ConfigForm
        initialConfig={config}
        rules={RULES}
        limits={{
          maxFiles: { ...CONFIG_LIMITS.maxFiles },
          maxTotalBytes: { ...CONFIG_LIMITS.maxTotalBytes },
          maxFileBytes: { ...CONFIG_LIMITS.maxFileBytes },
          maxDurationMs: { ...CONFIG_LIMITS.maxDurationMs },
        }}
      />
    </div>
  );
}
