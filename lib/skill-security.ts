import { createHash } from "crypto";
import { lstatSync, readdirSync, readFileSync } from "fs";
import { homedir } from "os";
import { basename, dirname, join, relative } from "path";
import type { SkillInfo, SkillSecurityFinding, SkillSecurityInfo } from "./api-types";

export interface SkillSpectorCacheEntry {
  fingerprint?: unknown;
  acknowledgedFingerprint?: unknown;
  verdict?: {
    blocked?: unknown;
    score?: unknown;
    recommendation?: unknown;
    reason?: unknown;
    findings?: unknown;
  };
}

export interface AnnotateSkillSecurityOptions {
  cachePath?: string;
}

export function skillCacheTarget(filePath: string): string {
  return basename(filePath) === "SKILL.md" ? dirname(filePath) : filePath;
}

export function getSkillSpectorCachePath(): string {
  return join(homedir(), ".pi", "agent", "skillspector-cache.json");
}

/** Same content fingerprint the SkillSpector gate extension writes into its cache. */
export function skillSecurityFingerprint(target: string): string {
  const hash = createHash("sha256");
  const visit = (path: string) => {
    let stat;
    try {
      stat = lstatSync(path);
    } catch {
      return;
    }
    hash.update(`${relative(target, path)}:${stat.size}:${stat.mtimeMs}\n`);
    if (!stat.isDirectory()) return;
    let names: string[] = [];
    try {
      names = readdirSync(path).sort();
    } catch {
      return;
    }
    for (const name of names) {
      if (name === ".git" || name === "node_modules") continue;
      visit(join(path, name));
    }
  };
  visit(target);
  return hash.digest("hex");
}

function readCache(cachePath: string): Record<string, SkillSpectorCacheEntry> {
  try {
    const parsed = JSON.parse(readFileSync(cachePath, "utf8")) as unknown;
    return parsed && typeof parsed === "object" ? parsed as Record<string, SkillSpectorCacheEntry> : {};
  } catch {
    return {};
  }
}

function securityInfo(entry: SkillSpectorCacheEntry): SkillSecurityInfo | null {
  const verdict = entry.verdict;
  if (!verdict || typeof verdict !== "object" || typeof verdict.blocked !== "boolean") return null;
  const findings: SkillSecurityFinding[] = (Array.isArray(verdict.findings) ? verdict.findings : [])
    .filter((finding): finding is Record<string, unknown> => Boolean(finding) && typeof finding === "object")
    .map((finding) => ({
      ...(typeof finding.id === "string" ? { id: finding.id } : {}),
      ...(typeof finding.severity === "string" ? { severity: finding.severity } : {}),
      ...(typeof finding.category === "string" ? { category: finding.category } : {}),
      ...(typeof finding.pattern === "string" ? { pattern: finding.pattern } : {}),
      ...(typeof finding.file === "string" ? { file: finding.file } : {}),
      ...(typeof finding.line === "number" ? { line: finding.line } : {}),
    }));
  const acknowledged = entry.acknowledgedFingerprint === entry.fingerprint;
  return {
    state: !verdict.blocked ? "allowed" : acknowledged ? "acknowledged" : "blocked",
    ...(typeof verdict.score === "number" ? { score: verdict.score } : {}),
    ...(typeof verdict.recommendation === "string" ? { recommendation: verdict.recommendation } : {}),
    ...(typeof verdict.reason === "string" ? { reason: verdict.reason } : {}),
    findings,
  };
}

/**
 * Adds the SkillSpector gate's cached result to skills whose files still match
 * the scanned fingerprint. Stale entries are ignored until the extension rescans.
 */
export function annotateSkillsWithSecurityInfo(
  skills: SkillInfo[],
  options: AnnotateSkillSecurityOptions = {},
): SkillInfo[] {
  const cache = readCache(options.cachePath ?? getSkillSpectorCachePath());
  return skills.map((skill) => {
    const target = skillCacheTarget(skill.filePath);
    const entry = cache[target];
    if (!entry || typeof entry.fingerprint !== "string") return skill;
    if (entry.fingerprint !== skillSecurityFingerprint(target)) return skill;
    const security = securityInfo(entry);
    return security ? { ...skill, security } : skill;
  });
}
