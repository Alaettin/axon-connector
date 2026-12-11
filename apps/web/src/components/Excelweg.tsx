import { useTranslation } from "react-i18next";
import { Beanstandungszeile, Dialog, Knopf, Zahl } from "@/bausteine/Bausteine";
import { useTabellenweg, Vorschaufuss } from "@/components/Tabellenweg";
import type { ExcelVorschau } from "@/daten/typen";

/**
 * Der Excel-Weg eines Konnektors: Tabelle im Format des Excel Connectors herunterladen oder
 * einlesen, mit Vorschau vor dem Übernehmen.
 *
 * Seit dem 11.12.2026 in den Einstellungen statt als Knöpfe im Raster: die Bereiche sind
 * zum Arbeiten da, Ein- und Ausgabe des ganzen Bestands gehört an eine Stelle.
 */
export function useExcelweg(konnektorId: string, fertig: () => Promise<void>) {
  const { t } = useTranslation();
  return useTabellenweg<ExcelVorschau>({
    herunterPfad: `/api/konnektoren/${konnektorId}/excel`,
    vorschauPfad: `/api/konnektoren/${konnektorId}/excel/vorschau`,
    uebernahmePfad: `/api/konnektoren/${konnektorId}/excel`,
    textHeraus: t("assets.excelExport"),
    textHerein: t("assets.excelImport"),
    titelHeraus: t("assets.excelExportHinweis"),
    titelHerein: t("assets.excelImportHinweis"),
    fehlerLesen: t("assets.fehlerLesen"),
    fehlerUebernahme: t("assets.fehlerUebernahme"),
    fertig,
  });
}

/**
 * Was aus einer Excel-Datei gelesen wurde, bevor irgendetwas geschrieben ist.
 *
 * Der ganze Fortschritt gegenüber dem Vorgänger steht in diesem Dialog: eine verrutschte
 * Hierarchie oder eine fehlende Datei fällt hier auf und nicht beim Kunden. Fehler sperren
 * das Übernehmen, Warnungen nicht.
 */
export function Excelvorschau({ weg }: { weg: ReturnType<typeof useTabellenweg<ExcelVorschau>> }) {
  const { t } = useTranslation();
  const gelesen = weg.gelesen;
  const blockierend = (gelesen?.beanstandungen ?? []).filter((b) => b.art === "fehler");

  return (
    <Dialog
      mikro={gelesen === null ? undefined : t("assets.importMikro", { blatt: gelesen.ueberblick.blatt })}
      titel={t("assets.importTitel")}
      schliessen={weg.abbrechen}
      fuss={
        gelesen === null ? (
          <Knopf onClick={weg.abbrechen} style={{ color: "var(--c-schrift)" }}>
            {t("allgemein.schliessen")}
          </Knopf>
        ) : (
          <Vorschaufuss
            uebernehmen={() => void weg.uebernehmen()}
            abbrechen={weg.abbrechen}
            gesperrt={blockierend.length > 0}
            laeuft={weg.laeuft}
            laeuftText={t("assets.uebernimmt")}
            warnend
            satz={
              blockierend.length > 0
                ? t("assets.fehlerBlockieren")
                : t("assets.ersetztBestand")
            }
          />
        )
      }
    >
      {weg.fehler !== null && (
        <span role="alert" style={{ color: "var(--c-fehler-text)", fontSize: "var(--t-ui)" }}>
          {weg.fehler}
        </span>
      )}

      {gelesen !== null && (
        <>
          <div style={{ display: "flex", gap: 22, flexWrap: "wrap" }}>
            <Zahl wert={gelesen.ueberblick.ebenen} text={t("assets.ebenen")} />
            <Zahl wert={gelesen.ueberblick.assets} text={t("assets.assets")} />
            <Zahl wert={gelesen.ueberblick.eigenschaften} text={t("assets.eigenschaften")} />
            <Zahl wert={gelesen.ueberblick.werte} text={t("assets.werte")} />
            <Zahl
              wert={gelesen.ueberblick.sprachen.map((s) => s.toUpperCase()).join(" ") || "—"}
              text={t("assets.sprachen")}
            />
          </div>

          {gelesen.beanstandungen.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span className="mikro">{t("assets.beanstandungen")}</span>
              {gelesen.beanstandungen.map((b, i) => (
                <Beanstandungszeile key={i} b={b} />
              ))}
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}
