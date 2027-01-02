import { NextResponse } from "next/server";
import { errorMessage, httpErrorStatus } from "@/lib/errors";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";
import { checkDashboardCwd } from "@/lib/project-dashboard-request";
import { generateDashboardCardFill, isDashboardCardId, sanitizeDashboardFillLiveContext } from "@/lib/project-dashboard-fill";
import { DASHBOARD_FILL_PROMPT_MAX_LENGTH } from "@/lib/project-dashboard-prompts";

export const dynamic = "force-dynamic";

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
      card?: unknown;
      locale?: unknown;
      prompt?: unknown;
      context?: unknown;
    } | null;
    if (!body) return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    const check = await checkDashboardCwd(body.cwd);
    if (!check.ok) return NextResponse.json({ error: check.error }, { status: check.status });
    if (!isDashboardCardId(body.card)) {
      return NextResponse.json({ error: "Unknown card" }, { status: 400 });
    }
    const locale = typeof body.locale === "string" ? body.locale : "en";
    if (body.prompt !== undefined && (typeof body.prompt !== "string" || body.prompt.length > DASHBOARD_FILL_PROMPT_MAX_LENGTH)) {
      return NextResponse.json({ error: `prompt must be a string up to ${DASHBOARD_FILL_PROMPT_MAX_LENGTH} characters` }, { status: 400 });
    }
    const result = await generateDashboardCardFill({
      cwd: check.cwd,
      card: body.card,
      locale,
      cardPrompt: typeof body.prompt === "string" ? body.prompt : undefined,
      liveContext: sanitizeDashboardFillLiveContext(body.context),
    });
    return NextResponse.json({
      fill: result.fill,
      model: result.model,
      generatedAt: result.generatedAt,
    });
  } catch (error) {
    return NextResponse.json({ error: errorMessage(error) }, { status: httpErrorStatus(error) });
  }
}
