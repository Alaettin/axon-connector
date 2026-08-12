import { useEffect } from "react";
import { Navigate, Outlet, useNavigate } from "react-router";
import { onSitzungAbgelaufen } from "@/api/client";
import { useAuth } from "@/store/auth";

/**
 * Laesst nur Angemeldete durch.
 *
 * Vor der ersten Antwort des Servers wird **nichts** entschieden: `geprueft` und
 * `benutzer` sind zwei Angaben, weil "wir wissen es noch nicht" und "nicht angemeldet"
 * zwei Zustaende sind. Wer hier sofort auf die Anmeldung lenkt, wirft bei jedem Neuladen
 * jeden kurz hinaus.
 */
export function Waechter() {
  const { benutzer, geprueft } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    // Der Klient kennt den Router nicht, er meldet nur, dass die Sitzung weg ist.
    onSitzungAbgelaufen(() => {
      void navigate("/anmeldung", { replace: true });
    });
    return () => {
      onSitzungAbgelaufen(null);
    };
  }, [navigate]);

  if (!geprueft) return null;
  if (benutzer === null) return <Navigate to="/anmeldung" replace />;
  return <Outlet />;
}
