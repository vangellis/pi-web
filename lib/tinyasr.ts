/** tinyasr speech-to-text: model catalogue, asset URLs, and transcript helpers. */

export const TINYASR_DEFAULT_BASE_URL = "https://dkaraush.github.io/tinyasr";

export interface TinyAsrModel {
  file: string;
  name: string;
  langs: string[];
}

export const TINYASR_MODELS: readonly TinyAsrModel[] = [
  { file: "en-ru-uk.tzf", name: "English, Russian, Ukrainian", langs: ["en", "ru", "uk"] },
  { file: "en-es-it-pt.tzf", name: "Spanish, Italian, Portuguese", langs: ["es", "it", "pt"] },
  { file: "uz.tzf", name: "Uzbek", langs: ["uz-Latn", "uz-Latin-Russian", "uz-Cyrl"] },
  { file: "fa.tzf", name: "Persian", langs: ["fa"] },
  { file: "en-km.tzf", name: "Khmer", langs: ["km"] },
  {
    file: "ar.tzf",
    name: "Arabic (standard + 11 dialects)",
    langs: ["ar", "ar-EG", "ar-Levantine", "ar-Gulf", "ar-IQ", "ar-MA", "ar-DZ", "ar-TN", "ar-LY", "ar-SD", "ar-YE", "ar-MR"],
  },
  { file: "id-ms.tzf", name: "Indonesian, Malay", langs: ["id", "ms"] },
  { file: "fr-de.tzf", name: "French, German", langs: ["fr", "de"] },
  { file: "zh.tzf", name: "Chinese (Simplified, Traditional)", langs: ["zh-Hans", "zh-Hant"] },
  { file: "tr-az.tzf", name: "Turkish, Azerbaijani", langs: ["tr", "az"] },
  { file: "hi-mr-ur.tzf", name: "Hindi, Marathi, Urdu", langs: ["hi", "hi-Deva", "mr", "mr-Deva", "ur"] },
  { file: "pl-cs-sk.tzf", name: "Polish, Czech, Slovak", langs: ["pl", "cs", "sk"] },
  {
    file: "bg-sr-hr-bs-sl-mk.tzf",
    name: "Bulgarian, Serbian, Croatian, Bosnian, Slovenian, Macedonian",
    langs: ["bg", "sr", "sr_latn", "hr", "bs", "sl", "mk"],
  },
  { file: "ko.tzf", name: "Korean", langs: ["ko"] },
  { file: "vi.tzf", name: "Vietnamese", langs: ["vi"] },
  {
    file: "nl-sv-no-da-is-af.tzf",
    name: "Dutch, Swedish, Norwegian, Danish, Icelandic, Afrikaans",
    langs: ["nl", "sv", "no-Bokmål", "no-Nynorsk", "da", "is", "af"],
  },
  { file: "ja.tzf", name: "Japanese (Standard, Hiragana, Katakana)", langs: ["ja", "ja-Hira", "ja-Kana"] },
  { file: "he.tzf", name: "Hebrew", langs: ["he"] },
  { file: "kk-ky.tzf", name: "Kazakh, Kyrgyz", langs: ["kk", "ky"] },
  { file: "th-lo.tzf", name: "Thai, Lao", langs: ["th", "lo"] },
  { file: "my.tzf", name: "Burmese", langs: ["my"] },
  {
    file: "gu-bn-pa-si-or-as.tzf",
    name: "Gujarati, Bengali, Punjabi, Sinhala, Odia, Assamese",
    langs: ["gu", "bn", "pa", "si", "or", "as"],
  },
  { file: "ta-te-kn-ml.tzf", name: "Tamil, Telugu, Kannada, Malayalam", langs: ["ta", "te", "kn", "ml"] },
  { file: "hu-fi-et.tzf", name: "Hungarian, Finnish, Estonian", langs: ["hu", "fi", "et"] },
  { file: "ro-sq.tzf", name: "Romanian, Albanian", langs: ["ro", "sq"] },
  { file: "el.tzf", name: "Greek", langs: ["el"] },
  { file: "ka-hy.tzf", name: "Georgian, Armenian", langs: ["ka", "hy"] },
  { file: "yue.tzf", name: "Cantonese", langs: ["yue"] },
  { file: "lt-lv.tzf", name: "Lithuanian, Latvian", langs: ["lt", "lv"] },
  { file: "ku.tzf", name: "Kurdish (Kurmanji, Sorani)", langs: ["ku-Kurmanji", "ku-Sorani"] },
  { file: "tt-ba.tzf", name: "Tatar, Bashkir", langs: ["tt", "ba"] },
  { file: "mn.tzf", name: "Mongolian", langs: ["mn"] },
  { file: "tg.tzf", name: "Tajik", langs: ["tg"] },
  { file: "tk.tzf", name: "Turkmen", langs: ["tk"] },
  { file: "am.tzf", name: "Amharic", langs: ["am"] },
  { file: "be.tzf", name: "Belarusian", langs: ["be"] },
  { file: "bn.tzf", name: "Bengali", langs: ["bn"] },
];

export const TINYASR_LANGUAGE_CODES: readonly string[] = [
  ...new Set(TINYASR_MODELS.flatMap((model) => model.langs)),
];

export interface TinyAsrSelection {
  model: TinyAsrModel;
  language: string;
}

export function findTinyAsrModel(language: string): TinyAsrModel | null {
  return TINYASR_MODELS.find((model) => model.langs.includes(language)) ?? null;
}

