import type { Severity } from "./types.js";

export interface RuleDefinition {
  id: string;
  family: string;
  title: string;
  defaultSeverity: Severity;
  description: string;
}

export const RULES: readonly RuleDefinition[] = [
  {
    id: "path-missing",
    family: "path",
    title: "Referenced path does not exist",
    defaultSeverity: "WARNING",
    description: "An instruction references a repository path that is absent from the scanned snapshot and was not shown to be removed by Git history.",
  },
  {
    id: "missing-config",
    family: "config",
    title: "Referenced configuration file is missing",
    defaultSeverity: "WARNING",
    description: "An instruction points at a configuration file that is not present in the scanned repository.",
  },
  {
    id: "command-tooling-mismatch",
    family: "command",
    title: "Command cannot be reconciled with detected tooling",
    defaultSeverity: "WARNING",
    description: "A documented command invokes a tool or package manager that has no matching manifest, dependency, or configuration evidence.",
  },
  {
    id: "package-manager-mismatch",
    family: "package-manager",
    title: "Package-manager requirement conflicts with repository evidence",
    defaultSeverity: "WARNING",
    description: "Instructions prescribe a package manager while lockfiles, manifest metadata, or another instruction point to a different one.",
  },
  {
    id: "framework-mismatch",
    family: "framework",
    title: "Documented framework requirement lacks repository evidence",
    defaultSeverity: "WARNING",
    description: "Instructions state a framework requirement that is not supported by dependencies or configuration files in the repository.",
  },
  {
    id: "duplicate-instruction",
    family: "duplicate",
    title: "Duplicate instruction",
    defaultSeverity: "NOTICE",
    description: "The same normalized instruction appears more than once across instruction files.",
  },
  {
    id: "contradictory-requirement",
    family: "contradiction",
    title: "Contradictory documented requirements",
    defaultSeverity: "CRITICAL",
    description: "Two directives state incompatible requirements for the same subject (for example, use npm versus use pnpm).",
  },
  {
    id: "outdated-documentation",
    family: "documentation",
    title: "Documentation may be outdated relative to repository history",
    defaultSeverity: "NOTICE",
    description: "Git history shows that a manifest or build configuration changed after the instruction file was last modified.",
  },
  {
    id: "environment-mismatch",
    family: "environment",
    title: "Documented environment requirement conflicts with configuration",
    defaultSeverity: "WARNING",
    description: "A documented runtime or language version contradicts repository engine/version configuration or another documented requirement.",
  },
  {
    id: "removed-component",
    family: "history",
    title: "Instruction references a component removed or renamed in Git history",
    defaultSeverity: "CRITICAL",
    description: "A referenced path was deleted or renamed in the inspected Git history.",
  },
] as const;

export const RULE_IDS: readonly string[] = RULES.map((r) => r.id);

export function getRule(id: string): RuleDefinition | undefined {
  return RULES.find((r) => r.id === id);
}
