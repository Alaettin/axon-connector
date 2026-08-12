/*
 * Traegt die gewaehlte Sprache ins Dokument, **bevor** das erste Bild gezeichnet wird.
 *
 * Dieselbe Logik wie in `src/store/ansicht.ts`, bewusst ein zweites Mal: hier laeuft noch
 * kein Modul. Ohne diese Zeilen stuende fuer einen Augenblick `lang="de"` an einer englischen
 * Oberflaeche, und die Silbentrennung des Browsers richtet sich danach.
 *
 * **Eine eigene Datei und kein Inline-Skript.** Der gebaute Dienst schickt
 * `script-src 'self'`; inline geschrieben wird es dort geblockt, und zwar still: im
 * Entwicklungsbetrieb greift die Kopfzeile nicht, also faellt es erst im gebauten Stand auf.
 * Gefunden am 12.08.2026 genau so.
 */
(function () {
  try {
    var roh = localStorage.getItem("axon-connector-ansicht");
    var s = roh ? JSON.parse(roh).sprache : null;
    if (s !== "de" && s !== "en") {
      s = navigator.language.toLowerCase().indexOf("en") === 0 ? "en" : "de";
    }
    document.documentElement.lang = s;
  } catch (e) {
    /* Gesperrter Speicher: dann bleibt es beim Wert im Markup. */
  }
})();
