-- Normalisiert den Abholweg gespeicherter Dokumente.
--
-- Die Tabelle des DTI Connector Guide im Kapitel „Document Value Retrieval" fuehrt
-- `By Value` als „supported only for image documents". Ein Nicht-Bild auf `weg = 'wert'`
-- ist damit ein Zustand, den es nicht geben darf. Vorher entstand er bei jedem
-- Excel-Import, denn der setzte den Weg fest auf `wert`.
--
-- Kein Schemawechsel, nur Daten. Die Auslieferung leitet den Weg ohnehin ab, diese
-- Wanderung sorgt dafuer, dass der Bestandsbericht und die Oberflaeche nicht weiter einen
-- Weg anzeigen, der nicht mehr gilt.
--
-- Bilder bleiben unberuehrt (`image/`, aber nicht `image/vnd.`: `image/vnd.dwg` und
-- `image/vnd.dxf` sind bei IANA unter `image/` registriert, sind aber CAD-Zeichnungen).
-- `referenz` bleibt ebenfalls unberuehrt, eine Adresse ist eine Wahl des Kunden.
UPDATE `werte`
SET `weg` = 'ticket'
WHERE `weg` = 'wert'
  AND `datei_id` IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM `eigenschaften` AS `e`
    WHERE `e`.`konnektor_id` = `werte`.`konnektor_id`
      AND `e`.`property_id` = `werte`.`property_id`
      AND `e`.`typ` = 'document'
  )
  AND EXISTS (
    SELECT 1 FROM `dateien` AS `d`
    WHERE `d`.`id` = `werte`.`datei_id`
      AND NOT (`d`.`mime_type` LIKE 'image/%' AND `d`.`mime_type` NOT LIKE 'image/vnd.%')
  );
