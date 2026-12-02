import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Enveloppe Android (Capacitor 8.5.3) : la WebView ne donne à la page que ce que l'application DÉCLARE (Capacitor demande ensuite à
 * l'exécution). Revue du lot « décisions de collecte » (MAJEUR 1) : sans la position, ni roulage, ni rattachement, ni photo automatique.
 */
const manifeste = readFileSync(join(__dirname, "../../android/app/src/main/AndroidManifest.xml"), "utf8");
const declare = (p: string) => new RegExp(`<uses-permission android:name="android\\.permission\\.${p}"`).test(manifeste);

describe("AndroidManifest : permissions de la collecte de terrain", () => {
  it.each(["ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION", "CAMERA", "RECORD_AUDIO", "MODIFY_AUDIO_SETTINGS", "ACCESS_NETWORK_STATE", "INTERNET"])("déclare %s", (p) => {
    expect(declare(p)).toBe(true);
  });
  it("caméra, micro et GPS ne sont pas des matériels obligatoires (la saisie manuelle reste possible sans eux)", () => {
    for (const f of ["camera", "location.gps", "microphone"]) {
      expect(manifeste).toMatch(new RegExp(`<uses-feature android:name="android\\.hardware\\.${f.replace(".", "\\.")}" android:required="false"`));
    }
  });
});
