import { normalizeTinyAsrBaseUrl, TINYASR_DEFAULT_BASE_URL } from "./tinyasr";

/** Per-browser dictation preferences, kept beside the other UI appearance choices. */
export const AUDIO_SETTINGS_KEYS = {
  dictationEnabled: "pi-web:audio-dictation-enabled",
  dictationLanguage: "pi-web:audio-dictation-language",
  dictationBaseUrl: "pi-web:audio-dictation-base-url",
} as const;

export function parseDictationEnabled(raw: string | null): "true" | "false" {
  return raw === "false" ? "false" : "true";
}

export function parseDictationLanguage(raw: string | null): string {
  return (raw ?? "").trim();
}

export function parseDictationBaseUrl(raw: string | null): string {
  return normalizeTinyAsrBaseUrl(raw) ?? TINYASR_DEFAULT_BASE_URL;
}
