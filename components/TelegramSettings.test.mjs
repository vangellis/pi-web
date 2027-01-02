import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { jsx: { runtime: "automatic" }, tsconfigPaths: true });
const React = await jiti.import("react");
const { renderToStaticMarkup } = await jiti.import("react-dom/server");
const { I18nProvider } = await jiti.import("@/hooks/useI18n");
const { TelegramSettings } = await jiti.import("./TelegramSettings.tsx");
const source = await readFile(new URL("./TelegramSettings.tsx", import.meta.url), "utf8");
const css = await readFile(new URL("../app/settings.css", import.meta.url), "utf8");

test("Settings › Telegram shows three integration modes and bot fields by default", () => {
  const html = renderToStaticMarkup(React.createElement(I18nProvider, null, React.createElement(TelegramSettings)));
  assert.match(html, />Telegram integration<\/h3>/);
  assert.match(html, /Integration type/);
  assert.equal((html.match(/class="telegram-mode-option"/g) ?? []).length, 3);
  assert.match(html, />Bot<\/span>/);
  assert.match(html, />User account<\/span>/);
  assert.match(html, />Bot \+ account<\/span>/);
  assert.match(html, /Telegram Bot API using a token from @BotFather\./);
  assert.match(html, /Personal account via MTProto/);
  assert.match(html, /A bot and a Telegram Business account/);
  assert.match(html, /Bot settings/);
  assert.match(html, /Bot token/);
  assert.match(html, /Allowed chat IDs/);
  assert.doesNotMatch(html, /Account settings/, "account fields are hidden for the bot mode");
  assert.doesNotMatch(html, />API hash<\/label>/);
  assert.match(html, /name="[^"]*telegram-mode"[^>]*checked=""[^>]*value="bot"/);
  assert.match(html, /Tokens and session strings are stored only in this browser\./);
  assert.match(source, /telegramUsesBot\(settings\.mode\)/);
  assert.match(source, /telegramUsesAccount\(settings\.mode\)/);
  assert.match(css, /\.telegram-mode-option:has\(input:checked\)/);
});
