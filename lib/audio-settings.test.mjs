import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const {
  AUDIO_SETTINGS_KEYS,
  parseDictationBaseUrl,
  parseDictationEnabled,
  parseDictationLanguage,
} = await jiti.import("./audio-settings.ts");
const { TINYASR_DEFAULT_BASE_URL } = await jiti.import("./tinyasr.ts");

test("audio settings parse stored dictation choices and fall back safely", () => {
  assert.equal(parseDictationEnabled(null), "true");
  assert.equal(parseDictationEnabled("true"), "true");
  assert.equal(parseDictationEnabled("false"), "false");
  assert.equal(parseDictationEnabled("bogus"), "true");

  assert.equal(parseDictationLanguage(null), "");
  assert.equal(parseDictationLanguage("  ru  "), "ru");

  assert.equal(parseDictationBaseUrl(null), TINYASR_DEFAULT_BASE_URL);
  assert.equal(parseDictationBaseUrl(""), TINYASR_DEFAULT_BASE_URL);
  assert.equal(parseDictationBaseUrl("http://localhost:8000/tinyasr/"), "http://localhost:8000/tinyasr");
  assert.equal(parseDictationBaseUrl("/tinyasr/"), "/tinyasr");
  assert.equal(parseDictationBaseUrl("javascript:alert(1)"), TINYASR_DEFAULT_BASE_URL);
  assert.equal(new Set(Object.values(AUDIO_SETTINGS_KEYS)).size, 3);
});
