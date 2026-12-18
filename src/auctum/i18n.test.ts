import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LANGUAGE_LABELS, t, type SupportedLang } from "./i18n";

const REQUIRED_KEYS = [
  "appTitle",
  "languageLabel",
  "openWizardBtn",
  "homeTab",
  "plotsTab",
  "intakeTab",
  "auditTab",
  "paymentsTab",
  "containerTab",
  "vaultTab",
  "memosTab",
  "atlasTab",
  "researchTab",
  "manualTab",
  "sunlightOn",
  "sunlightOff",
  "syncOnline",
  "syncOffline",
  "stepGuideTitle",
  "stepGuideSubtitle",
  "wizardOverlayEyebrow",
  "wizardOverlayTitle",
  "wizardOverlaySubtitle",
  "wizardS1Title",
  "wizardS2Title",
  "wizardS3Title",
  "wizardS4Title",
  "wizardS1ArrowLabel",
  "wizardS2ArrowLabel",
  "wizardS3ArrowLabel",
  "wizardS4ArrowLabel",
  "wizardNext",
  "wizardBack",
  "wizardFinish",
  "stationFarm",
  "stationDock",
  "stationVault",
];

describe("Coffee exporter i18n localization", () => {
  it("supports Spanish, Portuguese, Vietnamese, and all 8 major exporter/importer languages", () => {
    const langs = Object.keys(LANGUAGE_LABELS) as SupportedLang[];
    assert.ok(langs.includes("en"));
    assert.ok(langs.includes("es"));
    assert.ok(langs.includes("pt"));
    assert.ok(langs.includes("vi"));
    assert.equal(langs.length, 8);
  });

  it("provides non-empty localized translations for every header tab and onboarding wizard step", () => {
    const langs = Object.keys(LANGUAGE_LABELS) as SupportedLang[];
    for (const lang of langs) {
      for (const key of REQUIRED_KEYS) {
        const val = t(lang, key);
        assert.ok(val && val !== key, `Missing or fallback translation for ${lang}.${key}`);
      }
    }
  });
});
