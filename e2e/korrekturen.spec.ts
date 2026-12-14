import { expect, test, type Page } from "@playwright/test";
import {
  abnahmeName,
  legeKonnektorAn,
  leseBlattEin,
  loescheKonnektor,
  type Angelegt,
} from "./hilfen";

/**
 * Die sieben Punkte aus dem Benutzen, gemessen am gebauten Dienst.
 *
 * Gemeinsam ist ihnen, dass **keine** der 179 Pruefungen vom 13.08.2026 sie gefunden hat.
 * Drei davon machten Arbeit unmoeglich (ein Datenpunkt landete an der falschen Stelle, eine
 * mehrsprachige Eigenschaft war nie zu befuellen, eine leere Hierarchie nie zu fuellen), zwei
 * verloren Daten ohne ein Wort, zwei waren nicht zu finden.
 *
 * Der grosse Teil laeuft an einem **leeren** Konnektor, und das ist Absicht: der Weg "neuer
 * Konnektor, ohne eine einzige Excel-Datei bis zum ersten Wert" war bisher nirgends
 * abgenommen, und genau dort lagen die Fehler.
 */

let leer: Angelegt;
let roh: Angelegt;
let voll: Angelegt;

test.beforeAll(async ({ playwright }, testInfo) => {
  const anfrage = await playwright.request.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: testInfo.project.use.storageState,
  });
  leer = await legeKonnektorAn(anfrage, abnahmeName("leer"));
  voll = await legeKonnektorAn(anfrage, abnahmeName("voll"));
  const bericht = await leseBlattEin(anfrage, voll.id);
  expect(bericht.items).toBe(7);

  /*
   * `roh` bekommt genau ein Asset und einen Datenpunkt, ueber die Schnittstelle: **keine
   * Ebene, keine Sprache**. Das ist der Zustand, den ein Nutzer nach fuenf Minuten hat, und
   * genau in ihm lagen zwei der drei blockierenden Fehler. Ihn ueber die Oberflaeche
   * herzustellen hiesse, eine Pruefung von einer anderen abhaengig zu machen.
   */
  roh = await legeKonnektorAn(anfrage, abnahmeName("roh"));
  const gesetzt = await anfrage.post(`/api/konnektoren/${roh.id}/aenderungen`, {
    data: {
      aenderungen: [
        { art: "item-neu", itemId: "ABNAHME-ASSET-1" },
        { art: "eigenschaft-neu", propertyId: "MehrsprachigerText" },
      ],
    },
  });
  expect(gesetzt.ok()).toBe(true);
  await anfrage.dispose();
});

test.afterAll(async ({ playwright }, testInfo) => {
  const anfrage = await playwright.request.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: testInfo.project.use.storageState,
  });
  for (const k of [leer, roh, voll]) await loescheKonnektor(anfrage, k.id);
  await anfrage.dispose();
});

/** Die Kennungen der Datenpunkte in der Reihenfolge, in der sie auf dem Bildschirm stehen. */
async function kennungen(page: Page): Promise<string[]> {
  return await page.locator("[data-kennung]").allTextContents();
}

test("Ein neuer Datenpunkt bleibt an der Stelle, an der er angelegt wurde", async ({ page }) => {
  /*
   * Der Fehler: `sortierung` wurde beim Anlegen nie gesetzt und fiel auf die Vorgabe 0. Bis
   * zum Speichern stand die neue Zeile an der geklickten Fuge, danach sprang sie an den
   * **Anfang**. Der Beleg muss deshalb ueber das Speichern und das Neuladen hinweggehen; vor
   * dem Speichern war es immer schon richtig.
   */
  await page.goto(`/k/${voll.id}/datenmodell`);
  await expect(page.getByRole("heading", { name: "Datenmodell" })).toBeVisible();

  const ersteVorher = (await kennungen(page))[0];
  expect(ersteVorher).toBeTruthy();

  // Die zweite Fuge: die Marke der zweiten Zeile fuegt oberhalb von ihr ein, also an Stelle 1.
  await page.getByTitle("Eigenschaft hier einfügen").nth(1).click();

  const feld = page.locator('input:not([placeholder]):not([type="file"])').first();
  await feld.fill("AnZweiterStelle");
  await page.keyboard.press("Enter");

  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText(/Änderung(en)? offen/)).toBeHidden({ timeout: 15_000 });

  await page.reload();
  await expect(page.getByText("AnZweiterStelle", { exact: true })).toBeVisible({ timeout: 15_000 });

  const nachher = await kennungen(page);
  expect(nachher[1]).toBe("AnZweiterStelle");
  // Und nicht an den Anfang gesprungen: die vorherige erste Zeile steht weiter vorn.
  expect(nachher[0]).toBe(ersteVorher);
});

