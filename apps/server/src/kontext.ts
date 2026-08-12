import type { Ablage } from "./ablage/ablage.js";
import type { SteuerDb } from "./db/client.js";
import type { Mandantenspeicher } from "./db/mandanten.js";
import type { ServerEnv } from "./env.js";

/**
 * Was eine Route braucht, um zu arbeiten: die Konfiguration, die Steuer-DB, den Zugang zu
 * den Mandantendateien und die Ablage.
 *
 * Ein Buendel statt vier Parametern an jeder Routenfunktion. Es waechst nicht beliebig:
 * alles Fachliche gehoert in `services/`, hier stehen nur die vier Zugaenge.
 */
export interface Kontext {
  readonly env: ServerEnv;
  readonly steuer: SteuerDb;
  readonly mandanten: Mandantenspeicher;
  readonly ablage: Ablage;
}
