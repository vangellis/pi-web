import { useMemo } from "react";
import {
  AUDIO_SETTINGS_KEYS,
  parseDictationBaseUrl,
  parseDictationEnabled,
  parseDictationLanguage,
} from "@/lib/audio-settings";
import { TINYASR_DEFAULT_BASE_URL } from "@/lib/tinyasr";
import { createStoredChoice } from "./useStoredChoice";

const enabled = createStoredChoice(AUDIO_SETTINGS_KEYS.dictationEnabled, parseDictationEnabled, "true");
const language = createStoredChoice(AUDIO_SETTINGS_KEYS.dictationLanguage, parseDictationLanguage, "");
const baseUrl = createStoredChoice(AUDIO_SETTINGS_KEYS.dictationBaseUrl, parseDictationBaseUrl, TINYASR_DEFAULT_BASE_URL);

export interface AudioSettings {
  dictationEnabled: boolean;
  dictationLanguage: string;
  dictationBaseUrl: string;
}

export function useAudioSettings(): AudioSettings {
  const isEnabled = enabled.use() === "true";
  const chosenLanguage = language.use();
  const chosenBaseUrl = baseUrl.use();
  return useMemo(
    () => ({
      dictationEnabled: isEnabled,
      dictationLanguage: chosenLanguage,
      dictationBaseUrl: chosenBaseUrl,
    }),
    [isEnabled, chosenLanguage, chosenBaseUrl],
  );
}

export function setDictationEnabled(value: boolean): void {
  enabled.set(value ? "true" : "false");
}

export function setDictationLanguage(value: string): void {
  language.set(value);
}

export function setDictationBaseUrl(value: string): void {
  baseUrl.set(value);
}
