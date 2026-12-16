import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const productRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

export function fixturePath(name: string): string {
  return join(productRoot, "tests", "fixtures", name);
}

const baseTmp = join(tmpdir(), "ghostcheck-unit-tests");

export function makeTempDir(prefix = "case"): string {
  mkdirSync(baseTmp, { recursive: true });
  return mkdtempSync(join(baseTmp, `${prefix}-`));
}

export function copyFixture(name: string): string {
  const dir = makeTempDir(name);
  cpSync(fixturePath(name), dir, { recursive: true });
  return dir;
}

export function removeDir(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

export function writeFiles(root: string, files: Record<string, string>): void {
  for (const [relPath, content] of Object.entries(files)) {
    const abs = join(root, relPath);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content, "utf8");
  }
}

export function git(cwd: string, args: string[]): string {
  return execFileSync("git", ["-C", cwd, "-c", "core.autocrlf=false", "-c", "commit.gpgsign=false", ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "GHOSTCHECK Test",
      GIT_AUTHOR_EMAIL: "test@example.invalid",
      GIT_COMMITTER_NAME: "GHOSTCHECK Test",
      GIT_COMMITTER_EMAIL: "test@example.invalid",
      GIT_CONFIG_NOSYSTEM: "1",
    },
  });
}

export function initGitRepo(dir: string): void {
  git(dir, ["init", "-q", "-b", "main"]);
  git(dir, ["config", "user.name", "GHOSTCHECK Test"]);
  git(dir, ["config", "user.email", "test@example.invalid"]);
  git(dir, ["config", "commit.gpgsign", "false"]);
}

export function commitAll(dir: string, message: string, date?: string): string {
  git(dir, ["add", "-A"]);
  const args = ["commit", "-q", "-m", message];
  const env = date ? { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : process.env;
  execFileSync("git", ["-C", dir, "-c", "core.autocrlf=false", "-c", "commit.gpgsign=false", ...args], {
    encoding: "utf8",
    env: {
      ...env,
      GIT_AUTHOR_NAME: "GHOSTCHECK Test",
      GIT_AUTHOR_EMAIL: "test@example.invalid",
      GIT_COMMITTER_NAME: "GHOSTCHECK Test",
      GIT_COMMITTER_EMAIL: "test@example.invalid",
      GIT_CONFIG_NOSYSTEM: "1",
    },
  });
  return git(dir, ["rev-parse", "HEAD"]).trim();
}
