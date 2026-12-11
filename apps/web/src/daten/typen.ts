/** Was der Server liefert. Eine Stelle, damit die Bereiche sich nicht widersprechen. */

export interface Konnektor {
  id: string;
  schluessel: string;
  name: string;
  angelegtAm: number;
  geaendertAm: number;
  basisAdresse: string;
  /** Anzahl Assets, nur in der Liste (`GET /api/konnektoren`). */
  assets?: number;
  /**
   * Wem er gehoert. Kommt aus der Liste, weil die ueber alle Bereiche geht: ohne die Angabe
   * saehe man zwei Konnektoren gleichen Anblicks und wuesste nicht, welcher geteilt ist.
   */
  arbeitsbereich?: { id: string; name: string; organisation: boolean };
}

export interface Kontingente {
  konnektoren: { belegt: number; grenze: number };
  ablageBytes: { belegt: number; grenze: number };
  assets: { belegt: number; grenze: number };
}

export interface BestandEigenschaft {
  propertyId: string;
  name: string;
  beschreibung: string;
  typ: string;
  mlp: boolean;
  filter: Record<string, string[]>;
  semanticIds: string[];
  belegt: number;
}

export interface BestandItem {
  itemId: string;
  hierarchiePfad: string[];
  werte: number;
}

export interface BestandWert {
  itemId: string;
  propertyId: string;
  sprache: string;
  wert: string;
  weg: string;
  dateiId: string | null;
  dateiName: string | null;
  mimeType: string | null;
  groesse: number | null;
}

export interface Bestand {
  sprachen: string[];
  ebenen: { level: number; name: string }[];
  eigenschaften: BestandEigenschaft[];
  items: BestandItem[];
  werte: BestandWert[];
  ausschnitt: boolean;
  /** Für welche Assets `werte` vollständig ist: `null` heißt alle, `[]` heißt keine. */
  werteFuer: string[] | null;
}

export interface DateiEintrag {
  id: string;
  name: string;
  mimeType: string;
  groesse: number;
  angelegtAm: number;
  wo: string;
  zuordnungen: number;
}

export interface Einstellungen {
  propertyTypeFormat: "zahl" | "zeichenkette";
  idsBereitstellen: boolean;
  valuesMimeType: boolean;
  valuesFilename: boolean;
  documentsMimeType: boolean;
  documentsFilename: boolean;
  sprachRueckfall: "auslassen" | "en";
  /** Die gepflegten Sprachen. Sie erscheinen im Raster, bevor der erste Wert darin steht. */
  sprachen: string[];
}

export interface Monitoring {
  gesamt: number;
  fehler: number;
  p50: number;
  p95: number;
  proStunde: { ok: number; fehler: number }[];
  jeEndpunkt: { endpunkt: string; anzahl: number; fehler: number; p95: number }[];
  letzte: {
    id: string;
    zeitpunkt: number;
    endpunkt: string;
    itemId: string | null;
    status: number;
    dauerMs: number;
    grund: string | null;
  }[];
  /**
   * Wie viele der gezählten Abrufe nur noch als Tageswert vorliegen.
   *
   * Nach 30 Tagen faltet der Dienst die Einzelzeilen zu einer Zeile je Tag. Für diesen Teil
   * gibt es keine Laufzeitverteilung, keine Aufschlüsselung je Endpunkt und keine Zeile in
   * der Liste unten. Der Bildschirm schreibt es dazu.
   */
  gefaltet: number;
  gefalteteDauerMs: number;
}

/** Eine gesammelte Änderung, wie der Server sie annimmt. */
export type Aenderung =
  | {
      art: "wert";
      itemId: string;
      propertyId: string;
      sprache?: string;
      wert?: string;
      weg?: "wert" | "referenz" | "ticket";
      dateiId?: string | null;
    }
  /** `stelle` ist die Position von 0 an, an der der Datenpunkt stehen soll. Ohne sie: ans Ende. */
  | {
      art: "eigenschaft-neu";
      propertyId: string;
      name?: string;
      typ?: "property" | "document";
      stelle?: number;
    }
  | {
      art: "eigenschaft-aendern";
      propertyId: string;
      name?: string;
      beschreibung?: string;
      typ?: "property" | "document";
      mlp?: boolean;
      filter?: Record<string, string[]>;
      semanticIds?: string[];
    }
  | { art: "eigenschaft-um"; vorher: string; nachher: string }
  | { art: "eigenschaft-weg"; propertyId: string }
  | { art: "item-neu"; itemId: string; hierarchiePfad?: string[]; stelle?: number }
  | { art: "item-um"; vorher: string; nachher: string }
  | { art: "item-weg"; itemId: string }
  | { art: "item-verschieben"; itemId: string; stelle: number }
  | { art: "eigenschaft-verschieben"; propertyId: string; stelle: number }
  /** Ein Asset umhängen. Betrifft **nur dieses** Asset, nicht alle mit demselben Knoten. */
  | { art: "item-hierarchie"; itemId: string; hierarchiePfad: string[] }
  /** Eine Ebene einfügen; alles darunter rutscht eine Stufe tiefer, samt aller Pfade. */
  | { art: "ebene-neu"; level: number; name: string }
  | { art: "ebene-um"; level: number; name: string }
  | { art: "ebene-weg"; level: number };

export interface Beanstandung {
  art: "fehler" | "warnung";
  text: string;
  zeile?: number;
}

/** Eine Eigenschaft, wie sie aus einem Datenmodellblatt gelesen wurde. */
export interface Modelleigenschaft {
  propertyId: string;
  name: string;
  beschreibung: string;
  typ: "property" | "document";
  mlp: boolean;
  semanticIds: string[];
  filter: Record<string, string[]>;
}

export interface Modellvorschau {
  eigenschaften: Modelleigenschaft[];
  beanstandungen: Beanstandung[];
  ueberblick: { blatt: string; eigenschaften: number };
}

export interface ExcelVorschau {
  beanstandungen: Beanstandung[];
  ueberblick: {
    blatt: string;
    ebenen: number;
    assets: number;
    eigenschaften: number;
    werte: number;
    sprachen: string[];
  };
}
