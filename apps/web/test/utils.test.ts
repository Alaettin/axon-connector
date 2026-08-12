import { describe, expect, it } from "vitest";
import { ApiError } from "@/api/client";
import { cn, groesseLesbar } from "@/lib/utils";

describe("groesseLesbar", () => {
  it("waehlt die Einheit nach der Groesse", () => {
    expect(groesseLesbar(512)).toBe("512 B");
    expect(groesseLesbar(4096)).toBe("4,0 kB");
    expect(groesseLesbar(300_000)).toBe("293,0 kB");
    expect(groesseLesbar(5 * 1024 * 1024)).toBe("5,0 MB");
    // Ohne diese Stufe stuende beim Kontingent "2048,0 MB", und das liest niemand.
    expect(groesseLesbar(2 * 1024 * 1024 * 1024)).toBe("2,0 GB");
  });

  it("schreibt das Dezimalkomma deutsch", () => {
    expect(groesseLesbar(1536)).toContain(",");
    expect(groesseLesbar(1536)).not.toContain(".");
  });
});

describe("cn", () => {
  it("laesst die spaetere Tailwind-Klasse gewinnen", () => {
    expect(cn("p-2", "p-4")).toBe("p-4");
  });

  it("laesst falsche Bedingungen weg", () => {
    const trifftNicht = false;
    expect(cn("a", trifftNicht && "b", undefined, "c")).toBe("a c");
  });
});

describe("ApiError", () => {
  it("uebersetzt einen bekannten Code", () => {
    const fehler = new ApiError(401, "anmeldung-falsch", "Username or password is wrong.");
    expect(fehler.text).toBe("Benutzername oder Passwort stimmt nicht.");
  });

  it("laesst die englische Meldung stehen, wenn der Code unbekannt ist", () => {
    // Eine erfundene Uebersetzung waere schlechter als eine englische, die stimmt.
    const fehler = new ApiError(400, "noch-nie-gesehen", "Something specific happened.");
    expect(fehler.text).toBe("Something specific happened.");
  });
});
