import { useCallback, useEffect, useState } from "react";
import { Outlet, useParams } from "react-router";
import { api, ApiError } from "@/api/client";
import { Rahmen } from "@/layout/Rahmen";
import type { Aenderung, Bestand, Konnektor } from "@/daten/typen";
import type { BereichKontext } from "@/daten/kontext";

/**
 * Lädt den Bestand einmal und gibt ihn an alle sechs Bereiche weiter.
 *
 * Sechsmal dieselbe Ladelogik wäre sechsmal dieselbe Gelegenheit, sie unterschiedlich zu
 * bauen. Und der Bestand ist der Teil, den alle Bereiche teilen.
 */
export function KonnektorRahmen() {
  const { konnektorId } = useParams();
  const [konnektor, setKonnektor] = useState<Konnektor | null>(null);
  const [bestand, setBestand] = useState<Bestand | null>(null);
  const [laedt, setLaedt] = useState(true);
  const [fehler, setFehler] = useState<string | null>(null);
  const [assetauswahl, setAssetauswahl] = useState<string[] | null>(null);

  /**
   * `still` lässt den Ladehinweis weg.
   *
   * Ein Ladehinweis ist beim **ersten** Laden richtig und beim Nachladen falsch: die Daten
   * stehen dann ja schon da, und eine eingeschobene Zeile schiebt die Tabelle um ihre eigene
   * Höhe hin und zurück. Das sieht aus wie ein Fehler in der Grafik.
   */
  const neuLaden = useCallback(
    async (still = false) => {
      if (konnektorId === undefined) return;
      if (!still) setLaedt(true);
      try {
        const k = await api<Konnektor>(`/api/konnektoren/${konnektorId}`);
        setKonnektor(k);
        const suffix =
          assetauswahl === null || assetauswahl.length === 0
            ? ""
            : `?assets=${assetauswahl.map(encodeURIComponent).join(",")}`;
        setBestand(await api<Bestand>(`/api/konnektoren/${konnektorId}/bestand${suffix}`));
        setFehler(null);
      } catch (ursache) {
        setFehler(ursache instanceof ApiError ? ursache.text : "Der Bestand ließ sich nicht laden.");
      } finally {
        setLaedt(false);
      }
    },
    [konnektorId, assetauswahl],
  );

  useEffect(() => {
    void neuLaden();
  }, [neuLaden]);

  const senden = useCallback(
    async (aenderungen: Aenderung[]) => {
      if (konnektorId === undefined) return;
      try {
        await api(`/api/konnektoren/${konnektorId}/aenderungen`, {
          method: "POST",
          body: { aenderungen },
        });
      } catch (ursache) {
        // Der Server wendet alles oder nichts an. Der Fehler geht deshalb unverändert an
        // den Bereich zurück, der seine Entwürfe stehen lässt.
        throw new Error(ursache instanceof ApiError ? ursache.text : "Speichern ist gescheitert.", {
          cause: ursache,
        });
      }
    },
    [konnektorId],
  );

  const kontext: BereichKontext = {
    konnektor: konnektor ?? {
      id: konnektorId ?? "",
      schluessel: "",
      name: "",
      status: "entwurf",
      angelegtAm: 0,
      geaendertAm: 0,
      basisAdresse: "",
    },
    bestand,
    laedt,
    neuLaden,
    senden,
    setAssetauswahl,
  };

  return (
    <Rahmen>
      {fehler !== null ? (
        <div role="alert" style={{ padding: 22, color: "var(--c-fehler-text)" }}>
          {fehler}
        </div>
      ) : (
        <Outlet context={kontext} />
      )}
    </Rahmen>
  );
}
