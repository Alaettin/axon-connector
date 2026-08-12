import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/api/client";
import { Fussleiste } from "@/components/Fussleiste";
import { Marke } from "@/components/Marke";
import { groesseLesbar } from "@/lib/utils";
import { useAuth } from "@/store/auth";

interface Konnektor {
  readonly id: string;
  readonly name: string;
  readonly status: string;
  readonly schluessel: string;
  readonly basisAdresse: string;
}

interface Kontingente {
  readonly konnektoren: { belegt: number; grenze: number };
  readonly ablageBytes: { belegt: number; grenze: number };
  readonly assets: { belegt: number; grenze: number };
}

/**
 * Die Konnektorliste.
 *
 * **Sie ist nicht der Bildschirm aus dem UI-UX-Briefing.** Der ist mit dem Nachtrag vom
 * 12.08.2026 gestrichen, gewechselt wird spaeter ueber das Popover in der Kopfzeile. Was
 * hier steht, ist das Geruest von Auftrag 1: es belegt, dass die Sitzung traegt, dass ein
 * Arbeitsbereich entsteht und dass Anlegen und Loeschen durchlaufen. Die sechs Bereiche
 * aus den Entwuerfen kommen in Auftrag 3.
 */
export function KonnektorenRoute() {
  const { benutzer, arbeitsbereich, abmelden } = useAuth();
  const [liste, setListe] = useState<Konnektor[]>([]);
  const [kontingente, setKontingente] = useState<Kontingente | null>(null);
  const [name, setName] = useState("");
  const [fehler, setFehler] = useState<string | null>(null);
  const [laedtErstmals, setLaedtErstmals] = useState(true);

  /**
   * `still` laesst den Ladehinweis weg.
   *
   * Ein Ladehinweis ist beim **ersten** Laden richtig und beim Nachladen falsch: die Daten
   * stehen dann ja schon da, und eine eingeschobene Zeile schoebe die Liste um ihre eigene
   * Hoehe hin und zurueck. Das sieht aus wie ein Fehler in der Grafik.
   */
  const neuLaden = useCallback(async (still = false) => {
    if (!still) setLaedtErstmals(true);
    try {
      const antwort = await api<{ konnektoren: Konnektor[]; kontingente: Kontingente }>(
        "/api/konnektoren",
      );
      setListe(antwort.konnektoren);
      setKontingente(antwort.kontingente);
    } catch (ursache) {
      setFehler(ursache instanceof ApiError ? ursache.text : "Die Liste ließ sich nicht laden.");
    } finally {
      setLaedtErstmals(false);
    }
  }, []);

  useEffect(() => {
    void neuLaden();
  }, [neuLaden]);

  async function anlegen(ereignis: React.FormEvent) {
    ereignis.preventDefault();
    setFehler(null);
    try {
      await api("/api/konnektoren", { method: "POST", body: { name: name.trim() } });
      setName("");
      await neuLaden(true);
    } catch (ursache) {
      setFehler(ursache instanceof ApiError ? ursache.text : "Anlegen ist gescheitert.");
    }
  }

  async function entfernen(k: Konnektor) {
    setFehler(null);
    try {
      await api(`/api/konnektoren/${k.id}`, { method: "DELETE" });
      await neuLaden(true);
    } catch (ursache) {
      setFehler(ursache instanceof ApiError ? ursache.text : "Löschen ist gescheitert.");
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header
        data-glas
        className="relative z-3 flex items-center gap-5 px-6"
        style={{ height: "var(--h-kopfzeile)", borderRadius: 0, borderWidth: "0 0 1px 0" }}
      >
        <Marke />
        <div className="ml-auto flex items-center gap-4">
          {arbeitsbereich !== null && (
            <span className="mikro">Arbeitsbereich: {arbeitsbereich.name}</span>
          )}
          <button
            onClick={() => void abmelden()}
            className="transition-colors"
            style={{
              fontSize: "var(--t-ui)",
              color: "var(--c-schrift-still)",
              border: "1px solid var(--glas-rand)",
              borderRadius: "var(--radius-knopf)",
              padding: "6px 12px",
            }}
          >
            Abmelden
          </button>
          <span
            title={benutzer?.name}
            className="flex items-center justify-center"
            style={{
              width: 30,
              height: 30,
              borderRadius: "50%",
              border: "1px solid var(--glas-rand)",
              fontSize: "var(--t-ui)",
            }}
          >
            {(benutzer?.name ?? "?").slice(0, 2).toUpperCase()}
          </span>
        </div>
      </header>

      <main className="relative z-3 flex-1 px-6 py-6">
        <h1
          className="font-mark"
          style={{
            fontSize: "var(--t-page)",
            letterSpacing: "var(--tr-page)",
            fontWeight: 500,
            lineHeight: 1.05,
          }}
        >
          Konnektoren
        </h1>

        {kontingente !== null && (
          <p className="mt-2" style={{ color: "var(--c-schrift-stiller)", fontSize: "var(--t-ui)" }}>
            {kontingente.konnektoren.belegt} von {kontingente.konnektoren.grenze} Konnektoren,{" "}
            {groesseLesbar(kontingente.ablageBytes.belegt)} von{" "}
            {groesseLesbar(kontingente.ablageBytes.grenze)} belegt
          </p>
        )}

        <form onSubmit={anlegen} className="mt-6 flex items-center gap-3">
          <input
            value={name}
            onChange={(e) => {
              setName(e.target.value);
            }}
            placeholder="name-des-konnektors"
            className="outline-none"
            style={{
              background: "rgb(255 255 255 / 0.04)",
              border: "1px solid var(--glas-rand)",
              borderRadius: "var(--radius-feld)",
              padding: "9px 11px",
              fontSize: "var(--t-ui)",
              color: "var(--c-schrift)",
              minWidth: 260,
            }}
          />
          <button
            type="submit"
            style={{
              background: "var(--c-akzent)",
              color: "#06203f",
              borderRadius: "var(--radius-knopf)",
              padding: "9px 16px",
              fontSize: "var(--t-ui)",
              fontWeight: 500,
            }}
          >
            Konnektor anlegen
          </button>
        </form>

        {fehler !== null && (
          <p role="alert" className="mt-4" style={{ color: "var(--c-fehler-text)" }}>
            {fehler}
          </p>
        )}

        <div className="mt-6 flex flex-col gap-3">
          {laedtErstmals ? (
            <p style={{ color: "var(--c-schrift-stiller)" }}>Konnektoren werden geladen.</p>
          ) : liste.length === 0 ? (
            <p style={{ color: "var(--c-schrift-stiller)", lineHeight: 1.5 }}>
              Noch kein Konnektor angelegt. Der erste entsteht über das Feld darüber, danach
              werden Datenmodell und Assets gefüllt.
            </p>
          ) : (
            liste.map((k) => (
              <div
                key={k.id}
                data-glas
                className="flex items-center gap-4 px-4 py-3"
                style={{ borderRadius: "var(--radius-karte)" }}
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <span style={{ fontSize: "14px", fontWeight: 500 }}>{k.name}</span>
                  <span
                    className="font-mono truncate"
                    style={{ fontSize: "var(--t-mono)", color: "var(--c-schrift-stiller)" }}
                  >
                    {k.basisAdresse}
                  </span>
                </div>
                <button
                  onClick={() => void navigator.clipboard.writeText(k.basisAdresse)}
                  className="ml-auto"
                  style={{
                    fontSize: "var(--t-ui)",
                    color: "var(--c-schrift-still)",
                    border: "1px solid var(--glas-rand)",
                    borderRadius: "var(--radius-knopf)",
                    padding: "6px 12px",
                  }}
                >
                  Adresse kopieren
                </button>
                <button
                  onClick={() => void entfernen(k)}
                  style={{
                    fontSize: "var(--t-ui)",
                    color: "var(--c-fehler-text)",
                    border: "1px solid rgb(226 59 78 / 0.4)",
                    borderRadius: "var(--radius-knopf)",
                    padding: "6px 12px",
                  }}
                >
                  Entfernen
                </button>
              </div>
            ))
          )}
        </div>
      </main>

      <Fussleiste rechts={<span className="mikro">Fassung {__APP_VERSION__}</span>} />
    </div>
  );
}
