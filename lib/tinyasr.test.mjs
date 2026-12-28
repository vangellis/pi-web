import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const {
  TINYASR_DEFAULT_BASE_URL,
  TINYASR_LANGUAGE_CODES,
  TINYASR_MODELS,
  applyTinyAsrEvents,
  createTinyAsrTranscript,
  normalizeTinyAsrBaseUrl,
  resolveDictationLanguage,
  tinyAsrAssetUrls,
  tinyAsrSelection,
  tinyAsrTranscriptText,
  applyDictationInsertion,
} = await jiti.import("./tinyasr.ts");
const { isDictationAbort } = await jiti.import("./tinyasr-client.ts");
const { TINYASR_WORKER_SOURCE } = await jiti.import("./tinyasr-worker-source.ts");

test("the tinyasr catalogue maps every language to its model", () => {
  assert.ok(TINYASR_MODELS.length > 20);
  assert.equal(new Set(TINYASR_MODELS.map((model) => model.file)).size, TINYASR_MODELS.length);
  assert.equal(new Set(TINYASR_LANGUAGE_CODES).size, TINYASR_LANGUAGE_CODES.length);
  assert.equal(tinyAsrSelection("ru").model.file, "en-ru-uk.tzf");
  assert.equal(tinyAsrSelection("zh-Hant").model.file, "zh.tzf");
  assert.deepEqual(tinyAsrSelection("unknown-code"), { model: TINYASR_MODELS[0], language: "en" });
});

test("dictation language follows an explicit choice, else the UI or browser locale", () => {
  assert.equal(resolveDictationLanguage("uk", "ru"), "uk");
  assert.equal(resolveDictationLanguage("", "ru", "en-US"), "ru");
  assert.equal(resolveDictationLanguage("", "zh-TW", "en-US"), "zh-Hant");
  assert.equal(resolveDictationLanguage("", "zh-CN", "en-US"), "zh-Hans");
  assert.equal(resolveDictationLanguage("", "en", "ru-RU"), "en");
  assert.equal(resolveDictationLanguage("", "unknown", "ru-RU"), "ru");
  assert.equal(resolveDictationLanguage("bogus", "ko", "en-US"), "ko");
});

test("the tinyasr base URL points at web/ and models/ under a safe root", () => {
  assert.equal(normalizeTinyAsrBaseUrl(""), TINYASR_DEFAULT_BASE_URL);
  assert.equal(normalizeTinyAsrBaseUrl(" http://localhost:9000/tinyasr/// "), "http://localhost:9000/tinyasr");
  assert.equal(normalizeTinyAsrBaseUrl("/tinyasr/"), "/tinyasr");
  assert.equal(normalizeTinyAsrBaseUrl("javascript:alert(1)"), null);
  assert.equal(normalizeTinyAsrBaseUrl("not a url"), null);
  const urls = tinyAsrAssetUrls("https://example.test/tinyasr/", "en-ru-uk.tzf");
  assert.equal(urls.wasm, "https://example.test/tinyasr/web/tinyasr.wasm");
  assert.equal(urls.wasmRelaxed, "https://example.test/tinyasr/web/tinyasr-relaxed.wasm");
  assert.equal(urls.vad, "https://example.test/tinyasr/models/silero_vad.onnx.gz");
  assert.equal(urls.model, "https://example.test/tinyasr/models/en-ru-uk.tzf.gz");
});

test("tinyasr transcript events build the final text with their join rules", () => {
  let state = createTinyAsrTranscript();
  state = applyTinyAsrEvents(state, [
    { type: "partial", open: [{ text: "Hello" }], tail: [{ text: "world" }] },
    { type: "commit", words: [{ text: "Hello" }, { text: "world" }] },
    { type: "partial", open: [{ text: "again" }], tail: [] },
  ]);
  assert.equal(tinyAsrTranscriptText(state), "Hello world again");
  state = applyTinyAsrEvents(state, [
    { type: "replace", words: [{ text: "Khmer" }, { text: "សួស្តី", join: true }] },
  ]);
  assert.equal(tinyAsrTranscriptText(state), "Khmerសួស្តី");
  state = applyTinyAsrEvents(state, [{ type: "commit", words: [{ text: "\n\n" }, { text: "Done" }] }]);
  assert.equal(tinyAsrTranscriptText(state), "Khmerសួស្តី\n\n Done");
});

test("the worker carries the tinyasr calls the dictation flow needs", () => {
  assert.match(TINYASR_WORKER_SOURCE, /tinyasr_load/);
  assert.match(TINYASR_WORKER_SOURCE, /tinyasr_session_new/);
  assert.match(TINYASR_WORKER_SOURCE, /tinyasr_session_push/);
  assert.match(TINYASR_WORKER_SOURCE, /tinyasr_session_finish/);
  assert.match(TINYASR_WORKER_SOURCE, /m\.type === "cancel"/);
  assert.match(TINYASR_WORKER_SOURCE, /type: "stopped"/);
  const abort = new Error("cancelled");
  abort.name = "AbortError";
  assert.equal(isDictationAbort(abort), true);
  assert.equal(isDictationAbort(new Error("other")), false);
});

test("live dictation replaces only its own span as partial words arrive", () => {
  const session = { start: 5, applied: "", sep: " " };
  const first = applyDictationInsertion("Hello world", session, "there");
  assert.equal(first.value, "Hello there world");
  const second = applyDictationInsertion(first.value, first.session, "there general");
  assert.equal(second.value, "Hello there general world");
  const edited = applyDictationInsertion("Hi! " + second.value, second.session, "there general kenobi");
  assert.equal(edited.value, "Hi! Hello there general kenobi world");
  const gone = applyDictationInsertion("Completely different", { start: 10, applied: " there", sep: " " }, "fresh");
  assert.equal(gone.value, "Completely fresh different");
  const cleared = applyDictationInsertion(edited.value, edited.session, "");
  assert.equal(cleared.value, "Hi! Hello world");
  const atEnd = applyDictationInsertion("Hello", { start: 5, applied: "", sep: " " }, "there");
  assert.equal(atEnd.value, "Hello there");
});
