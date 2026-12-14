import { useEffect } from "react";

const PRODUKT = "AXON Connector";

/** Setzt den Titel des Browser-Reiters, z. B. „Datenmodell · pumpen-demo · AXON Connector“. */
export function useSeitentitel(...teile: (string | undefined)[]) {
  const titel = [...teile.filter((t): t is string => t !== undefined && t !== ""), PRODUKT].join(" · ");
  useEffect(() => {
    document.title = titel;
  }, [titel]);
}
