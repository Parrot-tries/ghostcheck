# GHOSTCHECK Prior Art

Research covered public conventions, linters, documentation tooling, repository analyzers, and commercial code-intelligence products. This records overlap honestly. It is engineering research, not a patent search or legal advice.

## Instruction conventions

### AGENTS.md

- Source: <https://agents.md/>
- Capability: a shared Markdown file where repositories describe build/test/style guidance for AI coding agents.
- Overlap: GHOSTCHECK treats AGENTS.md as a first-class instruction file and extracts directives with line locations.
- Difference: the convention defines a place to write instructions. GHOSTCHECK checks whether those instructions agree with the repository they describe.

### Claude Code memory files (CLAUDE.md)

- Source: <https://docs.anthropic.com/en/docs/claude-code/memory>
- Capability: project and user memory files that shape coding-agent behavior.
- Overlap: CLAUDE.md is discovered and parsed like other agent instructions.
- Difference: GHOSTCHECK does not run an agent; it audits the documents.

### GitHub Copilot custom instructions and Cursor rules

- Sources: <https://docs.github.com/en/copilot/how-tos/configure-custom-instructions>, <https://docs.cursor.com/context/rules>
- Capability: repository-scoped instruction files.
- Overlap: `.github/copilot-instructions.md`, `.github/instructions/**`, `.cursor/rules/**`, and related files are recognized.
- Difference: GHOSTCHECK compares them to manifests, configs, and Git history.

## Documentation and prose linters

### markdownlint / markdownlint-cli2

- Source: <https://github.com/DavidAnson/markdownlint>
- Capability: Markdown style and structure rules.
- Overlap: both analyze Markdown instruction files.
- Difference: markdownlint checks formatting. GHOSTCHECK checks semantic consistency with repository facts.

### Vale

- Source: <https://vale.sh/>
- Capability: prose linting with style rules and custom vocabularies.
- Overlap: rule-based analysis of documentation.
- Difference: Vale enforces editorial style. GHOSTCHECK compares documented commands, paths, frameworks, package managers, and environments to the repository.

### textlint

- Source: <https://textlint.github.io/>
- Capability: pluggable natural-language linting.
- Overlap: deterministic prose checks.
- Difference: textlint rules are language/style oriented; GHOSTCHECK rules are repository-evidence oriented.

## Link and reference checkers

### lychee / markdown-link-check

- Sources: <https://github.com/lycheeverse/lychee>, <https://github.com/tcort/markdown-link-check>
- Capability: detect broken links in Markdown.
- Overlap: both detect documented references that no longer resolve.
- Difference: link checkers cover URLs and file links. GHOSTCHECK also compares package managers, frameworks, commands, environment versions, and Git-deleted components.

## Repository and dependency analyzers

### Dependabot / Renovate

- Sources: <https://docs.github.com/en/code-security/dependabot>, <https://docs.renovatebot.com/>
- Capability: dependency update automation.
- Overlap: both reason about manifests and lockfiles.
- Difference: these update dependencies. GHOSTCHECK checks whether documentation still matches the dependency and tooling reality.

### Sourcegraph / CodeQL / Semgrep

- Sources: <https://sourcegraph.com/>, <https://codeql.github.com/>, <https://semgrep.dev/>
- Capability: code search, semantic code analysis, security scanning.
- Overlap: repository-wide analysis with findings.
- Difference: they analyze code behavior/security. GHOSTCHECK analyzes the consistency of AI-agent instructions against repository evidence.

### GitHub repository insight and dependency graph

- Source: <https://docs.github.com/en/code-security/supply-chain-security>
- Capability: dependency and repository metadata views.
- Overlap: facts about manifests and dependencies.
- Difference: hosted metadata views; GHOSTCHECK produces local, evidence-linked instruction findings.

## AI-agent configuration management

### Rule synchronization tools and dotfile managers

- Examples: repository templates, symlinked agent-rule collections, "awesome-cursorrules"-style collections.
- Capability: distribute and share instruction files.
- Overlap: both concern agent instruction content.
- Difference: distribution tools copy or generate instructions; GHOSTCHECK audits them against the target repository. It does not claim to be the first collection of rules.

## Differentiation

The implemented combination is:

1. discovery of agent instruction files plus READMEs, contributing guides, and project docs;
2. structured extraction with source line ranges and categories;
3. repository facts from manifests, lockfiles, configs, dependencies, scripts, and environment declarations;
4. ten deterministic consistency rules spanning paths, configs, commands, package managers, frameworks, duplicates, contradictions, staleness, environments, and removed components;
5. evidence, confidence, and suggested corrections on every finding;
6. review workflow and patch export against scan-time snapshots;
7. bounded local Git history signals;
8. one schema-versioned JSON report shared by web and CLI.

No reviewed tool combines all eight for AI-agent instructions. That is product positioning, not a patent claim.

## Unverified claims and open questions

- No formal study measures GHOSTCHECK's precision/recall against human review.
- No exhaustive survey of every agent vendor's instruction format is claimed.
- Rule thresholds are heuristic and may misfire on unusual repository layouts.
- Commercial/product capabilities were taken from public documentation; no reverse engineering was performed.
- Patent databases were not exhaustively searched.
