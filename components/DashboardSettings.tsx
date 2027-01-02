"use client";

import { useId } from "react";
import { useDashboardSettings } from "@/hooks/useDashboardSettings";
import { useI18n } from "@/hooks/useI18n";
import { DASHBOARD_FILL_PROMPT_MAX_LENGTH } from "@/lib/project-dashboard-prompts";
import type { DashboardCardId } from "@/lib/project-dashboard-types";
import { ConfigSwitch } from "./SettingsUi";

const DASHBOARD_SETTING_CARDS = [
  { id: "docs", title: "dashboard.docsTitle", help: "dashboard.helpDocs" },
  { id: "todo", title: "dashboard.todoTitle", help: "dashboard.helpTodo" },
  { id: "plan", title: "dashboard.planTitle", help: "dashboard.helpPlan" },
  { id: "run", title: "dashboard.runTitle", help: "dashboard.helpRun" },
  { id: "runs", title: "dashboard.runsTitle", help: "dashboard.helpRuns" },
  { id: "architecture", title: "dashboard.architectureTitle", help: "dashboard.helpArchitecture" },
  { id: "sessions", title: "dashboard.sessionsTitle", help: "dashboard.helpSessions" },
] as const satisfies readonly { id: DashboardCardId; title: string; help: string }[];

export function DashboardSettings() {
  const { t } = useI18n();
  const { settings, updateCard, resetCardPrompt } = useDashboardSettings();
  const idPrefix = useId();

  return (
    <div className="settings-general dashboard-settings">
      <section className="settings-general-section">
        <h3 className="settings-general-heading">{t("settings.projectDashboardHeading")}</h3>
        <p className="settings-general-description">{t("settings.dashboardDescription")}</p>
      </section>

      {DASHBOARD_SETTING_CARDS.map((card) => {
        const value = settings[card.id];
        const promptId = `${idPrefix}-${card.id}-prompt`;
        const promptLabel = `${t("settings.dashboardPrompt")}: ${t(card.title)}`;
        return (
          <section key={card.id} className="settings-general-section dashboard-settings-card" aria-labelledby={`${idPrefix}-${card.id}`}>
            <h3 id={`${idPrefix}-${card.id}`} className="settings-general-heading">{t(card.title)}</h3>
            <p className="settings-general-description">{t(card.help)}</p>
            <div className="settings-chat-options">
              <div className="settings-chat-option settings-chat-switch-option">
                <span>{t("settings.dashboardShowCard")}</span>
                <ConfigSwitch
                  checked={value.enabled}
                  label={`${t("settings.dashboardShowCard")}: ${t(card.title)}`}
                  onChange={(enabled) => updateCard(card.id, { enabled })}
                />
              </div>
              <div className="settings-chat-option settings-chat-switch-option">
                <span>{t("settings.dashboardFillEnabled")}</span>
                <ConfigSwitch
                  checked={value.fill}
                  label={`${t("settings.dashboardFillEnabled")}: ${t(card.title)}`}
                  onChange={(fill) => updateCard(card.id, { fill })}
                />
              </div>
              <div className="settings-audio-field">
                <div className="dashboard-settings-prompt-head">
                  <label htmlFor={promptId} className="config-field-label">{promptLabel}</label>
                  <button
                    type="button"
                    className="dashboard-settings-reset"
                    onClick={() => resetCardPrompt(card.id)}
                  >
                    {t("settings.dashboardResetPrompt")}
                  </button>
                </div>
                <textarea
                  id={promptId}
                  className="settings-audio-input dashboard-settings-prompt"
                  rows={6}
                  maxLength={DASHBOARD_FILL_PROMPT_MAX_LENGTH}
                  spellCheck={false}
                  value={value.prompt}
                  onChange={(event) => updateCard(card.id, { prompt: event.target.value })}
                />
                <p className="settings-general-description">{t("settings.dashboardPromptNote")}</p>
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}
