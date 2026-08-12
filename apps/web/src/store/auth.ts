import { create } from "zustand";
import { api } from "@/api/client";

export interface Benutzer {
  readonly id: string;
  readonly name: string;
}

export interface Arbeitsbereich {
  readonly name: string;
  readonly status: string;
}

type Modus = "passwort" | "oidc";

interface AuthZustand {
  /** `null` heisst: noch nicht gefragt. Nicht "nicht angemeldet". */
  benutzer: Benutzer | null;
  arbeitsbereich: Arbeitsbereich | null;
  modus: Modus | null;
  geprueft: boolean;
  pruefe: () => Promise<void>;
  anmelden: (benutzer: string, passwort: string) => Promise<void>;
  abmelden: () => Promise<void>;
}

/**
 * Der Anmeldezustand.
 *
 * **Kein `localStorage`-Zwischenspeicher mit sofortigem Rendern.** In der AAS Tools
 * Platform sieht ein Nutzer eine geaenderte Freischaltung erst nach dem Neuladen, und beim
 * Testen verwirrt das genau die Person, die die Rechte gerade vergeben hat. Der Server ist
 * die Wahrheit, gefragt wird er einmal beim Start.
 *
 * `geprueft` und `benutzer` sind zwei Angaben, weil "wir wissen es noch nicht" und "nicht
 * angemeldet" zwei Zustaende sind. Die Anmeldemaske zeigt vor der ersten Antwort **nichts**
 * an, statt kurz das Falsche zu behaupten.
 */
export const useAuth = create<AuthZustand>((set) => ({
  benutzer: null,
  arbeitsbereich: null,
  modus: null,
  geprueft: false,

  pruefe: async () => {
    // Der Modus zuerst, offen abrufbar: die Maske muss wissen, ob sie ein Formular oder
    // einen Knopf zeigt, bevor sie etwas zeigt.
    try {
      const { modus } = await api<{ modus: Modus }>("/api/auth/modus", {
        ohneWeiterleitung: true,
      });
      set({ modus });
    } catch {
      set({ modus: null });
    }

    try {
      const antwort = await api<{ benutzer: Benutzer; arbeitsbereich: Arbeitsbereich }>(
        "/api/auth/me",
        { ohneWeiterleitung: true },
      );
      set({
        benutzer: antwort.benutzer,
        arbeitsbereich: antwort.arbeitsbereich,
        geprueft: true,
      });
    } catch {
      set({ benutzer: null, arbeitsbereich: null, geprueft: true });
    }
  },

  anmelden: async (benutzer, passwort) => {
    await api("/api/auth/login", { method: "POST", body: { benutzer, passwort } });
    const antwort = await api<{ benutzer: Benutzer; arbeitsbereich: Arbeitsbereich }>(
      "/api/auth/me",
    );
    set({ benutzer: antwort.benutzer, arbeitsbereich: antwort.arbeitsbereich, geprueft: true });
  },

  abmelden: async () => {
    await api("/api/auth/logout", { method: "POST" });
    set({ benutzer: null, arbeitsbereich: null });
  },
}));
