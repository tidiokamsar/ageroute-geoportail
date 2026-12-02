import "@testing-library/jest-dom/vitest";

/**
 * Réseau des tests : Wi-Fi (D-C1-3 « collecte », 01/12/2026). jsdom n'a pas `navigator.connection` ; sans lui, la règle prudente
 * retiendrait toute photo (type inconnu = pas Wi-Fi). Les tests de la file d'envoi éprouvent la MÉCANIQUE de l'envoi : ils supposent le
 * Wi-Fi, comme un agent au bureau. Les tests de la règle elle-même (`capture/reseau.test.ts`, `lib/offlineSync.capture.test.ts`,
 * `lib/offlineSync.test.ts`) redéfinissent la connexion à chaque cas.
 */
if (typeof navigator !== "undefined" && !("connection" in navigator)) {
  Object.defineProperty(navigator, "connection", { configurable: true, writable: true, value: { type: "wifi" } });
}
