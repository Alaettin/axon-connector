import { useEffect } from "react";
import { create } from "zustand";

/**
 * Wie viele Änderungen im gerade offenen Bereich noch nicht gespeichert sind.
 *
 * **Hier stehen keine Entwürfe, nur ihre Zahl.** Die Entwürfe selbst bleiben im Bereich, der
 * sie erzeugt: sie sind dort mit dem Raster verwoben, und sie hierher zu heben wäre ein
 * Umbau, der mit dem Fehler nichts zu tun hat. Für den Wächter reicht die Zahl, denn er
 * beantwortet genau eine Frage: darf diese Navigation ohne Rückfrage durchgehen?
 *
 * Der Wächter selbst sitzt im `KonnektorRahmen` und damit **über** allen Bereichen. Ein
 * Wächter je Bildschirm wäre sechsmal dieselbe Gelegenheit, ihn zu vergessen, und genau das
 * war die Rückmeldung: „das gilt für alle anderen Tabs auch".
 */

interface EntwurfsZustand {
  offen: number;
  setzeOffen: (n: number) => void;
}

export const useEntwuerfe = create<EntwurfsZustand>((set) => ({
  offen: 0,
  setzeOffen: (offen) => {
    set({ offen });
  },
}));

/**
 * Meldet die Zahl offener Änderungen an den Wächter, solange der Bereich steht.
 *
 * Beim Aufräumen wird auf 0 zurückgesetzt. Ohne das bliebe die Zahl nach einem bestätigten
 * Verwerfen stehen, und die **nächste** Navigation fragte noch einmal, obwohl nichts mehr
 * offen ist. Eine Rückfrage, die auch bei Harmlosem kommt, wird beim nächsten Mal überlesen.
 */
export function useMeldeOffen(anzahl: number): void {
  const setzeOffen = useEntwuerfe((z) => z.setzeOffen);
  useEffect(() => {
    setzeOffen(anzahl);
    return () => {
      setzeOffen(0);
    };
  }, [anzahl, setzeOffen]);
}
