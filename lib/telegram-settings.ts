import { sliceText } from "./text-cut";

export const TELEGRAM_SETTINGS_STORAGE_KEY = "pi-web:telegram-settings";

export type TelegramIntegrationMode = "bot" | "account" | "both";

export const TELEGRAM_INTEGRATION_MODES: readonly TelegramIntegrationMode[] = ["bot", "account", "both"];

export interface TelegramSettings {
  enabled: boolean;
  mode: TelegramIntegrationMode;
  botToken: string;
  allowedChatIds: string;
  apiId: string;
  apiHash: string;
  phone: string;
  session: string;
}

export const DEFAULT_TELEGRAM_SETTINGS: TelegramSettings = {
  enabled: false,
  mode: "bot",
  botToken: "",
  allowedChatIds: "",
  apiId: "",
  apiHash: "",
  phone: "",
  session: "",
};

const LIMITS = {
  botToken: 512,
  allowedChatIds: 1000,
  apiId: 40,
  apiHash: 256,
  phone: 64,
  session: 8192,
} as const;

export function telegramUsesBot(mode: TelegramIntegrationMode): boolean {
  return mode === "bot" || mode === "both";
}

export function telegramUsesAccount(mode: TelegramIntegrationMode): boolean {
  return mode === "account" || mode === "both";
}

export function normalizeTelegramSettings(raw: unknown): TelegramSettings {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...DEFAULT_TELEGRAM_SETTINGS };
  const value = raw as Record<string, unknown>;
  const mode = typeof value.mode === "string" && (TELEGRAM_INTEGRATION_MODES as readonly string[]).includes(value.mode)
    ? value.mode as TelegramIntegrationMode
    : DEFAULT_TELEGRAM_SETTINGS.mode;
  const text = (key: keyof typeof LIMITS) => typeof value[key] === "string"
    ? sliceText(value[key], 0, LIMITS[key])
    : DEFAULT_TELEGRAM_SETTINGS[key];
  return {
    enabled: typeof value.enabled === "boolean" ? value.enabled : DEFAULT_TELEGRAM_SETTINGS.enabled,
    mode,
    botToken: text("botToken"),
    allowedChatIds: text("allowedChatIds"),
    apiId: text("apiId"),
    apiHash: text("apiHash"),
    phone: text("phone"),
    session: text("session"),
  };
}

export function parseTelegramSettings(raw: string | null): TelegramSettings {
  if (!raw) return { ...DEFAULT_TELEGRAM_SETTINGS };
  try {
    return normalizeTelegramSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_TELEGRAM_SETTINGS };
  }
}

export function serializeTelegramSettings(settings: TelegramSettings): string {
  return JSON.stringify(normalizeTelegramSettings(settings));
}
