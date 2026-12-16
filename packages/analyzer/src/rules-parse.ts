export type RuleDomain = "package-manager" | "indentation" | "quotes" | "semicolons" | "module-system";
export type RulePolarity = "positive" | "negative";

export interface RuleStatement {
  domain: RuleDomain;
  object: string;
  polarity: RulePolarity;
  filePath: string;
  lineStart: number;
  lineEnd: number;
  originalText: string;
}

const NEGATIVE_PREFIX =
  /\b(?:do\s+not|don['’]t|never|avoid|stop\s+using|no\s+longer|instead\s+of|rather\s+than|without|not|omit|no)\s+(?:(?:to\s+)?use\s+|using\s+|the\s+|any\s+)?$/i;

const POSITIVE_PREFIX =
  /\b(?:use|uses|using|prefer(?:s|red)?|require(?:s|d)?|must\s+use|should\s+use|always\s+use|only\s+use|install\s+with|run\s+with|managed\s+with|package\s+manager(?:\s+is|\s*:)?|go\s+with|choose|adopt(?:ed)?|enforce(?:s|d)?|with)\s+(?:the\s+|a\s+|an\s+|only\s+|strictly\s+)?(?:\d+\s+)?$/i;

interface TargetDef {
  domain: RuleDomain;
  regex: RegExp;
  canonical: (match: RegExpExecArray) => string;
}

const TARGETS: readonly TargetDef[] = [
  {
    domain: "package-manager",
    regex: /\b(npm|pnpm|yarn|bun|pip3?|poetry|uv|cargo|bundler)\b/gi,
    canonical: (m) => {
      const token = (m[1] ?? "").toLowerCase();
      if (token === "pip3") return "pip";
      if (token === "bundle" || token === "bundler") return "bundler";
      return token;
    },
  },
  {
    domain: "indentation",
    regex: /\b(tabs?|spaces?)\b/gi,
    canonical: (m) => {
      const token = (m[1] ?? "").toLowerCase();
      return token.startsWith("tab") ? "tabs" : "spaces";
    },
  },
  {
    domain: "quotes",
    regex: /\b(single[\s-]+quotes?|double[\s-]+quotes?)\b/gi,
    canonical: (m) => {
      const token = (m[1] ?? "").toLowerCase().replace(/[\s-]+/g, "-");
      return token.startsWith("single") ? "single-quotes" : "double-quotes";
    },
  },
  {
    domain: "semicolons",
    regex: /\b(semicolons?)\b/gi,
    canonical: () => "semicolons",
  },
  {
    domain: "module-system",
    regex: /\b(ES\s*modules?|ESM|CommonJS|CJS)\b/gi,
    canonical: (m) => {
      const token = (m[1] ?? "").toLowerCase();
      if (token === "commonjs" || token === "cjs") return "commonjs";
      return "esm";
    },
  },
];

export function ruleStatementsFromText(
  text: string,
  filePath: string,
  lineStart: number,
  lineEnd: number,
  originalText: string,
): RuleStatement[] {
  const sanitized = text.replace(/[*_~]/g, "").replace(/[`]/g, "");
  const statements: RuleStatement[] = [];
  const seen = new Set<string>();
  for (const target of TARGETS) {
    const regex = new RegExp(target.regex.source, target.regex.flags);
    let match: RegExpExecArray | null;
    while ((match = regex.exec(sanitized)) !== null) {
      const index = match.index;
      const prefix = sanitized.slice(Math.max(0, index - 80), index);
      const negative = NEGATIVE_PREFIX.test(prefix);
      const positive = !negative && POSITIVE_PREFIX.test(prefix);
      if (!negative && !positive) continue;
      const object = target.canonical(match);
      const polarity: RulePolarity = negative ? "negative" : "positive";
      const key = `${target.domain}|${object}|${polarity}`;
      if (seen.has(key)) continue;
      seen.add(key);
      statements.push({
        domain: target.domain,
        object,
        polarity,
        filePath,
        lineStart,
        lineEnd,
        originalText,
      });
    }
  }
  return statements;
}
