import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const {
  annotateSkillsWithSecurityInfo,
  auditSkillSecurity,
  deleteFlaggedFindingLine,
  skillCacheTarget,
  skillSecurityFingerprint,
} = await jiti.import("./skill-security.ts");

function makeSkill(name, filePath) {
  return {
    name,
    description: `${name} description`,
    filePath,
    baseDir: filePath.slice(0, -"/SKILL.md".length),
    disableModelInvocation: false,
    sourceInfo: { scope: "user" },
  };
}

test("annotates a skill with the cached SkillSpector verdict matching its files", () => {
  const root = mkdtempSync(join(tmpdir(), "pi-web-skill-security-"));
  try {
    const skillDir = join(root, "vercel-react-best-practices");
    const filePath = join(skillDir, "SKILL.md");
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(filePath, "---\nname: vercel-react-best-practices\n---\nbody\n", "utf8");
    const target = skillCacheTarget(filePath);
    const fingerprint = skillSecurityFingerprint(target);
    const cachePath = join(root, "cache.json");
    writeFileSync(cachePath, JSON.stringify({
      [target]: {
        fingerprint,
        verdict: {
          blocked: true,
          score: 59,
          recommendation: "DO_NOT_INSTALL",
          reason: "DO_NOT_INSTALL (score 59, max finding HIGH)",
          findings: [{ id: "OH1", severity: "HIGH", category: "Output Handling", file: "REFERENCE.md", line: 2537 }],
        },
      },
    }), "utf8");

    const [skill] = annotateSkillsWithSecurityInfo(
      [makeSkill("vercel-react-best-practices", filePath)],
      { cachePath },
    );
    assert.deepEqual(skill.security, {
      state: "blocked",
      score: 59,
      recommendation: "DO_NOT_INSTALL",
      reason: "DO_NOT_INSTALL (score 59, max finding HIGH)",
      findings: [{ id: "OH1", severity: "HIGH", category: "Output Handling", file: "REFERENCE.md", line: 2537 }],
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("ignores stale cache entries and marks acknowledged verdicts", () => {
  const root = mkdtempSync(join(tmpdir(), "pi-web-skill-security-"));
  try {
    const skillDir = join(root, "skill");
    const filePath = join(skillDir, "SKILL.md");
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(filePath, "---\nname: skill\n---\n", "utf8");
    const target = skillCacheTarget(filePath);
    const fingerprint = skillSecurityFingerprint(target);
    const cachePath = join(root, "cache.json");
    writeFileSync(cachePath, JSON.stringify({
      [target]: {
        fingerprint,
        acknowledgedFingerprint: fingerprint,
        verdict: { blocked: true, score: 10, findings: [] },
      },
    }), "utf8");

    const [skill] = annotateSkillsWithSecurityInfo([makeSkill("skill", filePath)], { cachePath });
    assert.equal(skill.security?.state, "acknowledged");

    writeFileSync(filePath, "---\nname: skill\n---\nchanged\n", "utf8");
    const [stale] = annotateSkillsWithSecurityInfo([makeSkill("skill", filePath)], { cachePath });
    assert.equal(stale.security, undefined);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("toggles acknowledgement in the cache and rejects stale results", async () => {
  const { setSkillSecurityAcknowledged } = await jiti.import("./skill-security.ts");
  const root = mkdtempSync(join(tmpdir(), "pi-web-skill-security-"));
  try {
    const skillDir = join(root, "skill");
    const filePath = join(skillDir, "SKILL.md");
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(filePath, "---\nname: skill\n---\n", "utf8");
    const target = skillCacheTarget(filePath);
    const fingerprint = skillSecurityFingerprint(target);
    const cachePath = join(root, "cache.json");
    writeFileSync(cachePath, JSON.stringify({
      [target]: { fingerprint, verdict: { blocked: true, score: 10, findings: [] } },
    }), "utf8");

    const on = setSkillSecurityAcknowledged(filePath, true, { cachePath });
    assert.equal(on.ok, true);
    assert.equal(on.security.state, "acknowledged");
    const off = setSkillSecurityAcknowledged(filePath, false, { cachePath });
    assert.equal(off.ok, true);
    assert.equal(off.security.state, "blocked");

    writeFileSync(filePath, "---\nname: skill\n---\nchanged\n", "utf8");
    const stale = setSkillSecurityAcknowledged(filePath, true, { cachePath });
    assert.equal(stale.ok, false);
    assert.equal(stale.status, 409);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("deletes a flagged line and rescans the skill", async () => {
  const root = mkdtempSync(join(tmpdir(), "pi-web-skill-security-"));
  try {
    const skillDir = join(root, "skill");
    const filePath = join(skillDir, "SKILL.md");
    const flaggedPath = join(skillDir, "script.py");
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(filePath, "---\nname: skill\n---\n", "utf8");
    writeFileSync(flaggedPath, "one\ntwo\nthree\n", "utf8");
    const target = skillCacheTarget(filePath);
    const cachePath = join(root, "cache.json");
    writeFileSync(cachePath, JSON.stringify({
      [target]: {
        fingerprint: skillSecurityFingerprint(target),
        verdict: { blocked: true, findings: [{ id: "OH1", severity: "HIGH", file: "script.py", line: 2 }] },
      },
    }), "utf8");

    assert.equal(deleteFlaggedFindingLine(filePath, "script.py", 1, { cachePath }).status, 404);
    assert.equal(deleteFlaggedFindingLine(filePath, "script.py", 2, { cachePath }).ok, true);
    assert.equal(readFileSync(flaggedPath, "utf8"), "one\nthree\n");
    assert.equal(deleteFlaggedFindingLine(filePath, "script.py", 2, { cachePath }).status, 409);

    const fakeBin = join(root, "fake-skillspector");
    writeFileSync(fakeBin, `#!/usr/bin/env node
console.log(JSON.stringify({
  execution_successful: true,
  risk_assessment: { score: 0, severity: "LOW", recommendation: "SAFE", max_issue_severity: "NONE" },
  issues: [],
}));
`, "utf8");
    chmodSync(fakeBin, 0o755);
    const result = await auditSkillSecurity(filePath, { cachePath, bin: fakeBin });
    assert.equal(result.ok, true);
    assert.equal(result.security.state, "allowed");
    const cache = JSON.parse(readFileSync(cachePath, "utf8"));
    assert.equal(cache[target].fingerprint, skillSecurityFingerprint(target));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
