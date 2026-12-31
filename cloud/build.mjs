import { createHash } from "node:crypto";
import {
  rm,
  mkdir,
  readdir,
  cp,
  readFile,
  writeFile,
  copyFile,
} from "node:fs/promises";
import { build } from "esbuild";
await rm("dist", { recursive: true, force: true });
await mkdir("dist", { recursive: true });
for (const f of [
  "categories.js",
  "insights.js",
  "spending.js",
  "weekly.js",
  "outlook.js",
  "docs/app.js",
  "docs/style.css",
  "docs/connections.js",
  "docs/ledger.js",
  "app.webmanifest",
  "touch.png",
  "icon.png",
])
  await copyFile(f, "dist/" + f.replace("docs/", ""));
await cp("vendor", "dist/vendor", { recursive: true });
const html = (await readFile("index.html", "utf8"))
  .replace('<html lang="en">', '<html lang="en" data-cloud class="locked">')
  .replace("</head>", '<script defer src="access.js"></script></head>');
await writeFile("dist/index.html", html);
await copyFile("cloud/headers", "dist/_headers");
await build({
  entryPoints: ["cloud/access.js"],
  bundle: true,
  format: "iife",
  outfile: "dist/access.js",
  minify: true,
});

// Identify shipped software by its content, including Worker-only changes.
// The same code produces the same release, locally and on Workers Builds.
const { version, revision } = JSON.parse(await readFile("package.json", "utf8"));
if (!/^\d+\.\d+\.\d+$/.test(version))
  throw Error("Set a numeric release version");
const digest = createHash("sha256");
const files = (await readdir("dist", { recursive: true, withFileTypes: true }))
  .filter((f) => f.isFile() && f.name !== "version.json")
  .map((f) => f.parentPath.replaceAll("\\", "/") + "/" + f.name);
for (const path of [
  ...files,
  "cloud/worker.js",
  "cloud/plaid-setup.js",
  "cloud/interface.js",
  "cloud/auth.js",
  "cloud/store.js",
  "cloud/banks.js",
  "package-lock.json",
].sort()) {
  digest
    .update(path)
    .update("\0")
    .update(await readFile(path));
}
const release = version + "-" + (/^[a-f0-9]{12}$/.test(revision) ? revision : digest.digest("hex").slice(0, 12));
const page = html
  .replace("data-cloud ", 'data-cloud data-release="' + release + '" ')
  .replace(/(src|href)="([^"]+\.(?:js|css))"/g, '$1="$2?v=' + release + '"');
await writeFile("dist/index.html", page);
await writeFile(
  "dist/version.json",
  JSON.stringify({ app: "FINMAP", release }),
);
console.log("FINMAP release", release);
