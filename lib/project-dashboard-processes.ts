import { readdir, readFile, readlink, realpath } from "node:fs/promises";
import { basename } from "node:path";
import type { DashboardRunCommand, DashboardRunningProcess } from "./project-dashboard-types";

export interface ObservedProcess {
  pid: number;
  cwd: string;
  argv: string[];
}

function normalizeToken(token: string): string {
  const cleaned = token.trim().replace(/^["']|["']$/g, "").replace(/\\/g, "/");
  return basename(cleaned).toLowerCase();
}

/** The first tool/subcommand tokens a script runs, normalized for matching. */
export function commandSignature(command: string, script?: string): string[] {
  const raw = (script || command).trim();
  const tokens = raw.split(/\s+/).filter(Boolean).map((token) => token.replace(/^["']|["']$/g, ""));
  let index = 0;
  while (index < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[index])) index++;
  if (index >= tokens.length) return [];
  const first = normalizeToken(tokens[index]);
  if (first === "node" || first === "node.exe" || first === "npx" || first === "bunx") index++;
  const signature: string[] = [];
  for (; index < tokens.length && signature.length < 2; index++) {
    const token = tokens[index];
    if (token.startsWith("-")) continue;
    const normalized = normalizeToken(token);
    if (normalized) signature.push(normalized);
  }
  return signature;
}

function processTokens(process: ObservedProcess): string[] {
  return process.argv
    .flatMap((arg) => arg.split(/\s+/))
    .map(normalizeToken)
    .filter(Boolean);
}

function containsSequence(haystack: readonly string[], needle: readonly string[]): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false;
  for (let start = 0; start <= haystack.length - needle.length; start++) {
    let match = true;
    for (let offset = 0; offset < needle.length; offset++) {
      if (haystack[start + offset] !== needle[offset]) { match = false; break; }
    }
    if (match) return true;
  }
  return false;
}

function isWithinRoot(cwd: string, root: string): boolean {
  const cleanedRoot = root.replace(/[\\/]+$/, "");
  return cwd === cleanedRoot || cwd.startsWith(`${cleanedRoot}/`) || cwd.startsWith(`${cleanedRoot}\\`);
}

/** Matches commands detected for the project against observed OS processes. */
export function matchRunningProjectCommands(
  root: string,
  commands: readonly DashboardRunCommand[],
  processes: readonly ObservedProcess[],
): DashboardRunningProcess[] {
  const result: DashboardRunningProcess[] = [];
  const seen = new Set<string>();
  const usedPids = new Set<number>();
  const sorted = [...processes].sort((a, b) => a.pid - b.pid);
  for (const command of commands) {
    if (seen.has(command.command)) continue;
    const signature = commandSignature(command.command, command.script);
    if (signature.length === 0) continue;
    for (const candidate of sorted) {
      if (usedPids.has(candidate.pid) || !candidate.argv.length || !isWithinRoot(candidate.cwd, root)) continue;
      if (!containsSequence(processTokens(candidate), signature)) continue;
      seen.add(command.command);
      usedPids.add(candidate.pid);
      result.push({ name: command.name, command: command.command, pid: candidate.pid });
      break;
    }
  }
  return result;
}

async function readLinuxProcesses(): Promise<ObservedProcess[]> {
  let entries: string[];
  try {
    entries = await readdir("/proc");
  } catch {
    return [];
  }
  const processes: ObservedProcess[] = [];
  await Promise.all(entries.filter((entry) => /^\d+$/.test(entry)).map(async (entry) => {
    const pid = Number(entry);
    try {
      const cwd = await readlink(`/proc/${pid}/cwd`);
      const raw = await readFile(`/proc/${pid}/cmdline`, "utf8");
      const argv = raw.split("\0").filter(Boolean);
      if (argv.length > 0) processes.push({ pid, cwd, argv });
    } catch {
      // Process exited or unreadable (other user): skip it.
    }
  }));
  return processes;
}

/**
 * Detects project commands already running outside the dashboard (for
 * example `npm run dev` started in a terminal).
 */
export async function listRunningProjectCommands(
  root: string,
  commands: readonly DashboardRunCommand[],
): Promise<DashboardRunningProcess[]> {
  // shortcut: Linux /proc only; macOS and Windows report no external processes.
  if (process.platform !== "linux" || commands.length === 0) return [];
  let resolvedRoot = root;
  try {
    resolvedRoot = await realpath(root);
  } catch {
    // Keep the route's checked path when it cannot be resolved.
  }
  return matchRunningProjectCommands(resolvedRoot, commands, await readLinuxProcesses());
}
