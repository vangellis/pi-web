import { execFile } from "child_process";
import { createHash } from "crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "fs";
import { homedir } from "os";
import { basename, dirname, join, relative } from "path";
import { isExistingPathWithinRoots } from "./path-security";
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

export function readSkillSpectorCache(cachePath = getSkillSpectorCachePath()): Record<string, SkillSpectorCacheEntry> {
  try {
    const parsed = JSON.parse(readFileSync(cachePath, "utf8")) as unknown;
    return parsed && typeof parsed === "object" ? parsed as Record<string, SkillSpectorCacheEntry> : {};
  } catch {
    return {};
  }
}

function writeCache(cachePath: string, cache: Record<string, SkillSpectorCacheEntry>): void {
  mkdirSync(dirname(cachePath), { recursive: true });
  writeFileSync(cachePath, JSON.stringify(cache));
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
  const cache = readSkillSpectorCache(options.cachePath);
  return skills.map((skill) => {
    const target = skillCacheTarget(skill.filePath);
    const entry = cache[target];
    if (!entry || typeof entry.fingerprint !== "string") return skill;
    if (entry.fingerprint !== skillSecurityFingerprint(target)) return skill;
    const security = securityInfo(entry);
    return security ? { ...skill, security } : skill;
  });
}

export type SkillSecurityAckResult =
  | { ok: true; security: SkillSecurityInfo }
  | { ok: false; status: number; error: string };

/**
 * Sets or clears the SkillSpector gate's bypass for a skill whose cached
 * result still matches the files on disk. The extension picks the change up
 * on its next event.
 */
export function setSkillSecurityAcknowledged(
  filePath: string,
  acknowledged: boolean,
  options: AnnotateSkillSecurityOptions = {},
): SkillSecurityAckResult {
  const cachePath = options.cachePath ?? getSkillSpectorCachePath();
  const target = skillCacheTarget(filePath);
  const cache = readSkillSpectorCache(cachePath);
  const entry = cache[target];
  if (!entry || typeof entry.fingerprint !== "string") {
    return { ok: false, status: 404, error: "No SkillSpector result for this skill" };
  }
  if (entry.fingerprint !== skillSecurityFingerprint(target)) {
    return { ok: false, status: 409, error: "SkillSpector result is stale; scan the skill again" };
  }
  if (acknowledged) entry.acknowledgedFingerprint = entry.fingerprint;
  else delete entry.acknowledgedFingerprint;
  cache[target] = entry;
  writeCache(cachePath, cache);
  const security = securityInfo(entry);
  if (!security) return { ok: false, status: 500, error: "Invalid SkillSpector cache entry" };
  return { ok: true, security };
}

export type SkillSecurityFixResult =
  | { ok: true }
  | { ok: false; status: number; error: string };

/** Deletes the line behind a cached SkillSpector finding. */
export function deleteFlaggedFindingLine(
  filePath: string,
  file: string,
  line: number,
  options: AnnotateSkillSecurityOptions = {},
): SkillSecurityFixResult {
  if (!Number.isSafeInteger(line) || line < 1) {
    return { ok: false, status: 400, error: "line must be a positive integer" };
  }
  if (pathIsUnsafe(file)) {
    return { ok: false, status: 400, error: "Finding path must stay inside the skill folder" };
  }
  const cachePath = options.cachePath ?? getSkillSpectorCachePath();
  const target = skillCacheTarget(filePath);
  const cache = readSkillSpectorCache(cachePath);
  const entry = cache[target];
  if (!entry || typeof entry.fingerprint !== "string") {
    return { ok: false, status: 404, error: "No SkillSpector result for this skill" };
  }
  if (entry.fingerprint !== skillSecurityFingerprint(target)) {
    return { ok: false, status: 409, error: "SkillSpector result is stale; scan the skill again" };
  }
  const findings = Array.isArray(entry.verdict?.findings) ? entry.verdict.findings : [];
  const flagged = findings.some((finding) => {
    if (!finding || typeof finding !== "object") return false;
    const item = finding as Record<string, unknown>;
    return item.file === file && item.line === line;
  });
  if (!flagged) return { ok: false, status: 404, error: "Finding not found" };

  const targetPath = join(target, file);
  if (!existsSync(targetPath)) return { ok: false, status: 404, error: "Finding file not found" };
  if (!isExistingPathWithinRoots(targetPath, new Set([target]))) {
    return { ok: false, status: 403, error: "Finding file is outside the skill folder" };
  }
  if (!statSync(targetPath).isFile()) {
    return { ok: false, status: 400, error: "Finding file is not a regular file" };
  }
  const content = readFileSync(targetPath, "utf8");
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.split(/\r?\n/);
  if (line > lines.length) return { ok: false, status: 404, error: "Finding line not found" };
  lines.splice(line - 1, 1);
  writeFileSync(targetPath, lines.join(eol), "utf8");
  return { ok: true };
}

