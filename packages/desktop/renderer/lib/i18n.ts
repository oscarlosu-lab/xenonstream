import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { resolveAvailableLanguage } from "../../shared/languageMigration";

import arSA from "../languages/ar-SA.json";
import deDE from "../languages/de-DE.json";
import enUS from "../languages/en-US.json";
import esES from "../languages/es-ES.json";
import frFR from "../languages/fr-FR.json";
import hiIN from "../languages/hi-IN.json";
import idID from "../languages/id-ID.json";
import itIT from "../languages/it-IT.json";
import jaJP from "../languages/ja-JP.json";
import koKR from "../languages/ko-KR.json";
import plPL from "../languages/pl-PL.json";
import ptBR from "../languages/pt-BR.json";
import ruRU from "../languages/ru-RU.json";
import trTR from "../languages/tr-TR.json";
import ukUA from "../languages/uk-UA.json";
import zhCN from "../languages/zh-CN.json";

// Language used when no translation matches or when a translation is missing
const FALLBACK_LANGUAGE = "en-US";

const resources: Record<string, { translation: any }> = {
  "ar-SA": arSA,
  "de-DE": deDE,
  "en-US": enUS,
  "es-ES": esES,
  "fr-FR": frFR,
  "hi-IN": hiIN,
  "id-ID": idID,
  "it-IT": itIT,
  "ja-JP": jaJP,
  "ko-KR": koKR,
  "pl-PL": plPL,
  "pt-BR": ptBR,
  "ru-RU": ruRU,
  "tr-TR": trTR,
  "uk-UA": ukUA,
  "zh-CN": zhCN,
};

let isInitStarted = false;

// Pick the language to display: the saved one (migrating legacy codes) when we have a
// translation for it, otherwise the first system language we have a translation for, otherwise English.
function resolveLanguage(preferred?: string): string {
  const available = Object.keys(resources);
  const systemLanguages = typeof navigator !== "undefined" ? (navigator.languages || [navigator.language]) as string[] : [];
  return resolveAvailableLanguage(preferred, available, systemLanguages, FALLBACK_LANGUAGE);
}

// Function to initialize i18n with language from settings.
// The first call initializes i18next, later calls only switch the language.
export function initI18nWithLanguage(settings) {
  const language = resolveLanguage(settings?.language);

  if (isInitStarted) {
    if (i18n.language !== language) {
      console.log("[i18n] Changing language to:", language);
      i18n.changeLanguage(language);
    }
    return;
  }
  isInitStarted = true;

  console.log("[i18n] Initializing i18n with language:", language);
  i18n.use(initReactI18next).init({
    resources,
    lng: language,
    fallbackLng: FALLBACK_LANGUAGE,
    interpolation: {
      escapeValue: false,
    },
  }).then(() => {
    console.log("[i18n] i18n initialized. Current language:", i18n.language);
  }).catch((err) => {
    console.error("[i18n] i18n initialization error:", err);
  });
}

export default i18n;
