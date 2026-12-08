import fs from "node:fs";
import path from "node:path";

// Helpers for Prism's packwiz-style mods/.index/<slug>.pw.toml files.
// Prism (toml++) writes literal strings ('...'); older files from this server
// use basic strings ("..."). Readers must accept both.

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Value of `key = '...'` / `key = "..."` / `key = 123`, optionally inside [section].
export function tomlValue(text: string, key: string, section?: string): string | undefined {
  let body = text;
  if (section) {
    const start = text.search(new RegExp(`^\\[${esc(section)}\\]\\s*$`, "m"));
    if (start < 0) return undefined;
    body = text.slice(start).split(/\r?\n/).slice(1).join("\n");
    const next = body.search(/^\[/m);
    if (next >= 0) body = body.slice(0, next);
  }
  const m = new RegExp(`^${esc(key)}\\s*=\\s*(?:'([^']*)'|"((?:[^"\\\\]|\\\\.)*)"|(\\d+))\\s*$`, "m").exec(body);
  if (!m) return undefined;
  if (m[1] !== undefined) return m[1];
  if (m[2] !== undefined) return JSON.parse(`"${m[2]}"`) as string;
  return m[3];
}

// Every filename tracked by an index file (Prism stores the name without .disabled).
export function trackedFileNames(indexDir: string): Set<string> {
  const out = new Set<string>();
  if (!fs.existsSync(indexDir)) return out;
  for (const name of fs.readdirSync(indexDir)) {
    if (!name.endsWith(".pw.toml")) continue;
    const f = tomlValue(fs.readFileSync(path.join(indexDir, name), "utf8"), "filename");
    if (f) out.add(f);
  }
  return out;
}

const q = (s: string) => JSON.stringify(s);
const arr = (a: string[]) => `[ ${a.map(q).join(", ")} ]`;

export interface PrismIndexEntry {
  slug: string;
  name: string;
  filename: string;
  side?: string;
  loaders?: string[];
  mcVersions?: string[];
  releaseType?: string;
  versionNumber?: string;
  download: { mode: string; url: string; hashFormat: string; hash: string };
  update: { modrinth: { modId: string; version: string } } | { curseforge: { fileId: number; projectId: number } };
}

// Same layout and keys Prism writes, so the Mods page shows the provider.
export function writePrismIndex(indexDir: string, e: PrismIndexEntry): string {
  fs.mkdirSync(indexDir, { recursive: true });
  const lines = [`filename = ${q(e.filename)}`, `name = ${q(e.name)}`, `side = ${q(e.side ?? "both")}`];
  if (e.loaders) lines.push(`x-prismlauncher-loaders = ${arr(e.loaders)}`);
  if (e.mcVersions) lines.push(`x-prismlauncher-mc-versions = ${arr(e.mcVersions)}`);
  if (e.releaseType) lines.push(`x-prismlauncher-release-type = ${q(e.releaseType)}`);
  if (e.versionNumber) lines.push(`x-prismlauncher-version-number = ${q(e.versionNumber)}`);
  lines.push(
    "",
    "[download]",
    `hash = ${q(e.download.hash)}`,
    `hash-format = ${q(e.download.hashFormat)}`,
    `mode = ${q(e.download.mode)}`,
    `url = ${q(e.download.url)}`,
    "",
  );
  if ("modrinth" in e.update) {
    lines.push("[update.modrinth]", `mod-id = ${q(e.update.modrinth.modId)}`, `version = ${q(e.update.modrinth.version)}`);
  } else {
    lines.push("[update.curseforge]", `file-id = ${e.update.curseforge.fileId}`, `project-id = ${e.update.curseforge.projectId}`);
  }
  const file = path.join(indexDir, `${e.slug}.pw.toml`);
  fs.writeFileSync(file, lines.join("\n") + "\n", "utf8");
  return file;
}
