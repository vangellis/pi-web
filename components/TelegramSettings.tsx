"use client";

import { useId } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useTelegramSettings } from "@/hooks/useTelegramSettings";
import { telegramUsesAccount, telegramUsesBot, type TelegramIntegrationMode } from "@/lib/telegram-settings";
import { ConfigSwitch } from "./SettingsUi";

const TELEGRAM_MODES = [
  { id: "bot", label: "settings.telegramModeBot", description: "settings.telegramModeBotDesc" },
  { id: "account", label: "settings.telegramModeAccount", description: "settings.telegramModeAccountDesc" },
  { id: "both", label: "settings.telegramModeBoth", description: "settings.telegramModeBothDesc" },
] as const satisfies readonly { id: TelegramIntegrationMode; label: string; description: string }[];

export function TelegramSettings() {
  const { t } = useI18n();
  const { settings, update } = useTelegramSettings();
  const idPrefix = useId();
  const usesBot = telegramUsesBot(settings.mode);
  const usesAccount = telegramUsesAccount(settings.mode);

  return (
    <div className="settings-general telegram-settings">
      <section className="settings-general-section">
        <h3 className="settings-general-heading">{t("settings.telegramIntegration")}</h3>
        <p className="settings-general-description">{t("settings.telegramDescription")}</p>
        <div className="settings-chat-options">
          <div className="settings-chat-option settings-chat-switch-option">
            <span>{t("settings.telegramEnabled")}</span>
            <ConfigSwitch
              checked={settings.enabled}
              label={t("settings.telegramEnabled")}
              onChange={(enabled) => update({ enabled })}
            />
          </div>
        </div>
      </section>

      <section className="settings-general-section">
        <h3 className="settings-general-heading">{t("settings.telegramMode")}</h3>
        <div className="telegram-mode-options" role="radiogroup" aria-label={t("settings.telegramMode")}>
          {TELEGRAM_MODES.map((mode) => (
            <label key={mode.id} className="telegram-mode-option">
              <input
                type="radio"
                name={`${idPrefix}-telegram-mode`}
                value={mode.id}
                checked={settings.mode === mode.id}
                onChange={() => update({ mode: mode.id })}
                className="sr-only"
              />
              <span className="telegram-mode-copy">
                <span className="telegram-mode-title">{t(mode.label)}</span>
                <span className="telegram-mode-desc">{t(mode.description)}</span>
              </span>
            </label>
          ))}
        </div>
      </section>

      {usesBot && (
        <section className="settings-general-section">
          <h3 className="settings-general-heading">{t("settings.telegramBotSection")}</h3>
          <div className="settings-chat-options">
            <div className="settings-audio-field">
              <label htmlFor={`${idPrefix}-bot-token`} className="config-field-label">{t("settings.telegramBotToken")}</label>
              <input
                id={`${idPrefix}-bot-token`}
                type="password"
                className="settings-audio-input"
                autoComplete="off"
                spellCheck={false}
                placeholder="123456789:AA..."
                value={settings.botToken}
                onChange={(event) => update({ botToken: event.target.value })}
              />
            </div>
            <div className="settings-audio-field">
              <label htmlFor={`${idPrefix}-allowed-chats`} className="config-field-label">{t("settings.telegramAllowedChats")}</label>
              <input
                id={`${idPrefix}-allowed-chats`}
                type="text"
                className="settings-audio-input"
                spellCheck={false}
                placeholder="123456789, -1001234567890"
                value={settings.allowedChatIds}
                onChange={(event) => update({ allowedChatIds: event.target.value })}
              />
              <p className="settings-general-description">{t("settings.telegramAllowedChatsNote")}</p>
            </div>
          </div>
        </section>
      )}

      {usesAccount && (
        <section className="settings-general-section">
          <h3 className="settings-general-heading">{t("settings.telegramAccountSection")}</h3>
          <div className="settings-chat-options">
            <div className="settings-audio-field">
              <label htmlFor={`${idPrefix}-api-id`} className="config-field-label">{t("settings.telegramApiId")}</label>
              <input
                id={`${idPrefix}-api-id`}
                type="text"
                inputMode="numeric"
                className="settings-audio-input"
                spellCheck={false}
                placeholder="12345678"
                value={settings.apiId}
                onChange={(event) => update({ apiId: event.target.value })}
              />
            </div>
            <div className="settings-audio-field">
              <label htmlFor={`${idPrefix}-api-hash`} className="config-field-label">{t("settings.telegramApiHash")}</label>
              <input
                id={`${idPrefix}-api-hash`}
                type="password"
                className="settings-audio-input"
                autoComplete="off"
                spellCheck={false}
                value={settings.apiHash}
                onChange={(event) => update({ apiHash: event.target.value })}
              />
            </div>
            <div className="settings-audio-field">
              <label htmlFor={`${idPrefix}-phone`} className="config-field-label">{t("settings.telegramPhone")}</label>
              <input
                id={`${idPrefix}-phone`}
                type="tel"
                className="settings-audio-input"
                autoComplete="off"
                placeholder="+7 900 000-00-00"
                value={settings.phone}
                onChange={(event) => update({ phone: event.target.value })}
              />
            </div>
            <div className="settings-audio-field">
              <label htmlFor={`${idPrefix}-session`} className="config-field-label">{t("settings.telegramSession")}</label>
              <textarea
                id={`${idPrefix}-session`}
                className="settings-audio-input telegram-session-input"
                rows={3}
                spellCheck={false}
                value={settings.session}
                onChange={(event) => update({ session: event.target.value })}
              />
              <p className="settings-general-description">{t("settings.telegramSessionNote")}</p>
            </div>
          </div>
        </section>
      )}

      <section className="settings-general-section">
        <p className="settings-general-description">{t("settings.telegramSecretsNote")}</p>
      </section>
    </div>
  );
}
