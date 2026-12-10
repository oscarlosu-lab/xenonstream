import React from "react";
import Card from "../../components/ui/card";
import Button from "../../components/ui/button";
import { useTranslation } from "react-i18next";
import { useLanguage } from "../../context/languageContext";
import i18n from "../../lib/i18n";
import { useSettings } from "../../context/userContext";
import { resolveSystemLanguage } from "../../../shared/languageMigration";

// Language selector for settings page
const LanguageSelector: React.FC = () => {
  const { setLanguage } = useLanguage();
  const { t } = useTranslation();
  const { settings, setSettings } = useSettings();

  // Get the list of available languages and their names from i18n resources
  const resources = i18n.options.resources || {};
  const availableLanguages = Object.keys(resources);

  // Create an array of objects: { code, name }
  const languageOptions = availableLanguages.map((langCode) => {
    const translation = resources[langCode]?.translation;
    const langName = translation && typeof translation === "object" ? translation["languageName"] : langCode;
    return { code: langCode, name: langName };
  });

  const applyLanguage = (lang: string) => {
    setLanguage(lang);
    i18n.changeLanguage(lang); // Apply language instantly
    setSettings({ ...settings, language: lang });
  };

  const handleChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    applyLanguage(e.target.value);
  };

  const handleQuickToggle = () => {
    const systemLangs = typeof navigator !== "undefined"
      ? ((navigator.languages || [navigator.language]) as string[])
      : [];
    const systemLang = resolveSystemLanguage(availableLanguages, systemLangs, "es-ES");
    const targetSystem = systemLang === "en-US" ? "es-ES" : systemLang;
    const current = settings.language || i18n.language || "en-US";
    const nextLang = current === "en-US" ? targetSystem : "en-US";
    applyLanguage(nextLang);
  };

  return (
    <Card>
      <div
        style={{ paddingBottom: 20, display: "flex", gap: 10, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}
      >
        <label htmlFor="language-select">{t("settings.about.selectorSelectLanguage")}:</label>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <select id="language-select" value={settings.language || i18n.language || ""} onChange={handleChange}>
            {languageOptions.map(({ code, name }) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
          <Button
            id="language-quick-toggle"
            className="btn-small"
            label={t("settings.about.quickToggleLanguage", "EN ↔ System")}
            onClick={handleQuickToggle}
          />
        </div>
      </div>
    </Card>
  );
};

export default LanguageSelector;
