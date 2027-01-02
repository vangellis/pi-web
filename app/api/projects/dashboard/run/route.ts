import { NextResponse } from "next/server";
import { errorMessage } from "@/lib/errors";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";
import { checkDashboardCwd } from "@/lib/project-dashboard-request";
import { readProjectRunCommands } from "@/lib/project-dashboard";
import { listRunningProjectCommands } from "@/lib/project-dashboard-processes";
import {
  findDashboardRunCommand,
  getDashboardRun,
  getDashboardRunCwd,
  listDashboardRuns,
  startDashboardRun,
  stopDashboardRun,
} from "@/lib/project-dashboard-runs";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const id = url.searchParams.get("id");
    if (id) {
      const run = getDashboardRun(id);
      return run ? NextResponse.json(run) : NextResponse.json({ error: "Run not found" }, { status: 404 });
    }
    const check = await checkDashboardCwd(url.searchParams.get("cwd"));
    if (!check.ok) return NextResponse.json({ error: check.error }, { status: check.status });
    const runs = listDashboardRuns(check.cwd);
    const detected = await readProjectRunCommands(check.cwd);
    const activeCommands = new Set(runs.filter((run) => run.status === "running").map((run) => run.command));
    const processes = (await listRunningProjectCommands(check.cwd, detected))
      .filter((process) => !activeCommands.has(process.command));
    return NextResponse.json({ runs, processes });
  } catch (error) {
    return NextResponse.json({ error: errorMessage(error) }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!isApiRequestAllowed(request)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  if (!hasJsonContentType(request)) {
    return NextResponse.json({ error: "Content-Type must be application/json" }, { status: 415 });
  }
  try {
    const body = await request.json().catch(() => null) as {
      cwd?: unknown;
      action?: unknown;
      command?: unknown;
      runId?: unknown;
    } | null;
    if (!body) return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    const check = await checkDashboardCwd(body.cwd);
    if (!check.ok) return NextResponse.json({ error: check.error }, { status: check.status });

    if (body.action === "stop") {
      const runId = typeof body.runId === "string" ? body.runId : "";
      if (!runId || getDashboardRunCwd(runId) !== check.cwd) {
        return NextResponse.json({ error: "Run not found" }, { status: 404 });
      }
      const run = stopDashboardRun(runId);
      return run ? NextResponse.json({ run }) : NextResponse.json({ error: "Run not found" }, { status: 404 });
    }

    const command = typeof body.command === "string" ? body.command.trim() : "";
    if (!command) return NextResponse.json({ error: "Command is required" }, { status: 400 });
    const detected = await readProjectRunCommands(check.cwd);
    const allowed = findDashboardRunCommand(check.cwd, command, detected);
    if (!allowed) {
      return NextResponse.json({ error: "Command is not available for this project" }, { status: 400 });
    }
    const started = startDashboardRun(check.cwd, allowed.name, allowed.command);
    return NextResponse.json(started);
  } catch (error) {
    return NextResponse.json({ error: errorMessage(error) }, { status: 500 });
  }
}
