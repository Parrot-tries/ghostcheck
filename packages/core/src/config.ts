import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { configFileSchema, configPatchSchema, formatZodError, RULE_IDS } from "@ghostcheck/shared";
import type { GhostcheckConfig, Severity } from "@ghostcheck/shared";
import { clampInt } from "./util.js";

export const DEFAULT_CONFIG: GhostcheckConfig = {
  disabledRules: [],
  severityOverrides: {},
  ignore: [],
  maxFiles: 5000,
  maxTotalBytes: 25 * 1024 * 1024,
  maxFileBytes: 1024 * 1024,
  maxDurationMs: 30_000,
  gitHistory: true,
};

export const CONFIG_LIMITS = {
  maxFiles: { min: 1, max: 50_000 },
  maxTotalBytes: { min: 1024, max: 500 * 1024 * 1024 },
  maxFileBytes: { min: 256, max: 10 * 1024 * 1024 },
  maxDurationMs: { min: 100, max: 10 * 60 * 1000 },
} as const;

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export function resolveConfig(patch: Record<string, unknown> | undefined | null): GhostcheckConfig {
  if (!patch) return { ...DEFAULT_CONFIG, disabledRules: [], severityOverrides: {}, ignore: [] };
  const parsed = configPatchSchema.safeParse(patch);
  if (!parsed.success) {
    throw new ConfigError("Invalid GHOSTCHECK configuration: " + formatZodError(parsed.error));
  }
  const p = parsed.data;
  const severityOverrides: Record<string, Severity> = {};
  for (const [rule, severity] of Object.entries(p.severityOverrides ?? {})) {
    if (!RULE_IDS.includes(rule)) {
      throw new ConfigError(`Invalid GHOSTCHECK configuration: severityOverrides references unknown rule '${rule}'`);
    }
    severityOverrides[rule] = severity;
  }
  const disabledRules: string[] = [];
  for (const rule of p.disabledRules ?? []) {
    if (!RULE_IDS.includes(rule)) {
      throw new ConfigError(`Invalid GHOSTCHECK configuration: disabledRules references unknown rule '${rule}'`);
    }
    if (!disabledRules.includes(rule)) disabledRules.push(rule);
  }
  return {
    disabledRules,
    severityOverrides,
    ignore: Array.from(new Set((p.ignore ?? []).map((entry) => entry.trim()).filter(Boolean))),
    maxFiles: clampInt(p.maxFiles ?? DEFAULT_CONFIG.maxFiles, CONFIG_LIMITS.maxFiles.min, CONFIG_LIMITS.maxFiles.max),
    maxTotalBytes: clampInt(
      p.maxTotalBytes ?? DEFAULT_CONFIG.maxTotalBytes,
      CONFIG_LIMITS.maxTotalBytes.min,
      CONFIG_LIMITS.maxTotalBytes.max,
    ),
    maxFileBytes: clampInt(
      p.maxFileBytes ?? DEFAULT_CONFIG.maxFileBytes,
      CONFIG_LIMITS.maxFileBytes.min,
      CONFIG_LIMITS.maxFileBytes.max,
    ),
    maxDurationMs: clampInt(
      p.maxDurationMs ?? DEFAULT_CONFIG.maxDurationMs,
      CONFIG_LIMITS.maxDurationMs.min,
      CONFIG_LIMITS.maxDurationMs.max,
    ),
    gitHistory: p.gitHistory ?? DEFAULT_CONFIG.gitHistory,
  };
}

export async function loadConfigFile(rootDir: string, explicitPath?: string): Promise<{ config: GhostcheckConfig; path: string | null }> {
  const candidates = explicitPath ? [resolve(rootDir, explicitPath)] : [resolve(rootDir, ".ghostcheck.json")];
  for (const candidate of candidates) {
    let raw: string;
    try {
      raw = await readFile(candidate, "utf8");
    } catch (error) {
      if (explicitPath) {
        throw new ConfigError(`Unable to read config file ${candidate}: ${error instanceof Error ? error.message : String(error)}`);
      }
      continue;
    }
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch (error) {
      throw new ConfigError(`Config file ${candidate} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
    const parsed = configFileSchema.safeParse(data);
    if (!parsed.success) {
      throw new ConfigError(`Invalid config file ${candidate}: ${formatZodError(parsed.error)}`);
    }
    return { config: resolveConfig(parsed.data as Record<string, unknown>), path: candidate };
  }
  return { config: resolveConfig(null), path: null };
}
