import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/api/client";
import { AnkerPopover, Knopf, ankerVon } from "@/bausteine/Bausteine";

export interface Hinweis {
  readonly art: "asset-ohne-werte" | "dokument-fehlt" | "ohne-sprache";
  readonly itemId: string;
  readonly propertyId: string | null;
}

interface Antwort {
  hinweise: Hinweis[];
  anzahl: Record<Hinweis["art"], number>;
}

const BREITE = 380;

/**
 * Der Zähler „n Hinweise" über dem Raster, mit einer Liste, aus der ein Klick zur Zelle
 * springt. Gerechnet wird im Dienst: das Raster kennt nur die Werte der sichtbaren Spalten.
 *
 * `stand` ist nur Auslöser: nach jedem Speichern kommt ein neuer Bestand, und dann zählt
 * der Dienst neu.
 */
export function Hinweise({
  konnektorId,
  stand,
  springen,
}: {
  konnektorId: string;
  stand: unknown;
  springen: (h: Hinweis) => void;
}) {
  const { t } = useTranslation();
  const [antwort, setAntwort] = useState<Antwort | null>(null);
  const [anker, setAnker] = useState<{ x: number; y: number } | null>(null);
  const halter = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let aktuell = true;
    api<Antwort>(`/api/konnektoren/${konnektorId}/hinweise`)
      .then((a) => {
        if (aktuell) setAntwort(a);
      })
      .catch(() => undefined);
    return () => {
      aktuell = false;
    };
  }, [konnektorId, stand]);

  if (antwort === null) return null;
  const gesamt = Object.values(antwort.anzahl).reduce((s, n) => s + n, 0);
  if (gesamt === 0) return null;

  const gruppen = (["dokument-fehlt", "ohne-sprache", "asset-ohne-werte"] as const).filter(
    (art) => antwort.anzahl[art] > 0,
  );

  return (
    <>
      <span ref={halter}>
        <Knopf
          onClick={() => {
            if (halter.current !== null) setAnker(ankerVon(halter.current, BREITE));
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <span
              aria-hidden
              style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--c-warn)" }}
            />
            {t("hinweise.knopf", { count: gesamt })}
          </span>
        </Knopf>
      </span>
      {anker !== null && (
        <AnkerPopover
          anker={anker}
          breite={BREITE}
          schliessen={() => {
            setAnker(null);
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", maxHeight: 420, overflow: "auto" }}>
            {gruppen.map((art) => (
              <section key={art} style={{ display: "flex", flexDirection: "column" }}>
                <h3 className="hinweis-gruppe">
                  {t(`hinweise.${art}`, { count: antwort.anzahl[art] })}
                </h3>
                {antwort.hinweise
                  .filter((h) => h.art === art)
                  .map((h) => (
                    <button
                      key={`${h.itemId}|${h.propertyId ?? ""}`}
                      type="button"
                      className="hinweis-zeile"
                      onClick={() => {
                        setAnker(null);
                        springen(h);
                      }}
                    >
                      <span className="font-mono">{h.itemId}</span>
                      {h.propertyId !== null && (
                        <span className="font-mono" style={{ color: "var(--c-schrift-still)" }}>
                          {h.propertyId}
                        </span>
                      )}
                    </button>
                  ))}
              </section>
            ))}
          </div>
        </AnkerPopover>
      )}
    </>
  );
}
