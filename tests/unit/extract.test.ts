import { describe, expect, it } from "vitest";
import { extractInstructionFile } from "@ghostcheck/analyzer";

function extract(content: string, path = "AGENTS.md") {
  return extractInstructionFile({ path, kind: "agents_md", content });
}

describe("instruction extraction", () => {
  it("extracts commands, requirements, paths, frameworks and runtime versions with line numbers", () => {
    const content = [
      "# Agent instructions",
      "",
      "Use npm to install dependencies and run scripts.",
      "Run `npm run build` before submitting a pull request.",
      "Source code lives in the `src/` directory.",
      "Configuration is stored in `config/app.json`.",
      "Requires Node.js 22.",
      "This project is built with Next.js.",
    ].join("\n");
    const result = extract(content);
    const find = (predicate: (item: (typeof result.instructions)[number]) => boolean) => result.instructions.filter(predicate);

    const pm = find((item) => item.category === "package_manager" && item.value === "npm");
    expect(pm).toHaveLength(1);
    expect(pm[0]).toMatchObject({ lineStart: 3, lineEnd: 3, originalText: "Use npm to install dependencies and run scripts." });

    const build = find((item) => item.category === "build");
    expect(build.some((item) => item.value === "npm run build" && item.lineStart === 4)).toBe(true);

    const paths = find((item) => item.category === "path").map((item) => item.value);
    expect(paths).toContain("src/");
    expect(paths).toContain("config/app.json");

    const env = find((item) => item.category === "environment" && item.key === "node");
    expect(env).toHaveLength(1);
    expect(env[0]?.value).toBe("node@22.0.0");
    expect(env[0]?.data).toMatchObject({ runtime: "node", minVersion: "22.0.0", rawVersion: "22", rawOperator: "" });

    const frameworks = find((item) => item.category === "framework").map((item) => item.value);
    expect(frameworks).toContain("Next.js");
  });

  it("records operator and raw version separately for ranged runtime requirements", () => {
    const result = extract("Requires Node.js >=20.11 and Python 3.12.");
    const node = result.instructions.find((item) => item.category === "environment" && item.key === "node");
    const python = result.instructions.find((item) => item.category === "environment" && item.key === "python");
    expect(node?.data).toMatchObject({ rawVersion: "20.11", rawOperator: ">=", minVersion: "20.11.0" });
    expect(python?.data).toMatchObject({ rawVersion: "3.12", rawOperator: "", minVersion: "3.12.0" });
  });

  it("extracts shell commands from fenced code blocks and keeps locations", () => {
    const content = ["# Setup", "", "```bash", "pnpm install", "pnpm test -- --run", "```", "", "Then run `pnpm lint`."].join("\n");
    const result = extract(content);
    const values = result.instructions.filter((item) => item.category === "command" || item.category === "test" || item.category === "build").map((item) => `${item.value}@${item.lineStart}`);
    expect(values.some((entry) => entry.startsWith("pnpm install@4"))).toBe(true);
    expect(values.some((entry) => entry.startsWith("pnpm test") && entry.endsWith("@5"))).toBe(true);
    expect(values.some((entry) => entry.startsWith("pnpm lint") && entry.endsWith("@8"))).toBe(true);
  });

  it("parses convention rules with polarity and skips negated package manager requirements", () => {
    const result = extract("Use tabs for indentation.\nDo not use yarn in this repository.");
    const rule = result.rules.find((item) => item.domain === "indentation");
    expect(rule).toMatchObject({ domain: "indentation", polarity: "positive", lineStart: 1 });
    const yarn = result.instructions.find((item) => item.category === "package_manager" && item.key === "yarn");
    expect(yarn?.data).toMatchObject({ negated: true });
  });

  it("produces deterministic instruction ids for identical input", () => {
    const content = "Run `npm test`.\nUse npm for scripts.";
    const first = extract(content);
    const second = extract(content);
    expect(first.instructions.map((item) => item.id)).toEqual(second.instructions.map((item) => item.id));
    expect(new Set(first.instructions.map((item) => item.id)).size).toBe(first.instructions.length);
    for (const item of first.instructions) {
      expect(item.id).toMatch(/^ins-[0-9a-f]{10}$/);
      expect(item.lineStart).toBeGreaterThanOrEqual(1);
      expect(item.lineEnd).toBeGreaterThanOrEqual(item.lineStart);
      expect(item.extractionConfidence).toBeGreaterThan(0);
      expect(item.extractionConfidence).toBeLessThanOrEqual(1);
    }
  });

  it("summarizes the instruction file", () => {
    const result = extract("# Title\n\nRun `npm test`.\n");
    expect(result.summary.path).toBe("AGENTS.md");
    expect(result.summary.kind).toBe("agents_md");
    expect(result.summary.lines).toBe(3);
    expect(result.summary.title).toBe("Title");
    expect(result.summary.bytes).toBe(Buffer.byteLength("# Title\n\nRun `npm test`.\n", "utf8"));
    expect(result.instructions.length).toBeGreaterThan(0);
  });
});
