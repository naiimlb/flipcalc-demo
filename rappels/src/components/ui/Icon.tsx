import type { LucideIcon } from "lucide-react";

/** Les icônes de toute l'app : Lucide, trait fin (1,5), 18 px par défaut. Une seule façon de les poser. */
export function Icon({ icon: Glyph, size = 18, className }: { icon: LucideIcon; size?: number; className?: string }) {
  return <Glyph size={size} strokeWidth={1.5} aria-hidden className={`shrink-0 ${className ?? ""}`} />;
}
export type { LucideIcon };
