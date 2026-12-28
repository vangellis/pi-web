import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { jsx: { runtime: "automatic" }, tsconfigPaths: true });
const React = await jiti.import("react");
const { renderToStaticMarkup } = await jiti.import("react-dom/server");
const { I18nProvider } = await jiti.import("@/hooks/useI18n");
const { AudioSettings } = await jiti.import("./AudioSettings.tsx");
const { TINYASR_DEFAULT_BASE_URL } = await jiti.import("@/lib/tinyasr");

test("Audio settings exposes dictation, language and tinyasr source controls", () => {
  const html = renderToStaticMarkup(
    React.createElement(I18nProvider, null, React.createElement(AudioSettings)),
  );
  assert.match(html, /Voice dictation/);
  assert.match(html, /Show the microphone button in the composer/);
  assert.match(html, /Recognition language/);
  assert.match(html, /<select[^>]*class="settings-audio-select"/);
  assert.match(html, /<option value="ru">Russian<\/option>/);
  assert.match(html, /tinyasr base URL/);
  assert.match(html, new RegExp(`placeholder="${TINYASR_DEFAULT_BASE_URL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`));
  assert.match(html, /Models/);
  assert.match(html, /Loaded: 0/);
  assert.match(html, /English, Russian, Ukrainian/);
  assert.equal(html.match(/class="settings-audio-model"/g)?.length, 37);
  assert.match(html, /class="settings-audio-model-preload"[^>]*>Preload</);
});
