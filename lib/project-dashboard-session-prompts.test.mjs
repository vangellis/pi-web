import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() }, interopDefault: true });
const { buildPlanQuestionnairePrompt, buildTodoImplementationPrompt } = await jiti.import("./project-dashboard-session-prompts.ts");

test("selected TODO items become an implementation session prompt", () => {
  const prompt = buildTodoImplementationPrompt(["Add retry", "  Fix timeout  ", ""]);
  assert.match(prompt, /Implement the following TODO items/);
  assert.match(prompt, /- Add retry\n- Fix timeout/);
  assert.doesNotMatch(prompt, /- \n/);
  assert.equal(buildTodoImplementationPrompt([]), "");
});

test("the plan questionnaire prompt asks for answers and plan.md", () => {
  const prompt = buildPlanQuestionnairePrompt();
  assert.match(prompt, /questionnaire/);
  assert.match(prompt, /plan\.md/);
  assert.match(prompt, /wait for my answers/i);
  assert.match(prompt, /Do not implement the code yet/);
});
