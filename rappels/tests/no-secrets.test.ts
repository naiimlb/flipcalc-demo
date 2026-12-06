// Aucun code d'accès, mot de passe ou clé secrète n'est écrit dans le dépôt : ils vivent dans la base (haché) ou dans les
// variables secrètes de Vercel et le coffre de Supabase. Ce test parcourt tous les fichiers texte suivis.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..");
const SKIP_DIRS = new Set(["node_modules", ".next", ".git", ".vercel"]);
const TEXT = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs", ".json", ".sql", ".md", ".css", ".html", ".txt", ".yml", ".yaml", ".webmanifest", ""]);
const SKIP_FILES = new Set(["package-lock.json", "tsconfig.tsbuildinfo"]);

function* files(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name) || SKIP_FILES.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (TEXT.has(extname(name)) && statSync(p).size < 2_000_000) yield p;
  }
}

// Le code d'accès initial du super admin, reconstruit ici pour ne pas l'écrire lui-même.
const INITIAL_CODE = String(1900 + 45);
const FORBIDDEN: [string, RegExp][] = [
  ["code d'accès initial du super admin", new RegExp(`(^|[^0-9])${INITIAL_CODE}([^0-9]|$)`)],
  ["clé secrète Supabase", /sb_secret_[A-Za-z0-9_-]{10,}/],
  ["jeton JWT (clé service_role ?)", /eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}/],
  ["clé privée", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];

describe("aucun secret dans le dépôt", () => {
  it("ni code d'accès, ni clé secrète, ni jeton, ni clé privée", () => {
    const found: string[] = [];
    for (const f of files(ROOT)) {
      const text = readFileSync(f, "utf8");
      for (const [what, re] of FORBIDDEN) if (re.test(text)) found.push(`${relative(ROOT, f)} : ${what}`);
    }
    expect(found).toEqual([]);
  });
});
