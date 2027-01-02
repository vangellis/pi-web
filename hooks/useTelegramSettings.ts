import { useCallback, useMemo } from "react";
import {
  DEFAULT_TELEGRAM_SETTINGS,
  TELEGRAM_SETTINGS_STORAGE_KEY,
  normalizeTelegramSettings,
  parseTelegramSettings,
  serializeTelegramSettings,
  type TelegramSettings,
} from "@/lib/telegram-settings";
import { createStoredChoice } from "./useStoredChoice";

const DEFAULT_SERIALIZED = serializeTelegramSettings(DEFAULT_TELEGRAM_SETTINGS);
const stored = createStoredChoice(
  TELEGRAM_SETTINGS_STORAGE_KEY,
  (raw) => serializeTelegramSettings(parseTelegramSettings(raw)),
  DEFAULT_SERIALIZED,
);

export function useTelegramSettings() {
  const raw = stored.use();
  const settings = useMemo<TelegramSettings>(() => parseTelegramSettings(raw), [raw]);
  const update = useCallback((patch: Partial<TelegramSettings>) => {
    const current = parseTelegramSettings(stored.get());
    stored.set(serializeTelegramSettings(normalizeTelegramSettings({ ...current, ...patch })));
  }, []);
  return { settings, update };
}