export function tinyAsrSelection(language: string): TinyAsrSelection {
  const model = findTinyAsrModel(language);
  if (model) return { model, language };
  return { model: TINYASR_MODELS[0], language: "en" };
}

function dictationLanguageForTag(tag: string | null | undefined): string | null {
  const trimmed = String(tag ?? "").trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (lower === "zh-cn" || lower === "zh-hans" || lower === "zh-sg") return "zh-Hans";
  if (lower === "zh-tw" || lower === "zh-hk" || lower === "zh-mo" || lower === "zh-hant") return "zh-Hant";
  const base = lower.split(/[-_]/)[0];
  if (base === "zh") return /hant|tw|hk|mo/i.test(trimmed) ? "zh-Hant" : "zh-Hans";
  if (base === "sr") return /latn/i.test(trimmed) ? "sr_latn" : "sr";
  const exact = TINYASR_LANGUAGE_CODES.find((code) => code.toLowerCase() === lower);
  if (exact) return exact;
  return TINYASR_LANGUAGE_CODES.find((code) => code.toLowerCase() === base) ?? null;
}

export function resolveDictationLanguage(
  stored: string | null | undefined,
  locale: string | null | undefined,
  navigatorLanguage: string | null | undefined = null,
): string {
  if (stored && TINYASR_LANGUAGE_CODES.includes(stored)) return stored;
  return dictationLanguageForTag(locale)
    ?? dictationLanguageForTag(navigatorLanguage)
    ?? "en";
}

export function tinyAsrLanguageLabel(code: string, locale: string): string {
  try {
    const names = new Intl.DisplayNames([locale], { type: "language" });
    const label = names.of(code.replaceAll("_", "-"));
    if (label && label !== code) return label;
  } catch {
    // Older browsers may not know every tag in the catalogue.
  }
  return code;
}

export function normalizeTinyAsrBaseUrl(raw: string | null | undefined): string | null {
  const value = String(raw ?? "").trim();
  if (!value) return TINYASR_DEFAULT_BASE_URL;
  const withoutSlash = value.replace(/\/+$/, "") || "/";
  if (withoutSlash.startsWith("/")) return withoutSlash;
  try {
    const url = new URL(withoutSlash);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return withoutSlash;
  } catch {
    return null;
  }
}

export interface TinyAsrAssetUrls {
  base: string;
  wasm: string;
  wasmRelaxed: string;
  vad: string;
  para: string;
  model: string;
}

export function tinyAsrAssetUrls(baseUrl: string, modelFile: string): TinyAsrAssetUrls {
  const base = normalizeTinyAsrBaseUrl(baseUrl);
  if (!base) throw new Error("Invalid tinyasr base URL");
  return {
    base,
    wasm: `${base}/web/tinyasr.wasm`,
    wasmRelaxed: `${base}/web/tinyasr-relaxed.wasm`,
    vad: `${base}/models/silero_vad.onnx.gz`,
    para: `${base}/models/tinypar.tpar.gz`,
    model: `${base}/models/${modelFile}.gz`,
  };
}

export interface TinyAsrWord {
  text: string;
  join?: boolean;
  start?: number;
  end?: number;
}

export interface TinyAsrEvent {
  type: "commit" | "replace" | "partial" | string;
  words?: TinyAsrWord[];
  open?: TinyAsrWord[];
  tail?: TinyAsrWord[];
}

export interface TinyAsrTranscript {
  committed: TinyAsrWord[];
  open: TinyAsrWord[];
  tail: TinyAsrWord[];
}

export function createTinyAsrTranscript(): TinyAsrTranscript {
  return { committed: [], open: [], tail: [] };
}

export function applyTinyAsrEvents(state: TinyAsrTranscript, events: readonly TinyAsrEvent[]): TinyAsrTranscript {
  let committed = state.committed;
  let open = state.open;
  let tail = state.tail;
  for (const event of events) {
    if (event.type === "commit") {
      committed = [...committed, ...(event.words ?? [])];
      open = [];
      tail = [];
    } else if (event.type === "replace") {
      committed = [...(event.words ?? [])];
      open = [];
      tail = [];
    } else if (event.type === "partial") {
      open = [...(event.open ?? [])];
      tail = [...(event.tail ?? [])];
    }
  }
  return { committed, open, tail };
}

export function tinyAsrWordsToText(words: readonly TinyAsrWord[]): string {
  let text = "";
  for (let index = 0; index < words.length; index++) {
    const word = words[index];
    if (word.text === "\n" || word.text === "\n\n") {
      text += word.text;
      continue;
    }
    text += (index && !word.join ? " " : "") + word.text;
  }
  return text.trim();
}

export function tinyAsrTranscriptText(state: TinyAsrTranscript): string {
  return tinyAsrWordsToText([...state.committed, ...state.open, ...state.tail]);
}

export interface DictationInsertionState {
  start: number;
  applied: string;
  sep: string;
}

/** Replace the live dictation span in the draft while keeping the rest of the text. */
export function applyDictationInsertion(
  current: string,
  session: DictationInsertionState,
  text: string,
): { value: string; session: DictationInsertionState } {
  let start = Math.min(Math.max(0, session.start), current.length);
  let applied = session.applied;
  if (applied && current.slice(start, start + applied.length) !== applied) {
    const found = current.indexOf(applied);
    if (found >= 0) start = found;
    else applied = "";
  }
  const nextApplied = text ? session.sep + text : "";
  const value = current.slice(0, start) + nextApplied + current.slice(start + applied.length);
  return { value, session: { ...session, start, applied: nextApplied } };
}
