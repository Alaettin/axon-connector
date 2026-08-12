import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { gespeicherteAnsicht } from "@/store/ansicht";
import de from "./de.json";
import en from "./en.json";

/**
 * Die Übersetzung.
 *
 * Beide Wörterbücher liegen **fest im Startbündel**, nicht nachgeladen. Sie sind zusammen
 * kleiner als eine der Schriftdateien, und ein nachgeladenes Wörterbuch bedeutete, dass die
 * Oberfläche für einen Augenblick ihre Schlüssel anzeigt. Das sieht kaputt aus.
 *
 * `fallbackLng: "de"` und kein Sprach-Erkenner: die Vorgabe bestimmt `store/ansicht.ts` aus
 * `navigator.language`, und zwei Stellen, die dasselbe entscheiden, entscheiden es
 * irgendwann verschieden.
 */
void i18n.use(initReactI18next).init({
  resources: { de: { translation: de }, en: { translation: en } },
  lng: gespeicherteAnsicht().sprache,
  fallbackLng: "de",
  interpolation: { escapeValue: false },
});

export default i18n;
