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
 * Bis 11.12.2026 stand im Konnektor eine Seitenleiste. Sie nahm den Tabellen 240 px Breite,
 * und die Konnektorliste hatte eine andere Kopfzeile als die Bereiche.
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
