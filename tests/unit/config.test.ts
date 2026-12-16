import { afterEach, describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  CONFIG_LIMITS,
  ConfigError,
  DEFAULT_CONFIG,
  loadConfigFile,
  resolveConfig,
} from "@ghostcheck/core";
import { makeTempDir, removeDir } from "./helpers.js";

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length > 0) removeDir(dirs.pop()!);
});

describe("resolveConfig", () => {
  it("returns independent defaults for empty input", () => {
    const first = resolveConfig(null);
    expect(first).toEqual(DEFAULT_CONFIG);
    first.disabledRules.push("path-missing");
    first.ignore.push("vendor/");
    const second = resolveConfig(null);
    expect(second.disabledRules).toEqual([]);
    expect(second.ignore).toEqual([]);
  });

  it("deduplicates ignore entries and disabled rules", () => {
    const config = resolveConfig({
      disabledRules: ["path-missing", "path-missing", "outdated-documentation"],
      ignore: ["vendor/", " vendor/ ", "generated/**"],
    });
    expect(config.disabledRules).toEqual(["path-missing", "outdated-documentation"]);
    expect(config.ignore).toEqual(["vendor/", "generated/**"]);
  });

  it("rejects unknown disabled rules with ConfigError", () => {
    expect(() => resolveConfig({ disabledRules: ["not-a-real-rule"] })).toThrow(ConfigError);
    expect(() => resolveConfig({ disabledRules: ["not-a-real-rule"] })).toThrow(/disabledRules references unknown rule 'not-a-real-rule'/);
  });

  it("rejects unknown severity override rules and invalid severities", () => {
    expect(() => resolveConfig({ severityOverrides: { nope: "CRITICAL" } })).toThrow(ConfigError);
    expect(() => resolveConfig({ severityOverrides: { "path-missing": "LOUD" } })).toThrow(ConfigError);
    expect(resolveConfig({ severityOverrides: { "path-missing": "CRITICAL" } }).severityOverrides).toEqual({ "path-missing": "CRITICAL" });
  });

  it("rejects unknown top-level fields", () => {
    expect(() => resolveConfig({ unknownField: true })).toThrow(ConfigError);
  });

  it("rejects numeric limits outside supported ranges and accepts boundary values", () => {
    expect(() => resolveConfig({ maxFiles: 0 })).toThrow(ConfigError);
    expect(() => resolveConfig({ maxFiles: 1.5 })).toThrow(ConfigError);
    expect(() => resolveConfig({ maxTotalBytes: 1 })).toThrow(ConfigError);
    expect(() => resolveConfig({ maxFileBytes: 1 })).toThrow(ConfigError);
    expect(() => resolveConfig({ maxDurationMs: 1 })).toThrow(ConfigError);
    expect(() => resolveConfig({ maxFiles: 9_999_999, maxTotalBytes: 9_999_999_999, maxFileBytes: 9_999_999_999, maxDurationMs: 9_999_999_999 })).toThrow(ConfigError);
    const low = resolveConfig({
      maxFiles: CONFIG_LIMITS.maxFiles.min,
      maxTotalBytes: CONFIG_LIMITS.maxTotalBytes.min,
      maxFileBytes: CONFIG_LIMITS.maxFileBytes.min,
      maxDurationMs: CONFIG_LIMITS.maxDurationMs.min,
    });
    expect(low.maxFiles).toBe(CONFIG_LIMITS.maxFiles.min);
    expect(low.maxTotalBytes).toBe(CONFIG_LIMITS.maxTotalBytes.min);
    expect(low.maxFileBytes).toBe(CONFIG_LIMITS.maxFileBytes.min);
    expect(low.maxDurationMs).toBe(CONFIG_LIMITS.maxDurationMs.min);
    const high = resolveConfig({
      maxFiles: CONFIG_LIMITS.maxFiles.max,
      maxTotalBytes: CONFIG_LIMITS.maxTotalBytes.max,
      maxFileBytes: CONFIG_LIMITS.maxFileBytes.max,
      maxDurationMs: CONFIG_LIMITS.maxDurationMs.max,
    });
    expect(high.maxFiles).toBe(CONFIG_LIMITS.maxFiles.max);
    expect(high.maxTotalBytes).toBe(CONFIG_LIMITS.maxTotalBytes.max);
    expect(high.maxFileBytes).toBe(CONFIG_LIMITS.maxFileBytes.max);
    expect(high.maxDurationMs).toBe(CONFIG_LIMITS.maxDurationMs.max);
  });
});

describe("loadConfigFile", () => {
  it("returns defaults when the repository has no config file", async () => {
    const dir = makeTempDir("cfg-none");
    dirs.push(dir);
    const loaded = await loadConfigFile(dir);
    expect(loaded.path).toBeNull();
    expect(loaded.config).toEqual(DEFAULT_CONFIG);
  });

  it("loads .ghostcheck.json from the repository root", async () => {
    const dir = makeTempDir("cfg-repo");
    dirs.push(dir);
    writeFileSync(join(dir, ".ghostcheck.json"), JSON.stringify({ disabledRules: ["duplicate-instruction"], gitHistory: false, maxFiles: 42 }));
    const loaded = await loadConfigFile(dir);
    expect(loaded.path).toBe(join(dir, ".ghostcheck.json"));
    expect(loaded.path?.endsWith(".ghostcheck.json")).toBe(true);
    expect(loaded.config.disabledRules).toEqual(["duplicate-instruction"]);
    expect(loaded.config.gitHistory).toBe(false);
    expect(loaded.config.maxFiles).toBe(42);
  });

  it("loads an explicit config path and reports malformed JSON as ConfigError", async () => {
    const dir = makeTempDir("cfg-explicit");
    dirs.push(dir);
    writeFileSync(join(dir, "custom.json"), JSON.stringify({ gitHistory: false }));
    const loaded = await loadConfigFile(dir, "custom.json");
    expect(loaded.config.gitHistory).toBe(false);
    writeFileSync(join(dir, "broken.json"), "{ not json");
    await expect(loadConfigFile(dir, "broken.json")).rejects.toBeInstanceOf(ConfigError);
    await expect(loadConfigFile(dir, "missing.json")).rejects.toBeInstanceOf(ConfigError);
  });
});
