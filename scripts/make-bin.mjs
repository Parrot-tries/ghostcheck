import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const cli = resolve(root, "apps/cli/dist/index.js");
if (!existsSync(cli)) {
  throw new Error("CLI build output is missing: " + cli);
}
const content = readFileSync(cli, "utf8");
if (!content.startsWith("#!/usr/bin/env node")) {
  writeFileSync(cli, "#!/usr/bin/env node\n" + content, "utf8");
}
try {
  chmodSync(cli, 0o755);
} catch {
  // Windows does not use POSIX mode bits; npm creates the .cmd shim from the bin entry.
}
console.log("ghostcheck CLI bin ready");
