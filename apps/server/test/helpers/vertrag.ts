import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Ajv, type ValidateFunction } from "ajv";
import addFormats from "ajv-formats";

/**
 * Der Vertrag: `Connector Guide/connector-1.0.0.json`, unveraendert.
 *
 * **Gemessen wird gegen die Datei, nicht gegen abgeschriebene Typen.** Eine Spec, gegen die
 * geprueft wird, traegt weiter als eine Spec, die jemand gelesen hat. Wer hier ein Schema
 * von Hand nachbaut, prueft seine eigene Lesart.
 */

const SPEC_PFAD = fileURLToPath(
  new URL("../../../../Connector Guide/connector-1.0.0.json", import.meta.url),
);

interface Spec {
  components: { schemas: Record<string, unknown> };
}

/**
 * Die Spec liegt **neben** dem Repo, nicht darin.
 *
 * Sie ist ein Dokument der DTI und gehoert nicht uns; sie steht deshalb in der `.gitignore`.
 * Fuer den Bestand heisst das: die Vertragstests koennen nur laufen, wo die Datei
 * danebenliegt. Sie ueberspringen sich selbst statt rot zu werden, denn ein roter Test wegen
 * einer fehlenden fremden Datei sagt nichts ueber den Code aus. **Der Preis gehoert
 * benannt:** in einem frischen Klon ohne die Datei prueft niemand mehr gegen die Spec, und
 * das faellt nur auf, wenn man auf die Zahl der uebersprungenen Tests schaut.
 */
export const SPEC_VORHANDEN = existsSync(SPEC_PFAD);

export const SPEC: Spec = SPEC_VORHANDEN
  ? (JSON.parse(readFileSync(SPEC_PFAD, "utf8")) as Spec)
  : { components: { schemas: {} } };

/**
 * OpenAPI 3.0 ist ein **Dialekt** von JSON Schema, kein JSON Schema.
 *
 * Der Unterschied, der hier zaehlt: `nullable: true` gibt es in JSON Schema nicht, dort
 * heisst dasselbe `type: ["string", "null"]`. Ohne diese Umwandlung schluege jedes Feld
 * fehl, das die Spec als nullable fuehrt und das wir zu Recht auf `null` setzen.
 *
 * Bewusst klein gehalten und hier statt in einer Bibliothek: es sind drei Regeln, und ihre
 * Grenzen sollen sichtbar sein.
 *
 * **Was diese Umwandlung nicht kann:** `nullable` an einem `$ref` (in OpenAPI 3.0 ohnehin
 * wirkungslos), `discriminator`, `oneOf` mit `nullable`. Kommt so etwas in der Datei vor,
 * schlaegt die Pruefung fehl statt still das Falsche zu tun, denn `strict` bleibt an.
 */
function nachJsonSchema(knoten: unknown): unknown {
  if (Array.isArray(knoten)) return knoten.map(nachJsonSchema);
  if (typeof knoten !== "object" || knoten === null) return knoten;

  const alt = knoten as Record<string, unknown>;
  const neu: Record<string, unknown> = {};
  for (const [schluessel, wert] of Object.entries(alt)) {
    // `example` und `nullable` sind OpenAPI-eigen und in JSON Schema unbekannt.
    if (schluessel === "example" || schluessel === "nullable") continue;
    neu[schluessel] = nachJsonSchema(wert);
  }

  if (alt["nullable"] === true && typeof alt["type"] === "string") {
    neu["type"] = [alt["type"] as string, "null"];
  }
  return neu;
}


/**
 * Ein Validierer, der erst beim ersten Gebrauch entsteht.
 *
 * Die Aufrufe stehen in den Testdateien auf oberster Ebene und liefen damit beim **Import**,
 * also auch dann, wenn die Datei sich gleich darauf uebersprang: ohne die Spec brach ajv
 * beim Aufloesen der `$ref` ab, und die uebersprungene Datei war trotzdem rot. Faul gebaut
 * passiert nichts, solange niemand prueft.
 */
function faul(baue: () => ValidateFunction): ValidateFunction {
  let fertig: ValidateFunction | null = null;
  const huelle = ((daten: unknown) => {
    fertig ??= baue();
    const gut = fertig(daten);
    huelle.errors = fertig.errors;
    return gut;
  }) as ValidateFunction;
  return huelle;
}

/**
 * Baut einen Validierer fuer ein benanntes Schema aus der Spec.
 *
 * @param abwandlung Optional: greift **vor** der Umwandlung in die Schemata ein. Genau eine
 * Stelle benutzt das, siehe `MIT_TYPE_ZAHL`.
 */
export function validiererFuer(
  name: string,
  abwandlung?: (schemas: Record<string, unknown>) => void,
): ValidateFunction {
  return faul(() => {
    const schemas = structuredClone(SPEC.components.schemas);
    abwandlung?.(schemas);

    const ajv = new Ajv({ strict: true, allErrors: true });
    addFormats(ajv);

    for (const [schluessel, schema] of Object.entries(schemas)) {
      ajv.addSchema(nachJsonSchema(schema) as object, `#/components/schemas/${schluessel}`);
    }
    return ajv.getSchema(`#/components/schemas/${name}`) as ValidateFunction;
  });
}

/** Ein Validierer fuer ein Array des benannten Schemas. */
export function listenValidierer(
  name: string,
  abwandlung?: (schemas: Record<string, unknown>) => void,
): ValidateFunction {
  return faul(() => {
    const schemas = structuredClone(SPEC.components.schemas);
    abwandlung?.(schemas);

    const ajv = new Ajv({ strict: true, allErrors: true });
    addFormats(ajv);
    for (const [schluessel, schema] of Object.entries(schemas)) {
      ajv.addSchema(nachJsonSchema(schema) as object, `#/components/schemas/${schluessel}`);
    }
    return ajv.compile({
      type: "array",
      items: { $ref: `#/components/schemas/${name}` },
    });
  });
}

/**
 * Die **eine** dokumentierte Abweichung von der Datei.
 *
 * Die OpenAPI fuehrt `PropertyType` als Zeichenketten-Enum (`Property`, `Document`). Der
 * DTI Connector Guide fuehrt dasselbe als Enum mit `Property = 0` und `Document = 1`, alle
 * seine JSON-Beispiele senden Zahlen, und der laufende Excel Connector liefert Zahlen und
 * wird von der DTI angenommen. Deshalb ist die Zahl unsere Vorgabe.
 *
 * Damit die Abweichung **gemessen und nicht behauptet** ist, wird sie hier zu einem
 * eigenen Schema: die Zeichenkettenstellung prueft gegen die unveraenderte Datei, die
 * Zahlenstellung gegen genau dieses eine abgewandelte Feld. Alles andere bleibt gleich.
 */
export function mitTypeAlsZahl(schemas: Record<string, unknown>): void {
  schemas["PropertyType"] = {
    type: "integer",
    enum: [0, 1],
    description: "Abweichung von der OpenAPI, siehe services/einstellungen.ts.",
  };
}

/** Eine lesbare Fehlermeldung, wenn eine Antwort den Vertrag verletzt. */
export function vertragsfehler(pruefer: ValidateFunction, daten: unknown): string {
  if (pruefer(daten)) return "";
  return (pruefer.errors ?? [])
    .map((f) => `${f.instancePath || "/"} ${f.message ?? ""}`)
    .join("; ");
}
