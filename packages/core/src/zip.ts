import { mkdir, writeFile } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import AdmZip from "adm-zip";
import { toPosix } from "./util.js";

export interface ZipExtractLimits {
  maxEntries: number;
  maxTotalBytes: number;
  maxEntryBytes: number;
}

export const DEFAULT_ZIP_LIMITS: ZipExtractLimits = {
  maxEntries: 5000,
  maxTotalBytes: 250 * 1024 * 1024,
  maxEntryBytes: 100 * 1024 * 1024,
};

export interface ZipExtractResult {
  filesExtracted: number;
  bytesExtracted: number;
  entriesSkipped: number;
}

interface ValidatedEntry {
  entry: AdmZip.IZipEntry;
  relPath: string;
  isDirectory: boolean;
  declaredSize: number;
}

function invalidWindowsName(name: string): boolean {
  // eslint-disable-next-line no-control-regex
  return /[<>:"|?*\u0000-\u001f]/.test(name) || /[. ]$/.test(name);
}

function validateEntryName(entryName: string): { relPath: string; isDirectory: boolean } {
  const raw = toPosix(entryName);
  if (!raw || raw.includes("\0")) throw new Error("Archive contains an empty or NUL-containing entry name");
  if (raw.startsWith("/") || /^[A-Za-z]:/.test(raw)) throw new Error(`Archive contains an absolute entry path: ${raw.slice(0, 80)}`);
  const isDirectory = raw.endsWith("/");
  const trimmed = isDirectory ? raw.replace(/\/+$/, "") : raw;
  const segments = trimmed.split("/");
  if (segments.length === 0) throw new Error("Archive contains an invalid directory entry name");
  for (const segment of segments) {
    if (!segment || segment === "." || segment === "..") {
      throw new Error(`Archive contains an unsafe path segment: ${raw.slice(0, 120)}`);
    }
    if (invalidWindowsName(segment)) {
      throw new Error(`Archive contains an unsupported file name: ${segment.slice(0, 100)}`);
    }
  }
  return { relPath: segments.join("/"), isDirectory };
}

/**
 * Safely extract a ZIP archive inside destDir. Every entry is validated before
 * any bytes are written: no absolute paths, no traversal, no symlinks, no
 * duplicates, and bounded entry count and uncompressed size.
 */
export async function extractZipSafely(
  zipPath: string,
  destDir: string,
  limits: Partial<ZipExtractLimits> = {},
): Promise<ZipExtractResult> {
  const effective: ZipExtractLimits = { ...DEFAULT_ZIP_LIMITS, ...limits };
  let zip: AdmZip;
  try {
    zip = new AdmZip(zipPath);
  } catch (error) {
    throw new Error(`Unable to open ZIP archive: ${error instanceof Error ? error.message : String(error)}`);
  }
  const entries = zip.getEntries();
  if (entries.length === 0) throw new Error("ZIP archive is empty");
  if (entries.length > effective.maxEntries) {
    throw new Error(`ZIP archive contains ${entries.length} entries, exceeding the limit of ${effective.maxEntries}`);
  }

  const destRoot = resolve(destDir);
  const validated: ValidatedEntry[] = [];
  const seen = new Set<string>();
  let declaredTotal = 0;

  for (const entry of entries) {
    const header = entry.header as unknown as { attr?: number; flags?: number; size?: number };
    const attr = header.attr ?? 0;
    const unixType = (attr >>> 16) & 0o170000;
    if (unixType === 0o120000) {
      throw new Error(`Archive contains a symbolic link entry, which is not supported: ${entry.entryName.slice(0, 120)}`);
    }
    if ((header.flags ?? 0) & 0x1) {
      throw new Error("Encrypted ZIP archives are not supported");
    }
    const { relPath, isDirectory } = validateEntryName(entry.entryName);
    if (seen.has(relPath)) throw new Error(`Archive contains duplicate entry path: ${relPath.slice(0, 120)}`);
    seen.add(relPath);
    const target = resolve(destRoot, relPath);
    const rel = relative(destRoot, target);
    if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
      throw new Error(`Archive entry escapes the extraction directory: ${relPath.slice(0, 120)}`);
    }
    const declaredSize = header.size ?? 0;
    if (declaredSize > effective.maxEntryBytes) {
      throw new Error(`Archive entry '${relPath.slice(0, 120)}' exceeds the per-file limit (${effective.maxEntryBytes} bytes)`);
    }
    declaredTotal += declaredSize;
    if (declaredTotal > effective.maxTotalBytes) {
      throw new Error(`ZIP archive uncompressed size exceeds the limit of ${effective.maxTotalBytes} bytes`);
    }
    validated.push({ entry, relPath, isDirectory: isDirectory || entry.isDirectory, declaredSize });
  }

  await mkdir(destRoot, { recursive: true });
  let filesExtracted = 0;
  let bytesExtracted = 0;
  let entriesSkipped = 0;
  for (const item of validated) {
    const target = resolve(destRoot, item.relPath);
    const rel = relative(destRoot, target);
    if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
      throw new Error(`Archive entry escapes the extraction directory: ${item.relPath.slice(0, 120)}`);
    }
    if (item.isDirectory) {
      await mkdir(target, { recursive: true });
      continue;
    }
    const data = item.entry.getData();
    if (data.length > effective.maxEntryBytes) {
      throw new Error(`Archive entry '${item.relPath.slice(0, 120)}' exceeds the per-file limit after decompression`);
    }
    bytesExtracted += data.length;
    if (bytesExtracted > effective.maxTotalBytes) {
      throw new Error(`ZIP archive uncompressed data exceeds the limit of ${effective.maxTotalBytes} bytes`);
    }
    await mkdir(resolve(target, ".."), { recursive: true });
    await writeFile(target, data);
    filesExtracted += 1;
  }
  if (filesExtracted === 0) throw new Error("ZIP archive contains no files");
  return { filesExtracted, bytesExtracted, entriesSkipped };
}
