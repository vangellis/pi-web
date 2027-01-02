import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { jsx: { runtime: "automatic" }, tsconfigPaths: true });
const React = await jiti.import("react");
const { renderToStaticMarkup } = await jiti.import("react-dom/server");
const { I18nProvider } = await jiti.import("@/hooks/useI18n");
const { DashboardSettings } = await jiti.import("./DashboardSettings.tsx");
const { DASHBOARD_CARD_DEFAULT_PROMPTS } = await jiti.import("@/lib/project-dashboard-prompts");
const css = await readFile(new URL("../app/settings.css", import.meta.url), "utf8");

test("Settings › Project dashboard lists each card with visibility, Fill and its prompt", () => {
  const html = renderToStaticMarkup(React.createElement(I18nProvider, null, React.createElement(DashboardSettings)));
  for (const title of ["Documentation", "TODO list", "Plan", "How to run", "Runs", "Architecture", "Sessions"]) {
    assert.match(html, new RegExp(`>${title}</h3>`));
  }
  assert.equal((html.match(/class="settings-chat-option settings-chat-switch-option"/g) ?? []).length, 14);
  assert.equal((html.match(/class="settings-audio-input dashboard-settings-prompt"/g) ?? []).length, 7);
  assert.equal((html.match(/class="dashboard-settings-reset"/g) ?? []).length, 7);
  assert.match(html, /Show card/);
  assert.match(html, /Enable Fill \(LLM\)/);
  assert.match(html, /Reset to default/);
  assert.ok(html.includes(DASHBOARD_CARD_DEFAULT_PROMPTS.todo.split("\n")[0]));
  assert.match(css, /\.dashboard-settings-prompt \{/);
});
