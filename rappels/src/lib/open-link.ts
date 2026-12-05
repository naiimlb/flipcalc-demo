/** Ouvre un lien externe (WhatsApp, SMS, email) sans casser l'app installée. À appeler DIRECTEMENT dans le geste de l'utilisateur. */
export function openLink(href: string) {
  const a = document.createElement("a");
  a.href = href;
  a.rel = "noopener";
  if (/^https?:/.test(href)) a.target = "_blank";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Copie dans le presse-papiers (avec un repli pour les vieux navigateurs). */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* on tente le repli */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, ta.value.length);
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export const isIOS = () => typeof navigator !== "undefined" && (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
