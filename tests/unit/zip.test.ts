import { afterEach, describe, expect, it } from "vitest";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import AdmZip from "adm-zip";
import { extractZipSafely } from "@ghostcheck/core";
import { makeTempDir, removeDir, writeFiles } from "./helpers.js";

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length > 0) removeDir(dirs.pop()!);
});

function tempCase(): string {
  const dir = makeTempDir("zip");
  dirs.push(dir);
  return dir;
}

function writeZip(dir: string, name: string, build: (zip: AdmZip) => void): string {
  const zip = new AdmZip();
  build(zip);
  const zipPath = join(dir, name);
  writeFileSync(zipPath, zip.toBuffer());
  return zipPath;
}

describe("extractZipSafely", () => {
  it("extracts a normal archive with nested directories and reports counts", async () => {
    const dir = tempCase();
    const zipPath = writeZip(dir, "ok.zip", (zip) => {
      zip.addFile("AGENTS.md", Buffer.from("# Agents\n"));
      zip.addFile("src/index.ts", Buffer.from("export const x = 1;\n"));
      zip.addFile("src/", Buffer.alloc(0));
    });
    const dest = join(dir, "out");
    const result = await extractZipSafely(zipPath, dest);
    expect(result).toMatchObject({ filesExtracted: 2, bytesExtracted: Buffer.byteLength("# Agents\n") + Buffer.byteLength("export const x = 1;\n") });
    expect(readFileSync(join(dest, "AGENTS.md"), "utf8")).toBe("# Agents\n");
    expect(readFileSync(join(dest, "src", "index.ts"), "utf8")).toBe("export const x = 1;\n");
  });

  it("rejects path traversal entries and writes nothing outside the destination", async () => {
    const dir = tempCase();
    const zipPath = writeZip(dir, "traversal.zip", (zip) => {
      zip.addFile("placeholder.txt", Buffer.from("owned"));
      zip.getEntries()[0]!.entryName = "../evil.txt";
    });
    const dest = join(dir, "nested", "out");
    await expect(extractZipSafely(zipPath, dest)).rejects.toThrow(/unsafe path segment/);
    expect(existsSync(join(dir, "nested", "evil.txt"))).toBe(false);
    expect(existsSync(dest)).toBe(false);
  });

  it("rejects absolute, drive-letter and backslash traversal entry names", async () => {
    const dir = tempCase();
    const absolute = writeZip(dir, "abs.zip", (zip) => {
      zip.addFile("placeholder.txt", Buffer.from("x"));
      zip.getEntries()[0]!.entryName = "/etc/evil.txt";
    });
    await expect(extractZipSafely(absolute, join(dir, "abs-out"))).rejects.toThrow(/absolute entry path/);

    const drive = writeZip(dir, "drive.zip", (zip) => {
      zip.addFile("placeholder.txt", Buffer.from("x"));
      zip.getEntries()[0]!.entryName = "C:/Windows/evil.txt";
    });
    await expect(extractZipSafely(drive, join(dir, "drive-out"))).rejects.toThrow(/absolute entry path/);

    const backslash = writeZip(dir, "backslash.zip", (zip) => {
      zip.addFile("placeholder.txt", Buffer.from("x"));
      zip.getEntries()[0]!.entryName = "..\\..\\evil.txt";
    });
    await expect(extractZipSafely(backslash, join(dir, "backslash-out"))).rejects.toThrow(/unsafe path segment/);
  });

  it("rejects symbolic link entries", async () => {
    const dir = tempCase();
    const zipPath = writeZip(dir, "symlink.zip", (zip) => {
      const entry = zip.addFile("link.txt", Buffer.from("/etc/passwd"));
      entry.header.attr = (0o120777 << 16) >>> 0;
    });
    await expect(extractZipSafely(zipPath, join(dir, "out"))).rejects.toThrow(/symbolic link/);
  });

  it("enforces entry count, per-entry size and total size limits", async () => {
    const dir = tempCase();
    const many = writeZip(dir, "many.zip", (zip) => {
      for (let i = 0; i < 6; i += 1) zip.addFile(`f${i}.txt`, Buffer.from("x"));
    });
    await expect(extractZipSafely(many, join(dir, "many-out"), { maxEntries: 5 })).rejects.toThrow(/contains 6 entries, exceeding the limit of 5/);

    const big = writeZip(dir, "big.zip", (zip) => {
      zip.addFile("big.bin", Buffer.alloc(2048, 7));
    });
    await expect(extractZipSafely(big, join(dir, "big-out"), { maxEntryBytes: 1024, maxTotalBytes: 1024 * 1024 })).rejects.toThrow(/per-file limit/);

    const total = writeZip(dir, "total.zip", (zip) => {
      zip.addFile("a.txt", Buffer.alloc(700, 1));
      zip.addFile("b.txt", Buffer.alloc(700, 2));
    });
    await expect(extractZipSafely(total, join(dir, "total-out"), { maxEntryBytes: 1024, maxTotalBytes: 1000 })).rejects.toThrow(/uncompressed size exceeds/);
  });

  it("rejects archives with only directories and malformed files", async () => {
    const dir = tempCase();
    const empty = writeZip(dir, "dirs-only.zip", (zip) => {
      zip.addFile("empty/", Buffer.alloc(0));
    });
    await expect(extractZipSafely(empty, join(dir, "out"))).rejects.toThrow(/contains no files/);

    const bogusPath = join(dir, "bogus.zip");
    writeFileSync(bogusPath, "this is not a zip archive");
    await expect(extractZipSafely(bogusPath, join(dir, "bogus-out"))).rejects.toThrow(/Unable to open ZIP archive/);

    const dest = join(dir, "ok-out");
    writeFiles(dir, { "fine.txt": "ok" });
    const fine = writeZip(dir, "fine.zip", (zip) => zip.addFile("fine.txt", Buffer.from("fine")));
    const result = await extractZipSafely(fine, dest);
    expect(result.filesExtracted).toBe(1);
    expect(readFileSync(join(dest, "fine.txt"), "utf8")).toBe("fine");
  });
});
