// Renames an EAS-built APK and publishes it for the /download page.
//   npm run apk -- "C:\Users\you\Downloads\application-46a45ba4-....apk"
//   npm run apk -- ./application-xxxx.apk --version 1.0.1
//   npm run apk -- ./application-xxxx.apk --url https://github.com/<you>/<repo>/releases/download/v1.0.0/Margarakshak-1.0.0.apk
// It copies the file to public/downloads/Margarakshak-<version>.apk, then writes public/downloads/latest.json
// (size and SHA-256 are computed from the real file, nothing is typed by hand).
import { createHash } from "node:crypto";
import { createReadStream, copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const input = args.find((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--")));

if (!input || !existsSync(input)) {
  console.error("Usage: npm run apk -- <path-to-downloaded.apk> [--version 1.0.0] [--url https://...]");
  process.exit(1);
}

let version = flag("version");
if (!version) {
  try { version = JSON.parse(readFileSync(resolve(root, "../../LocationShare/app.json"), "utf8")).expo.version; } catch { /* fall through */ }
}
version ||= "1.0.0";

const file = `Margarakshak-${version}.apk`;
const url = flag("url");
const outDir = join(root, "public", "downloads");
mkdirSync(outDir, { recursive: true });
// With --url the APK is hosted elsewhere (e.g. a GitHub Release), so it is NOT copied into the site.
const dest = url ? input : join(outDir, file);
if (!url) copyFileSync(input, dest);

const size = statSync(dest).size;
const sha256 = await new Promise((ok, fail) => {
  const h = createHash("sha256");
  createReadStream(dest).on("data", (c) => h.update(c)).on("end", () => ok(h.digest("hex"))).on("error", fail);
});

const manifest = { available: true, version, file, size, sha256, updatedAt: new Date().toISOString(), ...(url ? { url } : {}) };
writeFileSync(join(outDir, "latest.json"), JSON.stringify(manifest, null, 2) + "\n");

console.log(`Published ${file}  (${(size / 1048576).toFixed(1)} MB)`);
console.log(`SHA-256 ${sha256}`);
if (url) console.log(`Hosted at ${url}. Upload the file to that release under the exact name ${file}.`);
else if (size > 95 * 1048576) console.warn("\nOver ~95 MB: most static hosts reject this. Host it on a GitHub Release and re-run with --url <asset link>.");
