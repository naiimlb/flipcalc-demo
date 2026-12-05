// Codes d'invitation : écriture et vérification de forme (utilisable côté serveur et côté téléphone).
/** « hb4k-7qxm » → « HB4K7QXM » */
export const normalizeCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, "");
/** « HB4K7QXM » → « HB4K-7QXM » (plus lisible à dicter) */
export const prettyCode = (c: string) => (c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c);
export const isCodeShape = (c: string) => /^[A-HJ-NP-Z2-9]{8}$/.test(normalizeCode(c));
