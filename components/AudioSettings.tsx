"use client";

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import {
  setDictationBaseUrl,
  setDictationEnabled,
  setDictationLanguage,
  useAudioSettings,
} from "@/hooks/useAudioSettings";
import { errorMessage } from "@/lib/errors";
import {
  normalizeTinyAsrBaseUrl,
  resolveDictationLanguage,
  TINYASR_DEFAULT_BASE_URL,
  TINYASR_LANGUAGE_CODES,
  TINYASR_MODELS,
  tinyAsrLanguageLabel,
} from "@/lib/tinyasr";
import {
  getTinyAsrRuntimeStateForBase,
  preloadTinyAsrModel,
  subscribeTinyAsrRuntime,
  type TinyAsrRuntimeState,
} from "@/lib/tinyasr-runtime";
import { ConfigSwitch } from "./SettingsUi";

export function AudioSettings() {
  const { t, locale } = useI18n();
  const settings = useAudioSettings();
  const [baseDraft, setBaseDraft] = useState(settings.dictationBaseUrl);
  const [baseInvalid, setBaseInvalid] = useState(false);
  const [runtime, setRuntime] = useState<TinyAsrRuntimeState>({ base: null, loaded: [], loading: [] });
  const [pendingModels, setPendingModels] = useState<Record<string, boolean>>({});
  const [modelError, setModelError] = useState<string | null>(null);
  const languageId = useId();
  const baseId = useId();
  const baseNoteId = useId();

  useEffect(() => {
    setBaseDraft(settings.dictationBaseUrl);
    setBaseInvalid(false);
  }, [settings.dictationBaseUrl]);

  const activeBase = normalizeTinyAsrBaseUrl(settings.dictationBaseUrl) ?? TINYASR_DEFAULT_BASE_URL;

  useEffect(() => {
    const sync = () => setRuntime(getTinyAsrRuntimeStateForBase(activeBase));
    sync();
    return subscribeTinyAsrRuntime(sync);
  }, [activeBase]);

  const preloadModel = useCallback((modelFile: string) => {
    setModelError(null);
    setPendingModels((current) => ({ ...current, [modelFile]: true }));
    void preloadTinyAsrModel(activeBase, modelFile)
      .catch((cause) => {
        setModelError(t("settings.dictationModelError", { error: errorMessage(cause) }));
      })
      .finally(() => {
        setPendingModels((current) => {
          const next = { ...current };
          delete next[modelFile];
          return next;
        });
      });
  }, [activeBase, t]);

  const activeLanguage = resolveDictationLanguage(settings.dictationLanguage, locale);
  const languageOptions = useMemo(() => {
    return TINYASR_LANGUAGE_CODES
      .map((code) => ({ code, label: tinyAsrLanguageLabel(code, locale) }))
      .sort((a, b) => a.label.localeCompare(b.label, locale));
  }, [locale]);
  const modelOptions = useMemo(() => {
    return TINYASR_MODELS.map((model) => ({
      ...model,
      label: model.langs.map((code) => tinyAsrLanguageLabel(code, locale)).join(", "),
    }));
  }, [locale]);
  const loadedModels = useMemo(() => new Set(runtime.loaded), [runtime.loaded]);
  const loadingModels = useMemo(
    () => new Set([...runtime.loading, ...Object.keys(pendingModels).filter((file) => pendingModels[file])]),
    [pendingModels, runtime.loading],
  );

  const commitBaseUrl = () => {
    const normalized = normalizeTinyAsrBaseUrl(baseDraft);
    if (!normalized) {
      setBaseInvalid(true);
      return;
    }
    setBaseInvalid(false);
    setDictationBaseUrl(normalized);
    setBaseDraft(normalized);
  };

  return (
    <div className="settings-general">
      <section className="settings-general-section">
        <h3 className="settings-general-heading">{t("settings.dictation")}</h3>
        <p className="settings-general-description">{t("settings.dictationDescription")}</p>
        <div className="settings-chat-options">
          <div className="settings-chat-option settings-chat-switch-option">
            <span>{t("settings.dictationEnabled")}</span>
            <ConfigSwitch
              checked={settings.dictationEnabled}
              label={t("settings.dictationEnabled")}
              onChange={(enabled) => setDictationEnabled(enabled)}
            />
          </div>

          <div className="settings-audio-field">
            <label htmlFor={languageId} className="config-field-label">{t("settings.dictationLanguage")}</label>
            <select
              id={languageId}
              className="settings-audio-select"
              value={activeLanguage}
              onChange={(event) => setDictationLanguage(event.target.value)}
            >
              {languageOptions.map((option) => (
                <option key={option.code} value={option.code}>{option.label}</option>
              ))}
            </select>
          </div>

          <div className="settings-audio-field">
            <label htmlFor={baseId} className="config-field-label">{t("settings.dictationBaseUrl")}</label>
            <input
              id={baseId}
              type="text"
              className="settings-audio-input"
              value={baseDraft}
              placeholder={TINYASR_DEFAULT_BASE_URL}
              spellCheck={false}
              aria-invalid={baseInvalid || undefined}
              aria-describedby={baseNoteId}
              onChange={(event) => {
                setBaseDraft(event.target.value);
                setBaseInvalid(false);
              }}
              onBlur={commitBaseUrl}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.currentTarget.blur();
                }
              }}
            />
            <p id={baseNoteId} className="settings-general-description">{t("settings.dictationBaseUrlDescription")}</p>
            {baseInvalid && (
              <p role="alert" className="settings-general-error">{t("settings.dictationBaseUrlInvalid")}</p>
            )}
          </div>

          <div className="settings-audio-models-block">
            <div className="settings-audio-models-header">
              <span className="settings-audio-models-title">{t("settings.dictationModels")}</span>
              <span className="settings-audio-models-count">
                {t("settings.dictationLoadedCount", { count: runtime.loaded.length })}
              </span>
            </div>
            <p className="settings-general-description">{t("settings.dictationModelsDescription")}</p>
            <div className="settings-audio-models" role="list">
              {modelOptions.map((model) => {
                const loaded = loadedModels.has(model.file);
                const loading = !loaded && loadingModels.has(model.file);
                return (
                  <div key={model.file} className="settings-audio-model" role="listitem">
                    <span className="settings-audio-model-name" title={model.label}>{model.label}</span>
                    {loaded ? (
                      <span className="settings-audio-model-status">{t("settings.dictationModelLoaded")}</span>
                    ) : (
                      <button
                        type="button"
                        className="settings-audio-model-preload"
                        disabled={loading}
                        onClick={() => preloadModel(model.file)}
                      >
                        {loading ? t("settings.dictationModelLoading") : t("settings.dictationModelPreload")}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            {modelError && (
              <p role="alert" className="settings-general-error">{modelError}</p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
