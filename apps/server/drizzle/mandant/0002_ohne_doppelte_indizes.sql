-- Entfernt zwei Indizes, die keine Abfrage je benutzt hat.
--
-- `wert_heiss (konnektor_id, item_id, property_id)` ist ein Praefix von `wert_je_sprache`,
-- `eigenschaft_property` ist spaltengleich mit `eigenschaft_je_konnektor`. Gemessen am
-- 11.12.2026 mit `EXPLAIN QUERY PLAN`: SQLite waehlt fuer jeden Lesepfad schon vorher den
-- eindeutigen Index, die Plaene sind mit und ohne diese beiden identisch. Gepflegt werden
-- mussten sie trotzdem bei jedem Schreiben.
--
-- Nur Indizes, keine Daten: jede bestehende Mandantendatei bleibt unveraendert lesbar.
-- `IF EXISTS`, damit eine Datei, an der jemand von Hand aufgeraeumt hat, nicht am Oeffnen
-- scheitert.
DROP INDEX IF EXISTS `eigenschaft_property`;--> statement-breakpoint
DROP INDEX IF EXISTS `wert_heiss`;
