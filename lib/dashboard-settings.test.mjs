import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() }, interopDefault: true, moduleCache: false });
const {
  defaultDashboardSettings,
  normalizeDashboardSettings,
  parseDashboardSettings,
  serializeDashboardSettings,
} = await jiti.import("./dashboard-settings.ts");
const { DASHBOARD_CARD_DEFAULT_PROMPTS, DASHBOARD_FILL_PROMPT_MAX_LENGTH, resolveDashboardCardPrompt } = await jiti.import("./project-dashboard-prompts.ts");

test("dashboard settings default every card on with its default fill prompt", () => {
  const defaults = defaultDashboardSettings();
  assert.deepEqual(Object.keys(defaults), ["docs", "todo", "plan", "run", "architecture", "sessions", "runs"]);
  for (const [card, value] of Object.entries(defaults)) {
    assert.equal(value.enabled, true);
    assert.equal(value.fill, true);
    assert.equal(value.prompt, DASHBOARD_CARD_DEFAULT_PROMPTS[card]);
    assert.match(value.prompt, /Return /);
  }
});

test("dashboard settings normalize partial, invalid and oversized stored data", () => {
  const parsed = normalizeDashboardSettings({
    docs: { enabled: false, fill: "no", prompt: "  custom docs  " },
    todo: { enabled: 1, prompt: "x".repeat(DASHBOARD_FILL_PROMPT_MAX_LENGTH + 100) },
    plan: null,
    extra: { enabled: false },
  });
  assert.equal(parsed.docs.enabled, false);
  assert.equal(parsed.docs.fill, true);
  assert.equal(parsed.docs.prompt, "  custom docs  ", "whitespace stays while editing");
  assert.equal(parsed.todo.enabled, true);
  assert.equal(parsed.todo.prompt.length, DASHBOARD_FILL_PROMPT_MAX_LENGTH);
  assert.equal(parsed.plan.prompt, DASHBOARD_CARD_DEFAULT_PROMPTS.plan);
  assert.equal("extra" in parsed, false);
  assert.deepEqual(parseDashboardSettings("{not json"), defaultDashboardSettings());
  assert.deepEqual(parseDashboardSettings("null"), defaultDashboardSettings());
  assert.equal(resolveDashboardCardPrompt("plan", "  "), DASHBOARD_CARD_DEFAULT_PROMPTS.plan);
  assert.equal(resolveDashboardCardPrompt("plan", "my plan"), "my plan");
  assert.equal(serializeDashboardSettings(parsed), JSON.stringify(parsed));
});
