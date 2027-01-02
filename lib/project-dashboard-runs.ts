import { execFile, spawn, type ChildProcess } from "child_process";
import { randomUUID } from "crypto";
import { sanitizeProjectCommandEnvironment } from "./project-command-env";
import type { DashboardRunDetail, DashboardRunSummary } from "./project-dashboard-types";

const MAX_RUN_OUTPUT_CHARS = 200_000;
const MAX_RUNS = 50;
const RUN_RETENTION_MS = 30 * 60_000;
const REMEMBERED_COMMANDS_TTL_MS = 60 * 60_000;
const MAX_REMEMBERED_COMMANDS = 20;

interface InternalRun extends DashboardRunSummary {
  cwd: string;
  output: string;
  truncated: boolean;
  child: ChildProcess | null;
  stoppedByUser: boolean;
}

interface RememberedCommands {
  expiresAt: number;
  commands: { name: string; command: string }[];
}

interface RunStore {
  runs: Map<string, InternalRun>;
  commands: Map<string, RememberedCommands>;
}

declare global {
  var __piWebDashboardRuns: RunStore | undefined;
}

function store(): RunStore {
  if (!globalThis.__piWebDashboardRuns) {
    globalThis.__piWebDashboardRuns = { runs: new Map(), commands: new Map() };
  }
  return globalThis.__piWebDashboardRuns;
}

/** Strips terminal color/control sequences so captured output reads as plain text. */
function stripAnsi(text: string): string {
  return text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "");
}

function pruneRuns(): void {
  const now = Date.now();
  const runs = store().runs;
  const finished = [...runs.values()]
    .filter((run) => run.status !== "running")
    .sort((a, b) => (b.endedAt ?? b.startedAt) - (a.endedAt ?? a.startedAt));
  for (let index = 0; index < finished.length; index++) {
    const run = finished[index];
    const endedAt = run.endedAt ?? run.startedAt;
    if (index >= MAX_RUNS || now - endedAt > RUN_RETENTION_MS) runs.delete(run.id);
  }
  for (const [cwd, entry] of store().commands) {
    if (entry.expiresAt <= now) store().commands.delete(cwd);
  }
}

function summaryOf(run: InternalRun): DashboardRunSummary {
  return {
    id: run.id,
    name: run.name,
    command: run.command,
    status: run.status,
    exitCode: run.exitCode,
    startedAt: run.startedAt,
    endedAt: run.endedAt,
  };
}

function detailOf(run: InternalRun): DashboardRunDetail {
  return { ...summaryOf(run), output: run.output, truncated: run.truncated };
}

function appendOutput(run: InternalRun, chunk: string): void {
  const clean = stripAnsi(chunk).replace(/\r\n/g, "\n");
  if (!clean) return;
  run.output += clean;
  if (run.output.length > MAX_RUN_OUTPUT_CHARS) {
    run.output = `…\n${run.output.slice(-MAX_RUN_OUTPUT_CHARS)}`;
    run.truncated = true;
  }
}

function killRunTree(run: InternalRun): void {
  const child = run.child;
  if (!child) return;
  const pid = child.pid;
  if (!pid) {
    child.kill();
    return;
  }
  if (process.platform === "win32") {
    execFile("taskkill", ["/pid", String(pid), "/T", "/F"], () => {
      try { child.kill(); } catch { /* already gone */ }
    });
    return;
  }
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    try { child.kill("SIGTERM"); } catch { /* already gone */ }
  }
  const force = setTimeout(() => {
    if (run.child !== child) return;
    try { process.kill(-pid, "SIGKILL"); } catch { try { child.kill("SIGKILL"); } catch { /* already gone */ } }
  }, 3_000);
  force.unref?.();
}

export function listDashboardRuns(cwd: string): DashboardRunSummary[] {
  pruneRuns();
  return [...store().runs.values()]
    .filter((run) => run.cwd === cwd)
    .sort((a, b) => b.startedAt - a.startedAt)
    .map(summaryOf);
}

export function getDashboardRun(id: string): DashboardRunDetail | null {
  pruneRuns();
  const run = store().runs.get(id);
  return run ? detailOf(run) : null;
}

export function rememberDashboardRunCommands(
  cwd: string,
  commands: readonly { name: string; command: string }[],
): void {
  pruneRuns();
  const cleaned: { name: string; command: string }[] = [];
  const seen = new Set<string>();
  for (const item of commands) {
    const command = item.command.trim().slice(0, 300);
    if (!command || seen.has(command) || cleaned.length >= MAX_REMEMBERED_COMMANDS) continue;
    seen.add(command);
    cleaned.push({ name: item.name.trim().slice(0, 80) || command, command });
  }
  if (cleaned.length === 0) return;
  store().commands.set(cwd, { expiresAt: Date.now() + REMEMBERED_COMMANDS_TTL_MS, commands: cleaned });
}

export function findDashboardRunCommand(
  cwd: string,
  command: string,
  detected: readonly { name: string; command: string }[],
): { name: string; command: string } | null {
  const exact = detected.find((item) => item.command === command);
  if (exact) return exact;
  const remembered = store().commands.get(cwd);
  if (!remembered || remembered.expiresAt <= Date.now()) return null;
  return remembered.commands.find((item) => item.command === command) ?? null;
}

export function startDashboardRun(cwd: string, name: string, command: string): { run: DashboardRunSummary; reused: boolean } {
  pruneRuns();
  const runs = store().runs;
  for (const run of runs.values()) {
    if (run.cwd === cwd && run.command === command && run.status === "running") {
      return { run: summaryOf(run), reused: true };
    }
  }

  const run: InternalRun = {
    id: randomUUID(),
    cwd,
    name: name.trim().slice(0, 80) || command,
    command,
    status: "running",
    exitCode: null,
    startedAt: Date.now(),
    endedAt: null,
    output: "",
    truncated: false,
    child: null,
    stoppedByUser: false,
  };

  try {
    const child = spawn(command, {
      cwd,
      shell: true,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...sanitizeProjectCommandEnvironment(process.env), FORCE_COLOR: "0" },
    });
    run.child = child;
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => appendOutput(run, chunk));
    child.stderr?.on("data", (chunk: string) => appendOutput(run, chunk));
    child.on("error", (error) => {
      appendOutput(run, `\n${error.message}\n`);
      run.status = "failed";
      run.endedAt = Date.now();
      run.child = null;
    });
    child.on("close", (code) => {
      run.exitCode = code;
      if (run.status === "running") {
        run.status = run.stoppedByUser ? "stopped" : code === 0 ? "exited" : "failed";
        run.endedAt = Date.now();
      } else if (run.status === "stopped" && run.endedAt === null) {
        run.endedAt = Date.now();
      }
      run.child = null;
    });
  } catch (error) {
    run.status = "failed";
    run.endedAt = Date.now();
    appendOutput(run, `\n${error instanceof Error ? error.message : String(error)}\n`);
  }

  runs.set(run.id, run);
  return { run: summaryOf(run), reused: false };
}

export function stopDashboardRun(id: string): DashboardRunSummary | null {
  pruneRuns();
  const run = store().runs.get(id);
  if (!run) return null;
  if (run.status === "running") {
    run.stoppedByUser = true;
    run.status = "stopped";
    run.endedAt = Date.now();
    killRunTree(run);
  }
  return summaryOf(run);
}

export function getDashboardRunCwd(id: string): string | null {
  return store().runs.get(id)?.cwd ?? null;
}
