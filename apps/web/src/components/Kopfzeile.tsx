import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { NavLink } from "react-router";
import { Marke } from "@/components/Marke";
import { Profilmenue } from "@/components/Profilmenue";
import { Sprachknopf } from "@/components/Sprachknopf";

/**
 * Die Kopfzeile aller Seiten nach der Anmeldung, nach dem Rahmen der HMI-App: Marke links,
 * Sprache und Profil rechts, dazwischen was die Seite braucht (im Konnektor der Umschalter).
 *
 * Eine Kopfzeile für Liste und Bereiche, keine Seitenleiste: die nähme den Tabellen 240 px.
 */
export function Kopfzeile({ mitte }: { mitte?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="kopfzeile">
      <NavLink to="/konnektoren" aria-label={t("liste.titel")} style={{ display: "block", flex: "none" }}>
        <Marke />
      </NavLink>
      {mitte}
      <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 14 }}>
        <Sprachknopf />
        <Profilmenue />
      </div>
    </div>
  );
}
