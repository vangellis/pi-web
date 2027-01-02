import { sliceText } from "./text-cut";
import { DASHBOARD_FILL_PROMPT_MAX_LENGTH, DASHBOARD_CARD_DEFAULT_PROMPTS } from "./project-dashboard-prompts";
import { DASHBOARD_CARD_IDS, type DashboardCardId } from "./project-dashboard-types";

export const DASHBOARD_SETTINGS_STORAGE_KEY = "pi-web:dashboard-settings";

export interface DashboardCardSettings {
  enabled: boolean;
  fill: boolean;
  prompt: string;
}

export type ProjectDashboardSettings = Record<DashboardCardId, DashboardCardSettings>;

export function defaultDashboardCardSettings(card: DashboardCardId): DashboardCardSettings {
  return { enabled: true, fill: true, prompt: DASHBOARD_CARD_DEFAULT_PROMPTS[card] };
}

export function defaultDashboardSettings(): ProjectDashboardSettings {
  const settings = {} as ProjectDashboardSettings;
  for (const card of DASHBOARD_CARD_IDS) settings[card] = defaultDashboardCardSettings(card);
  return settings;
}

/** Reads a saved settings object, filling missing or invalid fields with defaults. */
export function normalizeDashboardSettings(raw: unknown): ProjectDashboardSettings {
  const settings = defaultDashboardSettings();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return settings;
  const cards = raw as Record<string, unknown>;
  for (const card of DASHBOARD_CARD_IDS) {
    const value = cards[card];
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const entry = value as Record<string, unknown>;
    settings[card] = {
      enabled: typeof entry.enabled === "boolean" ? entry.enabled : true,
      fill: typeof entry.fill === "boolean" ? entry.fill : true,
      prompt: typeof entry.prompt === "string"
        ? sliceText(entry.prompt, 0, DASHBOARD_FILL_PROMPT_MAX_LENGTH)
        : DASHBOARD_CARD_DEFAULT_PROMPTS[card],
    };
  }
  return settings;
}

export function parseDashboardSettings(raw: string | null): ProjectDashboardSettings {
  if (!raw) return defaultDashboardSettings();
  try {
    return normalizeDashboardSettings(JSON.parse(raw));
  } catch {
    return defaultDashboardSettings();
  }
}

export function serializeDashboardSettings(settings: ProjectDashboardSettings): string {
  return JSON.stringify(normalizeDashboardSettings(settings));
}
