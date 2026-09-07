/**
 * Wozu gehoert der Angemeldete? Die Antwort gibt AXON Studio.
 *
 * Der Hub ist der Identitaetsanbieter, und **wer zusammengehoert, ist eine Aussage ueber
 * Identitaet**. Sie hier zu pflegen hiesse, sie zweimal zu pflegen, und die zweite Liste waere
 * die falsche.
 *
 * Gefragt wird **einmal je Anmeldung**, mit dem Zugriffstoken aus dem Codetausch, und die
 * Antwort landet in den Arbeitsbereichen dieses Dienstes. Nicht bei jeder Anfrage: das waere ein
 * Netzaufruf je Aufruf, und es widerspraeche der Zusage aus beiden Akten, dass der Hub
 * entscheidet, wer hereinkommt, und nicht im Minutentakt, wer drinnen bleibt. Eine Aenderung
 * wirkt also mit der naechsten Anmeldung.
 *
 * Kein eigener Konfigurationswert fuer die Adresse: die Edge Functions liegen im selben
 * Ursprung wie der Aussteller (`OIDC_ISSUER` endet auf `/auth/v1`, die Funktionen auf
 * `/functions/v1`). Ein zweiter Wert waere eine zweite Stelle, an der eine Adresse falsch stehen
 * kann.
 */

export interface Organisation {
  readonly id: string;
  readonly name: string;
}

/** Zehn Sekunden. Eine Anmeldung darf nicht an einem langsamen Hub haengen bleiben. */
const FRIST_MS = 10_000;

export function organisationenAdresse(aussteller: string): string {
  return `${new URL(aussteller).origin}/functions/v1/konto`;
}

/**
 * Holt die Organisationen des Angemeldeten.
 *
 * Wirft nicht: **ein Fehlschlag darf die Anmeldung nicht kippen.** Antwortet der Hub nicht,
 * kommt der Nutzer in den Bereichen an, die er schon hat, und der Grund steht im Protokoll.
 * Der umgekehrte Weg waere schlimmer: eine Stoerung beim Hub sperrte dann jeden aus, auch aus
 * seinem persoenlichen Arbeitsbereich.
 */
export async function holeOrganisationen(
  aussteller: string,
  zugriffstoken: string,
  melde?: (text: string) => void,
): Promise<Organisation[] | null> {
  try {
    const antwort = await fetch(organisationenAdresse(aussteller), {
      method: "POST",
      // `manual`: eine Weiterleitung ist hier kein erwarteter Fall, und ihr blind zu folgen
      // hiesse, das Zugriffstoken an eine Adresse zu schicken, die wir nicht geprueft haben.
      redirect: "manual",
      headers: {
        authorization: `Bearer ${zugriffstoken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ handlung: "organisationen" }),
      signal: AbortSignal.timeout(FRIST_MS),
    });

    if (!antwort.ok) {
      melde?.(`Organisationen: der Hub antwortet mit ${String(antwort.status)}`);
      return null;
    }

    const rumpf = (await antwort.json()) as { organisationen?: unknown };
    if (!Array.isArray(rumpf.organisationen)) {
      melde?.("Organisationen: unerwartete Antwort des Hubs");
      return null;
    }

    return rumpf.organisationen
      .map((eintrag) => eintrag as { id?: unknown; name?: unknown })
      .filter((o): o is { id: string; name: string } =>
        typeof o.id === "string" && typeof o.name === "string" && o.id !== "",
      )
      .map((o) => ({ id: o.id, name: o.name }));
  } catch (ursache) {
    melde?.(
      `Organisationen: ${ursache instanceof Error ? ursache.message : "unbekannter Fehler"}`,
    );
    return null;
  }
}
