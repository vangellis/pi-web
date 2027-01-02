import { NextResponse } from "next/server";
import { errorMessage } from "@/lib/errors";
import { checkDashboardCwd } from "@/lib/project-dashboard-request";
import { readProjectDashboard } from "@/lib/project-dashboard";

export async function GET(request: Request) {
  try {
    const cwd = new URL(request.url).searchParams.get("cwd") ?? "";
    const check = await checkDashboardCwd(cwd);
    if (!check.ok) return NextResponse.json({ error: check.error }, { status: check.status });
    return NextResponse.json(await readProjectDashboard(check.cwd));
  } catch (error) {
    return NextResponse.json({ error: errorMessage(error) }, { status: 500 });
  }
}
