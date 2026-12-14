/**
 * Vorschau des Adresskürzels, das der Server aus einem Namen ableitet
 * (`kuerzelAus` in `apps/server/src/services/konnektoren.ts`). Ist das Kürzel belegt, hängt
 * der Server noch `-2`, `-3` an; die Vorschau zeigt den Normalfall.
 */
export function kuerzelAus(anzeigename: string): string {
  const k = anzeigename
    .toLowerCase()
    .replaceAll("ä", "ae")
    .replaceAll("ö", "oe")
    .replaceAll("ü", "ue")
    .replaceAll("ß", "ss")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  return k === "" ? "konnektor" : k;
}
