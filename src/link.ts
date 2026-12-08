import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { instanceDir, type PrismConfig } from "./config.js";
import { getCfModsByIds, hasCfKey, lookupCfFingerprints, writeCfIndexFile } from "./curseforge.js";
import { writeIndexFile, type MrVersion } from "./modrinth.js";
import { trackedFileNames } from "./pwtoml.js";
import { audit, requireWritable } from "./safety.js";

// link_mods: give "Unknown provider" jars (no mods/.index entry) Prism metadata
// by hash, keeping the exact installed version. The file-level equivalent of
// Prism's Check for Updates > "Choose a mod provider" > Confirm for all.
// Modrinth by sha1 first; CurseForge by fingerprint when the user has set
// their own key (FlameKeyOverride).

const MR = "https://api.modrinth.com/v2";
const UA = "prismlauncher-mcp (https://github.com/4PPL3P13XPT0/prismlauncher-mcp)";

async function mrPost<T>(p: string, body: unknown): Promise<T> {
  const res = await fetch(`${MR}${p}`, {
    method: "POST",
    headers: { "User-Agent": UA, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Modrinth ${p} -> HTTP ${res.status}`);
  return (await res.json()) as T;
}

async function mrProjects(ids: string[]): Promise<Map<string, { id: string; slug: string; title: string }>> {
  const out = new Map<string, { id: string; slug: string; title: string }>();
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const res = await fetch(`${MR}/projects?ids=${encodeURIComponent(JSON.stringify(chunk))}`, { headers: { "User-Agent": UA } });
    if (!res.ok) throw new Error(`Modrinth /projects -> HTTP ${res.status}`);
    for (const p of (await res.json()) as { id: string; slug: string; title: string }[]) out.set(p.id, p);
  }
  return out;
}

export async function linkMods(cfg: PrismConfig, instanceId: string, dryRun = false) {
  if (!dryRun) requireWritable(cfg);
  const modsDir = path.join(instanceDir(cfg.dataDir, instanceId), "minecraft", "mods");
  if (!fs.existsSync(modsDir)) throw new Error(`no mods folder for instance: ${instanceId}`);
  const indexDir = path.join(modsDir, ".index");
  const tracked = trackedFileNames(indexDir);
  const base = (f: string) => f.replace(/\.disabled$/i, "");
  const jars = fs
    .readdirSync(modsDir)
    .filter((f) => /\.jar(\.disabled)?$/i.test(f) && !tracked.has(base(f)));

  const linked: { file: string; source: string; project: string; version: string }[] = [];
  const skipped: { file: string; reason: string }[] = [];
  const takenSlug = (slug: string) => fs.existsSync(path.join(indexDir, `${slug}.pw.toml`));

  // Modrinth by sha1.
  const byHash = new Map<string, string>();
  for (const jar of jars) byHash.set(crypto.createHash("sha1").update(fs.readFileSync(path.join(modsDir, jar))).digest("hex"), jar);
  const hits = byHash.size ? await mrPost<Record<string, MrVersion>>("/version_files", { hashes: [...byHash.keys()], algorithm: "sha1" }) : {};
  const projects = await mrProjects([...new Set(Object.values(hits).map((v) => v.project_id))]);
  let remaining: string[] = [];
  for (const [hash, jar] of byHash) {
    const v = hits[hash];
    const p = v && projects.get(v.project_id);
    if (!v || !p) {
      remaining.push(jar);
      continue;
    }
    if (takenSlug(p.slug)) {
      skipped.push({ file: jar, reason: `${p.slug}.pw.toml already tracks another file (duplicate mod?)` });
      continue;
    }
    const file = v.files.find((f) => f.hashes.sha1 === hash) ?? v.files.find((f) => f.primary) ?? v.files[0];
    if (!dryRun) writeIndexFile(indexDir, p, v, file, base(jar));
    linked.push({ file: jar, source: "modrinth", project: p.title, version: v.version_number });
  }

  // CurseForge by fingerprint (only with the user's own key).
  const cfKey = hasCfKey(cfg);
  if (remaining.length && cfKey) {
    const cfHits = await lookupCfFingerprints(cfg, modsDir, remaining);
    const mods = new Map((await getCfModsByIds(cfg, [...new Set(cfHits.map((h) => h.modId))])).map((m) => [m.id, m]));
    for (const h of cfHits) {
      const mod = mods.get(h.modId);
      if (!mod) continue;
      remaining = remaining.filter((r) => r !== h.file);
      if (takenSlug(mod.slug)) {
        skipped.push({ file: h.file, reason: `${mod.slug}.pw.toml already tracks another file (duplicate mod?)` });
        continue;
      }
      if (!dryRun) writeCfIndexFile(indexDir, mod.slug, base(h.file), h.cfFile, mod.id, h.cfFile.downloadUrl, mod.name);
      linked.push({ file: h.file, source: "curseforge", project: mod.name, version: h.cfFile.displayName });
    }
  }

  if (!dryRun) audit(cfg, "link_mods", instanceId, { linked: linked.length, skipped: skipped.length, unmatched: remaining.length });
  return {
    instance: instanceId,
    dryRun,
    alreadyTracked: tracked.size,
    linked,
    skipped,
    unmatched: remaining,
    curseforge: cfKey ? "checked by fingerprint" : "not checked: no FlameKeyOverride key in prismlauncher.cfg",
    note: "Restart Prism (or reopen the instance's Mods page) to see the new providers. Versions are unchanged.",
  };
}
