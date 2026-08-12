import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Klassennamen zusammenfuegen, spaetere Tailwind-Klassen schlagen fruehere. */
export function cn(...eingaben: ClassValue[]): string {
  return twMerge(clsx(eingaben));
}

/**
 * Bytes lesbar, mit deutschem Dezimalkomma.
 *
 * Mit GB, nicht nur bis MB: das Kontingent eines Arbeitsbereichs liegt bei 2 GB, und
 * "2048,0 MB" ist eine Zahl, die niemand liest.
 */
export function groesseLesbar(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(".", ",")} kB`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1).replace(".", ",")} GB`;
}