test("Ein Bereichswechsel mit offenen Aenderungen fragt nach, statt still zu verwerfen", async ({
  page,
}) => {
  await page.goto(`/k/${voll.id}/datenmodell`);
  await expect(page.getByRole("heading", { name: "Datenmodell" })).toBeVisible();

  await page.getByRole("button", { name: "+ Eigenschaft" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByText(/Änderung(en)? offen/)).toBeVisible();

  // Erst der Weg, der bis zum 24.08.2026 alles kommentarlos wegwarf.
  await page.getByRole("link", { name: "Dokumente", exact: true }).click();

  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByText("Nicht gespeicherte Änderungen")).toBeVisible();

  // Hierbleiben heisst hierbleiben: derselbe Bereich, dieselbe Zahl.
  await page.getByRole("button", { name: "Hierbleiben" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/k/${voll.id}/datenmodell`));
  await expect(page.getByText(/Änderung(en)? offen/)).toBeVisible();

  // Und verwerfen wechselt wirklich.
  await page.getByRole("link", { name: "Dokumente", exact: true }).click();
  await page.getByRole("button", { name: "Verwerfen und wechseln" }).click();
  await page.waitForURL(`**/k/${voll.id}/dokumente`, { timeout: 15_000 });
});

test("Ein Asset entsteht ueber einen benannten Knopf, ohne Excel", async ({ page }) => {
  /*
   * Bis zum 24.08.2026 fuehrte der einzige Weg ueber eine 20 Pixel breite, vollstaendig
   * unsichtbare Marke in der Spaltenfuge. Im Leerzustand gab es ihn gar nicht: dort stand
   * allein "Excel importieren".
   */
  await page.goto(`/k/${leer.id}/assets`);
  await expect(page.getByText("Noch keine Daten")).toBeVisible();

  await page.getByRole("button", { name: "Asset anlegen" }).click();
  await page.getByPlaceholder("Item ID").fill("ERSTES-ASSET");
  await page.getByRole("button", { name: "Einfügen", exact: true }).click();

  await expect(page.getByText("ERSTES-ASSET", { exact: true }).first()).toBeVisible({
    timeout: 15_000,
  });
});

test("Eine hochgeladene Datei steht sofort da, im Dateiblatt und im Raster", async ({ page }) => {
  /*
   * Zwei Fehler in einem Handgriff. Erstens blieb `gewaehlt` nach dem Hochladen auf der
   * vorher angeklickten Datei: das Dateiblatt rechts zeigte weiter die alte, und weil die
   * Liste nach Namen sortiert ist, rutschte die neue Zeile irgendwo hinein. Zweitens hielt
   * "Assets und Werte" eine **zweite** Dateiliste, die nur beim Betreten des Bereichs lud;
   * eine frisch hochgeladene Datei war dort erst nach einem Bereichswechsel zu finden.
   */
  await page.goto(`/k/${voll.id}/dokumente`);
  await expect(page.getByText("Noch keine Dokumente")).toBeVisible();

  await page.locator('input[type="file"]').first().setInputFiles({
    name: "zuerst.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("zuerst"),
  });
  await expect(page.getByText("zuerst.txt").first()).toBeVisible({ timeout: 15_000 });

  /*
   * Die zweite Datei sortiert sich **vor** die erste. Genau das ist der Fall, in dem die
   * Auswahl nicht mitwandert: eine, die hinten anhaengt, faellt beim Blick auf die Liste
   * ohnehin auf.
   */
  await page.locator('input[type="file"]').first().setInputFiles({
    name: "aaa-danach.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("danach"),
  });

  // Das Dateiblatt rechts zeigt die **neue** Datei, nicht die erste der Liste.
  await expect(
    page.getByRole("complementary", { name: "Dateiblatt" }).getByText("aaa-danach.txt"),
  ).toBeVisible({ timeout: 15_000 });

  /*
   * Und ohne den Bereich zu verlassen ist sie im Raster zu finden. Der Weg dorthin ist eine
   * Navigation, aber **keine** Rueckkehr: der Bereich wird das erste Mal betreten, seit die
   * Datei existiert. Vor der Korrektur war die Liste dort trotzdem leer, weil sie an einem
   * eigenen Ladeweg hing, der schon gelaufen war.
   */
  await page.getByRole("link", { name: "Assets und Werte", exact: true }).click();
  await page.waitForURL(`**/k/${voll.id}/assets`, { timeout: 15_000 });
  /*
   * Auf die Dokumentzeilen filtern: eine Zelle davon oeffnet die Dateiwahl statt eines
   * Feldes. Die Hierarchie muss dabei aus, sonst stehen ihre Zeilen oben im Raster und die
   * erste Zelle waere eine Hierarchiezelle, also ein gewoehnliches Textfeld.
   */
  await page.getByRole("button", { name: "DOC", exact: true }).click();
  await page.getByText("Hierarchie", { exact: true }).click();
  await page.locator("[data-zelle]").first().dblclick();
  await expect(page.getByText("aaa-danach.txt").first()).toBeVisible({ timeout: 15_000 });
});

test("Eine leere Hierarchie laesst sich fuellen", async ({ page }) => {
  /*
   * Die Einfuegemarken fuer Ebenen entstehen aus den **vorhandenen** Ebenen. Bei leerer
   * Hierarchie gab es null Marken und damit keinen Ausloeser: `ebene-neu` war ueber die
   * Oberflaeche nicht erreichbar. Ein frisch angelegter Konnektor hat keine Vorgabeebene.
   */
  await page.goto(`/k/${roh.id}/assets`);
  await expect(page.getByRole("heading", { name: "Assets und Werte" })).toBeVisible();

  /*
   * Seit dem 11.12.2026 ueber die Plus-Zeile unter der Hierarchie statt ueber einen Knopf
   * mit Dialog. Sie steht auch bei null Ebenen da, genau dafuer gibt es sie.
   */
  const plusEbene = page.getByPlaceholder("+ Ebene (Bezeichnung)");
  await plusEbene.fill("Segment");
  await plusEbene.press("Enter");

  await expect(page.getByText("Segment", { exact: true }).first()).toBeVisible({ timeout: 15_000 });
});

test("Eine mehrsprachige Eigenschaft ist befuellbar, sobald eine Sprache gepflegt ist", async ({
  page,
}) => {
  /*
   * Der Henne-Ei-Fehler: die Sprachliste wurde aus vorhandenen Werten abgeleitet, also war
   * sie in einem frischen Konnektor leer, also hatte eine MLP-Zeile null Teilfelder, also
   * war die Zelle stumm. Der **erste** Wert einer MultiLanguageProperty war nie einzugeben.
   */
  // MLP einschalten. Der Schalter traegt seine Folge als Hinweis, nicht ein Wort wie "MLP".
  await page.goto(`/k/${roh.id}/datenmodell`);
  await page.getByTitle("Ein Wert ohne Sprache").first().click();
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText(/Änderung(en)? offen/)).toBeHidden({ timeout: 15_000 });

  // Ohne gepflegte Sprache sagt die Zelle, woran es liegt, statt stumm zu bleiben.
  await page.goto(`/k/${roh.id}/assets`);
  await expect(page.getByText("keine Sprache").first()).toBeVisible({ timeout: 15_000 });

  await page.goto(`/k/${roh.id}/einstellungen`);
  await page.getByLabel("Sprachkürzel").fill("de");
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByText("DE", { exact: true }).first()).toBeVisible();

  await page.goto(`/k/${roh.id}/assets`);
  await expect(page.getByText("keine Sprache")).toBeHidden({ timeout: 15_000 });

  // Und jetzt laesst sich der erste Wert wirklich eingeben.
  await page.locator('[data-zelle="MehrsprachigerText|ABNAHME-ASSET-1|de"]').first().dblclick();
  const wertfeld = page.locator('input:not([placeholder]):not([type="file"])').first();
  await wertfeld.fill("Erster Wert");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText(/Änderung(en)? offen/)).toBeHidden({ timeout: 15_000 });

  await page.reload();
  await expect(page.getByText("Erster Wert", { exact: true }).first()).toBeVisible({
    timeout: 15_000,
  });
});

test("Ein Asset entsteht in der Plus-Spalte: Item ID tippen, Enter", async ({ page }) => {
  /*
   * Bis zum 11.12.2026 ein Knopf, ein Dialog und eine Auswahl, in die das neue Asset erst
   * aufgenommen werden musste. Jetzt steht am Ende der Spalten ein Feld; eine verbotene
   * Kennung meldet es beim Tippen, nicht erst beim Speichern.
   */
  await page.goto(`/k/${voll.id}/assets`);
  await expect(page.getByRole("heading", { name: "Assets und Werte" })).toBeVisible();
  const plus = page.getByPlaceholder("+ Asset (Item ID)");
  await page.locator("[data-raster]").evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });

  await plus.fill("mit Leerzeichen");
  await expect(page.getByRole("alert").filter({ hasText: "Nicht erlaubt" })).toBeVisible();
  await plus.press("Enter");
  await expect(page.locator('[data-asset="mit Leerzeichen"]')).toHaveCount(0);

  await plus.fill("PLUS-ASSET-1");
  await plus.press("Enter");
  await expect(page.locator('[data-asset="PLUS-ASSET-1"]')).toBeVisible({ timeout: 15_000 });
  await expect(plus).toHaveValue("");

  // Wirklich angelegt, nicht nur gezeichnet.
  await page.reload();
  await page.locator("[data-raster]").evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });
  await expect(page.locator('[data-asset="PLUS-ASSET-1"]')).toBeVisible({ timeout: 15_000 });
});

test("Ein Datenpunkt entsteht in der Plus-Zeile, als Property oder Document", async ({ page }) => {
  await page.goto(`/k/${voll.id}/assets`);
  await expect(page.getByRole("heading", { name: "Assets und Werte" })).toBeVisible();
  // Nur Dokumente zeigen: die Plus-Zeile steht dann ohne Scrollen da.
  await page.getByRole("button", { name: "DOC", exact: true }).click();

  const plus = page.getByPlaceholder("+ Eigenschaft (Property ID)");
  await plus.fill("PlusDokument");
  await page.getByRole("button", { name: "Typ wechseln: Property oder Document" }).click();
  await plus.press("Enter");
  await expect(plus).toHaveValue("", { timeout: 15_000 });

  // Als Dokument angelegt: unter DOC sichtbar.
  await expect(page.getByText("PlusDokument", { exact: true })).toBeVisible();
  await page.goto(`/k/${voll.id}/datenmodell`);
  await expect(page.getByText("PlusDokument", { exact: true })).toBeVisible({ timeout: 15_000 });
});

test("Tab geht nach rechts, Enter nach unten, Escape nimmt die Zelle zurueck", async ({ page }) => {
  await page.goto(`/k/${voll.id}/assets`);
  await expect(page.getByRole("heading", { name: "Assets und Werte" })).toBeVisible();
  // Eine Sprache statt nebeneinander: dann hat jede Zelle genau ein Feld.
  await page.getByRole("button", { name: "DE", exact: true }).click();
  await page.getByText("Hierarchie", { exact: true }).click();
  // Nur Properties: eine Dokumentzelle oeffnet die Dateiwahl statt eines Feldes.
  await page.getByRole("button", { name: "PROP", exact: true }).click();

  const zellen = page.locator("[data-zelle]");
  const erste = await zellen.first().getAttribute("data-zelle");
  expect(erste).toBeTruthy();
  const [punkt, asset] = (erste ?? "").split("|");
  /*
   * Seit dem 11.12.2026 wie in Excel: der Klick waehlt, Tippen ersetzt den Inhalt, Tab und
   * Enter uebernehmen und ruecken die **Auswahl** weiter, ohne die naechste Zelle zu oeffnen.
   */
  await zellen.first().click();
  await page.keyboard.type("x");
  await page.keyboard.press("Tab");

  const aktiveZelle = () =>
    page.locator("[data-zelle][data-aktiv]").first().getAttribute("data-zelle");
  const rechts = await aktiveZelle();
  expect(rechts?.split("|")[0]).toBe(punkt);
  expect(rechts?.split("|")[1]).not.toBe(asset);
  // Kein Feld offen: das Raster selbst hat den Fokus, die Pfeiltasten wirken weiter.
  await expect(page.locator(".zellfeld")).toHaveCount(0);

  await page.keyboard.type("y");
  await page.keyboard.press("Enter");
  const unten = await aktiveZelle();
  expect(unten?.split("|")[1]).toBe(rechts?.split("|")[1]);
  expect(unten?.split("|")[0]).not.toBe(punkt);

  // Escape: die dritte Eingabe faellt weg, die ersten beiden bleiben offen.
  await page.keyboard.type("z");
  await page.keyboard.press("Escape");
  await expect(page.getByText("2 Änderungen offen")).toBeVisible();

  // Verwerfen raeumt auf, ohne etwas zu schicken.
  await page.getByRole("button", { name: "Verwerfen", exact: true }).click();
  await expect(page.getByText(/Änderung(en)? offen/)).toBeHidden();
});
