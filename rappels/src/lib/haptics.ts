// Retour tactile : une très courte vibration là où le téléphone la permet (pas sur iPhone, où la fonction n'existe pas).
export function vibrer(ms = 10) {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate(ms);
  } catch { /* rien : le retour visuel suffit */ }
}
