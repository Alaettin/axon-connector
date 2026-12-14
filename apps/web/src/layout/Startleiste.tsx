import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { NavLink, useLocation } from "react-router";
import { api } from "@/api/client";
import { Kreuz } from "@/bausteine/Bausteine";
import type { Bestand } from "@/daten/typen";

const AUS = (id: string) => `axon-connector:startleiste-aus:${id}`;

/**
 * Die ersten Schritte eines Konnektors, bis alle erledigt sind: Datenmodell, Assets, und
 * dass die DTI die Adresse zum ersten Mal gerufen hat. Die Häkchen kommen aus dem echten
 * Stand, nicht aus Klicks; ausblenden lässt sie sich je Konnektor.
 */
export function Startleiste({
  konnektorId,
  bestand,
}: {
  konnektorId: string;
  bestand: Bestand | null;
}) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const [aus, setAus] = useState(() => localStorage.getItem(AUS(konnektorId)) === "1");
  const [ersterAbruf, setErsterAbruf] = useState<number | null | undefined>(undefined);

  const modell = (bestand?.eigenschaften.length ?? 0) > 0;
  const assets = (bestand?.items.length ?? 0) > 0;
  const abruf = ersterAbruf !== null && ersterAbruf !== undefined;

  // Nachfragen bei jedem Bereichswechsel, solange der erste Abruf fehlt: ein Probeaufruf im
  // Bereich API zählt mit, und danach soll das Häkchen beim nächsten Schritt dastehen.
  useEffect(() => {
    if (aus || abruf) return;
    let aktuell = true;
    api<{ ersterAbrufAm: number | null }>(`/api/konnektoren/${konnektorId}`)
      .then((k) => {
        if (aktuell) setErsterAbruf(k.ersterAbrufAm);
      })
      .catch(() => undefined);
    return () => {
      aktuell = false;
    };
  }, [konnektorId, pathname, aus, abruf]);

  if (aus || bestand === null || ersterAbruf === undefined) return null;
  if (modell && assets && abruf) return null;

  const schritte = [
    { fertig: modell, text: t("start.modell"), pfad: "datenmodell" },
    { fertig: assets, text: t("start.assets"), pfad: "assets" },
    { fertig: abruf, text: t("start.abruf"), pfad: "api" },
  ];
  const erledigt = schritte.filter((s) => s.fertig).length;

  return (
    <nav aria-label={t("start.titel")} className="startleiste">
      <span style={{ fontWeight: 600 }}>{t("start.titel")}</span>
      <span style={{ color: "var(--c-schrift-still)" }}>
        {t("start.stand", { erledigt, gesamt: schritte.length })}
      </span>
      <ol
        style={{
          display: "flex",
          gap: 6,
          margin: 0,
          padding: 0,
          listStyle: "none",
          flex: 1,
          flexWrap: "wrap",
        }}
      >
        {schritte.map((s, i) => (
          <li key={s.pfad}>
            <NavLink
              to={`/k/${konnektorId}/${s.pfad}`}
              className={s.fertig ? "start-schritt start-fertig" : "start-schritt"}
            >
              <span aria-hidden className="start-marke">
                {s.fertig ? "✓" : String(i + 1)}
              </span>
              {s.text}
              {s.fertig && <span className="sr-only">{t("start.erledigt")}</span>}
            </NavLink>
          </li>
        ))}
      </ol>
      <Kreuz
        titel={t("start.ausblenden")}
        style={{ color: "var(--c-schrift-still)", fontSize: 16, padding: "2px 7px" }}
        onClick={() => {
          localStorage.setItem(AUS(konnektorId), "1");
          setAus(true);
        }}
      />
    </nav>
  );
}
