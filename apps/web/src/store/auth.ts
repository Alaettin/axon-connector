import { create } from "zustand";
import { api } from "@/api/client";

export interface Benutzer {
  readonly id: string;
  readonly name: string;
}

export interface Arbeitsbereich {
  readonly id: string;
  readonly name: string;
  readonly status: string;
  /** Gehoert der Bereich einer Organisation? Sonst ist es der persoenliche. */
  readonly organisation: boolean;
}

type Modus = "passwort" | "oidc";

interface AuthZustand {
  /** `null` heisst: noch nicht gefragt. Nicht "nicht angemeldet". */
  benutzer: Benutzer | null;
  /** Der persoenliche zuerst, danach die der Organisationen. Leer, solange nichts geprueft ist. */
  arbeitsbereiche: readonly Arbeitsbereich[];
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
  arbeitsbereiche: [],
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
      const antwort = await api<{ benutzer: Benutzer; arbeitsbereiche: Arbeitsbereich[] }>(
        "/api/auth/me",
        { ohneWeiterleitung: true },
      );
      set({
        benutzer: antwort.benutzer,
        arbeitsbereiche: antwort.arbeitsbereiche,
        geprueft: true,
      });
    } catch {
      set({ benutzer: null, arbeitsbereiche: [], geprueft: true });
    }
  },

  anmelden: async (benutzer, passwort) => {
    await api("/api/auth/login", { method: "POST", body: { benutzer, passwort } });
    const antwort = await api<{ benutzer: Benutzer; arbeitsbereiche: Arbeitsbereich[] }>(
      "/api/auth/me",
    );
    set({ benutzer: antwort.benutzer, arbeitsbereiche: antwort.arbeitsbereiche, geprueft: true });
  },

  abmelden: async () => {
    await api("/api/auth/logout", { method: "POST" });
    set({ benutzer: null, arbeitsbereiche: [] });
  },
}));