function pathIsUnsafe(file: string): boolean {
  return !file || file.startsWith("/") || file.includes("\\") || file.includes(":") || file.includes("\0") || file.split("/").includes("..");
}

type SkillSpectorVerdict = NonNullable<SkillSpectorCacheEntry["verdict"]>;

function evaluateScan(stdout: string, fallbackError?: string): SkillSpectorVerdict {
  let report: { execution_successful?: unknown; risk_assessment?: Record<string, unknown>; issues?: unknown };
  try {
    report = JSON.parse(stdout) as typeof report;
  } catch {
    return { blocked: true, reason: fallbackError ?? "scan failed (invalid output)", findings: [] };
  }
  if (report?.execution_successful !== true) {
    return { blocked: true, reason: "scan did not complete", findings: [] };
  }
  const risk = (report.risk_assessment ?? {}) as Record<string, unknown>;
  const critical = risk.max_issue_severity === "CRITICAL";
  const blocked = risk.recommendation === "DO_NOT_INSTALL" || critical;
  const findings = (Array.isArray(report.issues) ? report.issues : [])
    .filter((issue): issue is Record<string, unknown> => Boolean(issue) && typeof issue === "object")
    .filter((issue) => issue.severity === "HIGH" || issue.severity === "MEDIUM")
    .map((issue) => {
      const location = issue.location && typeof issue.location === "object"
        ? issue.location as Record<string, unknown>
        : {};
      return {
        id: typeof issue.id === "string" ? issue.id : undefined,
        severity: typeof issue.severity === "string" ? issue.severity : undefined,
        category: typeof issue.category === "string" ? issue.category : undefined,
        pattern: typeof issue.pattern === "string" ? issue.pattern : undefined,
        file: typeof location.file === "string" ? location.file : undefined,
        line: typeof location.start_line === "number" ? location.start_line : undefined,
      };
    })
    .slice(0, 40);
  return {
    blocked,
    score: risk.score,
    recommendation: risk.recommendation,
    reason: blocked
      ? `${risk.recommendation ?? risk.severity ?? "UNKNOWN"} (score ${risk.score ?? "?"}, max finding ${risk.max_issue_severity ?? "?"})`
      : undefined,
    findings,
  };
}

function scannerBinary(options: AnnotateSkillSecurityOptions & { bin?: string }): string {
  return options.bin ?? process.env.SKILLSPECTOR_BIN ?? join(homedir(), "projects", "skillspector", ".venv", "bin", "skillspector");
}

async function scanSkillVerdict(target: string, bin: string): Promise<SkillSpectorVerdict> {
  if (!existsSync(bin)) {
    return { blocked: true, reason: `SkillSpector binary not found at ${bin}`, findings: [] };
  }
  try {
    const stdout = await new Promise<string>((resolve, reject) => {
      execFile(bin, ["scan", target, "--no-llm", "--format", "json"], {
        encoding: "utf8",
        maxBuffer: 32 * 1024 * 1024,
        timeout: 120_000,
      }, (error, output) => {
        if (error) {
          (error as Error & { stdout?: string }).stdout = output;
          reject(error);
        } else {
          resolve(output);
        }
      });
    });
    return evaluateScan(stdout);
  } catch (error) {
    const failed = error as Error & { stdout?: string; killed?: boolean };
    if (failed.stdout) return evaluateScan(failed.stdout, "scan failed (invalid output)");
    return { blocked: true, reason: `scan failed (${failed.killed ? "timeout" : failed.message})`, findings: [] };
  }
}

export type SkillSecurityAuditResult =
  | { ok: true; security: SkillSecurityInfo }
  | { ok: false; status: number; error: string };

/** Runs SkillSpector on a skill and replaces its cache entry. */
export async function auditSkillSecurity(
  filePath: string,
  options: AnnotateSkillSecurityOptions & { bin?: string } = {},
): Promise<SkillSecurityAuditResult> {
  const cachePath = options.cachePath ?? getSkillSpectorCachePath();
  const target = skillCacheTarget(filePath);
  const verdict = await scanSkillVerdict(target, scannerBinary(options));
  const entry: SkillSpectorCacheEntry = { fingerprint: skillSecurityFingerprint(target), verdict };
  const cache = readSkillSpectorCache(cachePath);
  cache[target] = entry;
  writeCache(cachePath, cache);
  const security = securityInfo(entry);
  if (!security) return { ok: false, status: 500, error: "Invalid SkillSpector result" };
  return { ok: true, security };
}
