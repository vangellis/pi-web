import { NextResponse } from "next/server";
import { cwdAccessRefusal } from "@/lib/file-access";
import { errorMessage } from "@/lib/errors";
import { loadSkillsWithInstallInfo } from "@/lib/skills-service";
import { auditSkillSecurity } from "@/lib/skill-security";

export const dynamic = "force-dynamic";

// POST /api/skills/security/audit  body: { cwd, filePath }
export async function POST(req: Request) {
  try {
    const { cwd, filePath } = await req.json() as { cwd?: unknown; filePath?: unknown };
    if (typeof cwd !== "string" || typeof filePath !== "string") {
      return NextResponse.json({ error: "cwd and filePath are required" }, { status: 400 });
    }
    const refused = await cwdAccessRefusal(cwd);
    if (refused) return refused;
    const { skills } = await loadSkillsWithInstallInfo(cwd);
    if (!skills.some((skill) => skill.filePath === filePath)) {
      return NextResponse.json({ error: "Skill not found" }, { status: 404 });
    }
    const result = await auditSkillSecurity(filePath);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ security: result.security });
  } catch (e) {
    return NextResponse.json({ error: errorMessage(e) }, { status: 500 });
  }
}
