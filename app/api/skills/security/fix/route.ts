import { NextResponse } from "next/server";
import { cwdAccessRefusal } from "@/lib/file-access";
import { errorMessage } from "@/lib/errors";
import { loadSkillsWithInstallInfo } from "@/lib/skills-service";
import { deleteFlaggedFindingLine } from "@/lib/skill-security";

export const dynamic = "force-dynamic";

// POST /api/skills/security/fix  body: { cwd, filePath, file, line }
export async function POST(req: Request) {
  try {
    const { cwd, filePath, file, line } = await req.json() as {
      cwd?: unknown;
      filePath?: unknown;
      file?: unknown;
      line?: unknown;
    };
    if (typeof cwd !== "string" || typeof filePath !== "string" || typeof file !== "string" || typeof line !== "number") {
      return NextResponse.json({ error: "cwd, filePath, file and line are required" }, { status: 400 });
    }
    const refused = await cwdAccessRefusal(cwd);
    if (refused) return refused;
    const { skills } = await loadSkillsWithInstallInfo(cwd);
    if (!skills.some((skill) => skill.filePath === filePath)) {
      return NextResponse.json({ error: "Skill not found" }, { status: 404 });
    }
    const result = deleteFlaggedFindingLine(filePath, file, line);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: errorMessage(e) }, { status: 500 });
  }
}
