import { useCallback, useMemo } from "react";
import {
  DASHBOARD_SETTINGS_STORAGE_KEY,
  defaultDashboardSettings,
  normalizeDashboardSettings,
  parseDashboardSettings,
  serializeDashboardSettings,
  type DashboardCardSettings,
  type ProjectDashboardSettings,
} from "@/lib/dashboard-settings";
import type { DashboardCardId } from "@/lib/project-dashboard-types";
import { createStoredChoice } from "./useStoredChoice";

const DEFAULT_SERIALIZED = serializeDashboardSettings(defaultDashboardSettings());
const stored = createStoredChoice(DASHBOARD_SETTINGS_STORAGE_KEY, (raw) => serializeDashboardSettings(parseDashboardSettings(raw)), DEFAULT_SERIALIZED);

export function useDashboardSettings() {
  const raw = stored.use();
  const settings = useMemo<ProjectDashboardSettings>(() => parseDashboardSettings(raw), [raw]);
  const updateCard = useCallback((card: DashboardCardId, patch: Partial<DashboardCardSettings>) => {
    const current = parseDashboardSettings(stored.get());
    const next: ProjectDashboardSettings = {
      ...current,
      [card]: normalizeDashboardSettings({ ...current, [card]: { ...current[card], ...patch } })[card],
    };
    stored.set(serializeDashboardSettings(next));
  }, []);
  const resetCardPrompt = useCallback((card: DashboardCardId) => {
    const current = parseDashboardSettings(stored.get());
    const next = normalizeDashboardSettings({
      ...current,
      [card]: { ...current[card], prompt: defaultDashboardSettings()[card].prompt },
    });
    stored.set(serializeDashboardSettings(next));
  }, []);
  return { settings, updateCard, resetCardPrompt };
}
