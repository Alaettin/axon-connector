import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router";
import { ApiError } from "@/api/client";
import { Fussleiste } from "@/components/Fussleiste";
import { Marke } from "@/components/Marke";
import { useAuth } from "@/store/auth";

/**
 * Gruende, mit denen der Rueckweg vom Hub auf dieser Seite landen kann.
 *
 * Jeder bekommt einen eigenen Satz. Ein Sammelsatz "Anmeldung fehlgeschlagen" laesst den
 * Nutzer raten, ob er selbst abgebrochen hat oder ob der Dienst falsch eingerichtet ist,
 * und das sind zwei sehr verschiedene naechste Schritte.
 */
const RUECKWEG_GRUENDE = [
  "abgelehnt",
  "hub",
  "unvollstaendig",
  "abgelaufen",
  "state",
  "token",
  "kein-hub",
  "unbekannt",
] as const;

export function AnmeldungRoute() {
  const { t } = useTranslation();
  const { modus, benutzer, geprueft, anmelden, pruefe } = useAuth();
  const navigate = useNavigate();
  const [suche] = useSearchParams();

  /*
   * Die Anmeldemaske fragt **selbst**, womit sich dieser Dienst anmeldet.
   *
   * Sie hing bis zum 12.08.2026 daran, dass eine andere Route vorher geladen hatte. Wer
   * `/anmeldung` als Lesezeichen aufrief oder die Seite dort neu lud, sah eine leere Karte
   * und in der Fußleiste "Schnittstelle antwortet nicht", obwohl alles lief. Eine Maske,
   * die von einer anderen Route abhängt, ist keine.
   */
  useEffect(() => {
    if (modus === null) void pruefe();
  }, [modus, pruefe]);

  const [name, setName] = useState("");
  const [passwort, setPasswort] = useState("");
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);

  const rueckwegGrund = suche.get("fehler");

  useEffect(() => {
    if (benutzer !== null) void navigate("/konnektoren", { replace: true });
  }, [benutzer, navigate]);

  async function abschicken(ereignis: React.FormEvent) {
    ereignis.preventDefault();
    setFehler(null);
    setLaeuft(true);
    try {
      await anmelden(name, passwort);
      void navigate("/konnektoren", { replace: true });
    } catch (ursache) {
      setFehler(ursache instanceof ApiError ? ursache.text : t("anmeldung.gescheitert"));
    } finally {
      setLaeuft(false);
    }
  }

  return (
    <div
      className="flex min-h-screen flex-col"
      // Die Fußzeile liegt fest am unteren Rand; ohne den reservierten Streifen schöbe sie
      // sich über die Karte, sobald das Fenster niedrig wird.
      style={{ paddingBottom: "var(--h-fussleiste)", boxSizing: "border-box" }}
    >
      <main className="relative z-3 flex flex-1 items-center justify-center px-6">
        <div className="w-full" style={{ maxWidth: 356 }}>
          <div className="mb-7">
            <Marke gross />
          </div>

          <div
            data-glas
            className="p-6"
            style={{ borderRadius: "var(--radius-karte)" }}
          >
            {/*
              Vor der ersten Antwort steht hier nichts. Die Maske weiss noch nicht, ob sie
              ein Formular oder einen Knopf zeigt, und kurz das Falsche zu behaupten ist
              schlechter als einen Augenblick leer zu bleiben.
            */}
            {!geprueft && modus === null ? (
              <p style={{ color: "var(--c-schrift-stiller)" }}>&nbsp;</p>
            ) : modus === "oidc" ? (
              <>
                <p
                  className="mb-5"
                  style={{ color: "var(--c-schrift-still)", lineHeight: 1.5, textWrap: "pretty" }}
                >
{t("anmeldung.hubSatz")}
                </p>
                <a
                  href="/api/auth/anmelden"
                  onClick={() => {
                    setLaeuft(true);
                  }}
                  className="flex w-full items-center justify-center gap-2 font-medium transition-colors"
                  style={{
                    background: laeuft ? "rgb(0 165 135 / 0.55)" : "var(--c-akzent)",
                    color: "#06203f",
                    borderRadius: "var(--radius-knopf)",
                    padding: "10px 16px",
                    fontSize: "var(--t-ui)",
                    letterSpacing: "var(--tr-ui)",
                  }}
                >
                  {t(laeuft ? "anmeldung.hubLaeuft" : "anmeldung.hubKnopf")}
                </a>
              </>
            ) : (
              <form onSubmit={abschicken} className="flex flex-col gap-4">
                <p style={{ color: "var(--c-schrift-still)", lineHeight: 1.5 }}>
                  {t("anmeldung.passwortSatz")}
                </p>
                <Feld
                  beschriftung={t("anmeldung.benutzername")}
                  wert={name}
                  setzen={setName}
                  autoComplete="username"
                />
                <Feld
                  beschriftung={t("anmeldung.passwort")}
                  wert={passwort}
                  setzen={setPasswort}
                  typ="password"
                  autoComplete="current-password"
                />
                <button
                  type="submit"
                  disabled={laeuft}
                  className="mt-1 font-medium transition-colors"
                  style={{
                    background: laeuft ? "rgb(0 165 135 / 0.55)" : "var(--c-akzent)",
                    color: "#06203f",
                    borderRadius: "var(--radius-knopf)",
                    padding: "10px 16px",
                    fontSize: "var(--t-ui)",
                  }}
                >
                  {t(laeuft ? "anmeldung.laeuft" : "anmeldung.anmelden")}
                </button>
              </form>
            )}

            {(fehler !== null || rueckwegGrund !== null) && (
              <p
                role="alert"
                className="mt-4"
                style={{ color: "var(--c-fehler-text)", fontSize: "var(--t-ui)", lineHeight: 1.45 }}
              >
                {fehler ??
                  (RUECKWEG_GRUENDE.includes(rueckwegGrund as (typeof RUECKWEG_GRUENDE)[number])
                    ? t(`anmeldung.grund.${rueckwegGrund ?? ""}`)
                    : t("anmeldung.gescheitert"))}
              </p>
            )}

            <div className="my-5" style={{ height: 1, background: "var(--glas-rand)" }} />

            <div className="flex items-center justify-between">
              <span className="mikro">{t("anmeldung.fassung", { fassung: __APP_VERSION__ })}</span>
            </div>
          </div>
        </div>
      </main>

      <Fussleiste
        rechts={
          <span className="mikro flex items-center gap-2">
            <span
              aria-hidden
              style={{
                width: 6,
                height: 6,
                borderRadius: "50%",
                background: modus === null ? "var(--c-warn)" : "var(--c-akzent)",
              }}
            />
            {t(modus === null ? "anmeldung.unerreichbar" : "anmeldung.erreichbar")}
          </span>
        }
      />
    </div>
  );
}

function Feld({
  beschriftung,
  wert,
  setzen,
  typ = "text",
  autoComplete,
}: {
  beschriftung: string;
  wert: string;
  setzen: (w: string) => void;
  typ?: string;
  autoComplete?: string;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="mikro">{beschriftung}</span>
      <input
        type={typ}
        value={wert}
        autoComplete={autoComplete}
        onChange={(e) => {
          setzen(e.target.value);
        }}
        className="outline-none"
        style={{
          background: "rgb(255 255 255 / 0.04)",
          border: "1px solid var(--glas-rand)",
          borderRadius: "var(--radius-feld)",
          padding: "9px 11px",
          fontSize: "var(--t-ui)",
          color: "var(--c-schrift)",
        }}
      />
    </label>
  );
}
