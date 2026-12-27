import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, {
  jsx: { runtime: "automatic" },
  tsconfigPaths: true,
});
const { skillAuditId, skillAuditTone } = await jiti.import("./SkillsConfig.tsx");

function skill(install) {
  return {
    name: "example",
    description: "",
    filePath: "/tmp/skills/example/SKILL.md",
    baseDir: "/tmp/skills/example",
    disableModelInvocation: false,
    sourceInfo: {},
    install,
  };
}

test("skills.sh audit tone follows riskLevel first and status as fallback", () => {
  assert.equal(skillAuditTone({ provider: "a", status: "pass", riskLevel: "NONE" }), "green");
  assert.equal(skillAuditTone({ provider: "a", status: "pass", riskLevel: "LOW" }), "green");
  assert.equal(skillAuditTone({ provider: "a", status: "pass", riskLevel: "SAFE" }), "green");
  assert.equal(skillAuditTone({ provider: "a", status: "pass", riskLevel: "MEDIUM" }), "yellow");
  assert.equal(skillAuditTone({ provider: "a", status: "pass", riskLevel: "HIGH" }), "red");
  assert.equal(skillAuditTone({ provider: "a", status: "fail", riskLevel: "CRITICAL" }), "red");
  assert.equal(skillAuditTone({ provider: "a", status: "pass" }), "green");
  assert.equal(skillAuditTone({ provider: "a", status: "warn" }), "yellow");
  assert.equal(skillAuditTone({ provider: "a", status: "fail" }), "red");
});

test("skills.sh audit id comes from the install URL or GitHub source", () => {
  assert.equal(
    skillAuditId(skill({ skillsShUrl: "https://skills.sh/vercel-labs/agent-skills/vercel-react-best-practices" })),
    "vercel-labs/agent-skills/vercel-react-best-practices",
  );
  assert.equal(skillAuditId(skill({ source: "owner/repo" })), "owner/repo/example");
  assert.equal(skillAuditId(skill({ source: "/tmp/local-skill" })), null);
  assert.equal(skillAuditId(skill(undefined)), null);
});
